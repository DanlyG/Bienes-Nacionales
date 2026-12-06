/**
 * ==============================================================================
 * CONTROLADOR DEL CATÁLOGO DE BIENES / SUDEBIP (sudebipController.js)
 * ==============================================================================
 * Provee la gestión dinámica del catálogo de clasificación de bienes muebles:
 * - Listado completo para selectores en formularios de Nuevo/Editar Bien.
 * - Resumen de estado del catálogo (conteos por nivel y última carga PDF).
 * - Importación desde PDF con dos modos:
 *     1. 'reemplazar': Limpia el catálogo anterior y guarda solo el nuevo PDF.
 *     2. 'actualizar': Añade nuevos, actualiza modificados y conserva existentes.
 * - Incorporación manual de nuevas categorías generales o subcategorías/ítems
 *   bajo cualquier categoría existente, con autogeneración opcional de código.
 */

const { db } = require('../../database/db');
const { reconciliarInconsistenciasCatalogo } = require('../services/inconsistenciasService');
const { parsearCatalogoPdf, asignarJerarquia } = require('../services/catalogoPdfParser');

let tablaMetadataVerificada = false;

async function asegurarTablaMetadata() {
  if (tablaMetadataVerificada) return;
  await db.run(`
    CREATE TABLE IF NOT EXISTS catalogo_metadata (
      id SERIAL PRIMARY KEY,
      nombre_archivo TEXT,
      modo_importacion TEXT,
      total_registros INTEGER DEFAULT 0,
      actualizado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  tablaMetadataVerificada = true;
}

/**
 * GET /api/catalogo/sudebip
 * Retorna todas las categorías y subcategorías activas ordenadas por código.
 */
async function listarCatalogo(req, res) {
  try {
    const catalogo = await db.query(
      'SELECT * FROM catalogo_sudebip ORDER BY codigo ASC'
    );
    return res.json(catalogo);
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}

/**
 * GET /api/catalogo/resumen
 * Retorna estadísticas del catálogo actual y metadatos de la última carga PDF.
 */
async function obtenerResumenCatalogo(req, res) {
  try {
    await asegurarTablaMetadata();

    const stats = await db.get(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN nivel = 'general' THEN 1 ELSE 0 END) AS generales,
        SUM(CASE WHEN nivel = 'subcategoria' AND codigo LIKE '%-0000' THEN 1 ELSE 0 END) AS subcategorias,
        SUM(CASE WHEN nivel = 'subcategoria' AND codigo NOT LIKE '%-0000' THEN 1 ELSE 0 END) AS especificas
      FROM catalogo_sudebip
    `);

    const ultimaCarga = await db.get(
      'SELECT nombre_archivo, modo_importacion, total_registros, actualizado_en FROM catalogo_metadata ORDER BY id DESC LIMIT 1'
    );

    return res.json({
      total: (stats && stats.total) || 0,
      generales: (stats && stats.generales) || 0,
      subcategorias: (stats && stats.subcategorias) || 0,
      especificas: (stats && stats.especificas) || 0,
      ultima_carga: ultimaCarga || null
    });
  } catch (error) {
    console.error('[CATALOGO] Error al obtener resumen:', error);
    return res.status(500).json({ error: 'Error al consultar resumen del catálogo.' });
  }
}

/**
 * POST /api/catalogo/previsualizar-pdf
 * Extrae el catálogo del PDF por coordenadas y devuelve los registros + diagnóstico
 * para que el usuario los valide/edite ANTES de guardar en la base de datos.
 */
async function previsualizarCatalogoPdf(req, res) {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({
        error: 'Archivo requerido',
        mensaje: 'Debe seleccionar un archivo PDF válido.'
      });
    }

    const nombreOriginal = req.file.originalname || 'catalogo.pdf';
    if (!nombreOriginal.toLowerCase().endsWith('.pdf') && req.file.mimetype !== 'application/pdf') {
      return res.status(400).json({
        error: 'Formato inválido',
        mensaje: 'Solo se permiten archivos en formato PDF (.pdf).'
      });
    }

    const { items, diagnostico } = await parsearCatalogoPdf(req.file.buffer);

    return res.json({
      success: true,
      archivo: nombreOriginal,
      items,
      diagnostico
    });
  } catch (error) {
    console.error('[CATALOGO] Error al previsualizar PDF:', error);
    return res.status(400).json({
      error: 'Error al leer PDF',
      mensaje: error.message || 'No se pudo extraer el catálogo del PDF.'
    });
  }
}

/**
 * Aplica los registros validados (ya sea desde vista previa o importación directa)
 * en modo 'reemplazar' o 'actualizar' dentro de una transacción atómica.
 */
async function aplicarRegistrosCatalogo(itemsRaw, modo, nombreOriginal, reqUser, reqIp) {
  await asegurarTablaMetadata();

  // Validar y deduplicar registros enviados desde la vista previa
  const itemsLimpios = [];
  const codigosVistos = new Set();

  for (let i = 0; i < itemsRaw.length; i++) {
    const row = itemsRaw[i] || {};
    const codigo = String(row.codigo || '').replace(/[\u2012\u2013\u2014\u2015\u2212]/g, '-').replace(/\s+/g, '').trim();
    const descripcion = String(row.descripcion || '').replace(/\s+/g, ' ').trim();

    if (!/^\d{4,5}-\d{4}$/.test(codigo)) {
      throw new Error(`Fila ${i + 1}: el código '${codigo || '(vacío)'}' no tiene formato válido XXXXX-XXXX.`);
    }
    if (descripcion.length < 2) {
      throw new Error(`Fila ${i + 1} (${codigo}): la descripción está vacía o es muy corta.`);
    }
    if (codigosVistos.has(codigo)) {
      throw new Error(`El código '${codigo}' está duplicado en la vista previa. Corríjalo o elimine el duplicado antes de confirmar.`);
    }
    codigosVistos.add(codigo);
    itemsLimpios.push({ codigo, descripcion });
  }

  if (itemsLimpios.length === 0) {
    throw new Error('No hay registros válidos para importar.');
  }

  const items = asignarJerarquia(itemsLimpios);

  let anadidos = 0;
  let actualizados = 0;
  let conservados = 0;
  let reemplazados = 0;

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    if (modo === 'reemplazar') {
      const prevCountRes = await client.query('SELECT COUNT(*)::int AS total FROM catalogo_sudebip');
      reemplazados = prevCountRes.rows[0]?.total || 0;

      await client.query('DELETE FROM catalogo_sudebip');
      for (const item of items) {
        await client.query(
          'INSERT INTO catalogo_sudebip (codigo, descripcion, nivel, codigo_padre) VALUES ($1, $2, $3, $4)',
          [item.codigo, item.descripcion, item.nivel, item.codigo_padre]
        );
        anadidos++;
      }
    } else {
      const existingRes = await client.query('SELECT codigo, descripcion, nivel, codigo_padre FROM catalogo_sudebip');
      const existentesMap = new Map();
      for (const r of existingRes.rows) {
        existentesMap.set(r.codigo, r);
      }

      const tocados = new Set();
      for (const item of items) {
        const previo = existentesMap.get(item.codigo);
        if (!previo) {
          await client.query(
            'INSERT INTO catalogo_sudebip (codigo, descripcion, nivel, codigo_padre) VALUES ($1, $2, $3, $4)',
            [item.codigo, item.descripcion, item.nivel, item.codigo_padre]
          );
          anadidos++;
        } else {
          tocados.add(item.codigo);
          const cambioDesc = previo.descripcion !== item.descripcion;
          const cambioNivel = previo.nivel !== item.nivel;
          const cambioPadre = (previo.codigo_padre || null) !== (item.codigo_padre || null);
          if (cambioDesc || cambioNivel || cambioPadre) {
            await client.query(
              'UPDATE catalogo_sudebip SET descripcion = $1, nivel = $2, codigo_padre = $3 WHERE codigo = $4',
              [item.descripcion, item.nivel, item.codigo_padre, item.codigo]
            );
            actualizados++;
          }
        }
      }
      conservados = existentesMap.size - tocados.size;
    }

    await client.query(
      'INSERT INTO catalogo_metadata (nombre_archivo, modo_importacion, total_registros) VALUES ($1, $2, $3)',
      [nombreOriginal, modo, items.length]
    );

    await client.query('COMMIT');
  } catch (txErr) {
    await client.query('ROLLBACK');
    throw txErr;
  } finally {
    client.release();
  }

  try {
    await reconciliarInconsistenciasCatalogo(db);
  } catch (recErr) {
    console.warn('[CATALOGO] No se pudieron reconciliar inconsistencias tras importación:', recErr.message);
  }

  try {
    await db.run(
      `INSERT INTO auditoria_sistema (tipo_evento, descripcion, usuario_id, usuario_nombre, usuario_rol, ip)
       VALUES ('IMPORTACION_MASIVA', ?, ?, ?, ?, ?)`,
      [
        `Catálogo PDF [${nombreOriginal}] (${modo}): ${anadidos} añadidos, ${actualizados} actualizados, ${conservados} conservados`,
        reqUser?.id || null,
        reqUser?.nombre || 'Sistema',
        reqUser?.rol || 'administrador',
        reqIp || '127.0.0.1'
      ]
    );
  } catch (auditErr) {
    console.warn('[CATALOGO] Aviso al registrar auditoría:', auditErr.message);
  }

  return {
    archivo: nombreOriginal,
    total_extraidos: items.length,
    anadidos,
    actualizados,
    conservados,
    reemplazados
  };
}

/**
 * POST /api/catalogo/confirmar-pdf
 * Guarda en BD los registros revisados/editados en la vista previa.
 */
async function confirmarImportacionCatalogo(req, res) {
  try {
    const { archivo, modo, items } = req.body || {};
    const modoNorm = String(modo || 'actualizar').trim().toLowerCase();
    if (modoNorm !== 'reemplazar' && modoNorm !== 'actualizar') {
      return res.status(400).json({ error: 'Modo inválido', mensaje: 'El modo debe ser "reemplazar" o "actualizar".' });
    }
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Lista vacía', mensaje: 'No hay registros en la vista previa para importar.' });
    }

    const resumen = await aplicarRegistrosCatalogo(
      items,
      modoNorm,
      archivo || 'catalogo.pdf',
      req.user,
      req.ip
    );

    const mensaje = modoNorm === 'reemplazar'
      ? `Catálogo reemplazado exitosamente desde "${resumen.archivo}" (${resumen.anadidos} registros cargados).`
      : `Catálogo actualizado desde "${resumen.archivo}": ${resumen.anadidos} añadidos, ${resumen.actualizados} actualizados y ${resumen.conservados} conservados.`;

    return res.json({ success: true, modo: modoNorm, mensaje, resumen });
  } catch (error) {
    console.error('[CATALOGO] Error al confirmar importación:', error);
    return res.status(400).json({ error: 'Validación fallida', mensaje: error.message });
  }
}

/**
 * POST /api/catalogo/importar-pdf
 * Procesa un archivo PDF de catálogo y lo aplica directamente en modo 'reemplazar' o 'actualizar'.
 */
async function importarCatalogoPdf(req, res) {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({
        error: 'Archivo requerido',
        mensaje: 'Debe seleccionar y subir un archivo PDF válido.'
      });
    }

    const nombreOriginal = req.file.originalname || 'catalogo.pdf';
    if (!nombreOriginal.toLowerCase().endsWith('.pdf') && req.file.mimetype !== 'application/pdf') {
      return res.status(400).json({
        error: 'Formato inválido',
        mensaje: 'Solo se permiten archivos en formato PDF (.pdf).'
      });
    }

    const modo = String((req.body && req.body.modo) || 'actualizar').trim().toLowerCase();
    if (modo !== 'reemplazar' && modo !== 'actualizar') {
      return res.status(400).json({
        error: 'Modo inválido',
        mensaje: 'El modo de importación debe ser "reemplazar" o "actualizar".'
      });
    }

    const { items, diagnostico } = await parsearCatalogoPdf(req.file.buffer);
    const resumen = await aplicarRegistrosCatalogo(items, modo, nombreOriginal, req.user, req.ip);
    resumen.paginas_pdf = diagnostico.paginas_procesadas;

    const mensaje = modo === 'reemplazar'
      ? `Catálogo reemplazado exitosamente desde "${nombreOriginal}" (${resumen.anadidos} registros cargados de ${diagnostico.paginas_procesadas} página(s)).`
      : `Catálogo actualizado desde "${nombreOriginal}": ${resumen.anadidos} añadidos, ${resumen.actualizados} actualizados y ${resumen.conservados} conservados.`;

    return res.json({
      success: true,
      modo,
      mensaje,
      resumen
    });
  } catch (error) {
    console.error('[CATALOGO] Error al importar PDF:', error);
    return res.status(400).json({
      error: 'Error al procesar PDF',
      mensaje: error.message || 'No se pudo procesar el archivo PDF.'
    });
  }
}

/**
 * Genera el siguiente código XXXXX-XXXX disponible bajo un padre o nivel general.
 */
async function generarSiguienteCodigoDisponible(nivel, codigoPadre) {
  const todos = await db.query('SELECT codigo FROM catalogo_sudebip');
  const usados = new Set(todos.map(r => r.codigo));

  if (nivel === 'general') {
    for (let num = 10; num <= 99; num++) {
      const candidato = `${num}000-0000`;
      if (!usados.has(candidato)) return candidato;
    }
    throw new Error('No hay códigos generales disponibles.');
  }

  // Para subcategorías/ítems: usar los primeros 4 dígitos del padre (ej: '2010' de '20100-0000')
  const pref4 = (codigoPadre || '20000-0000').split('-')[0].substring(0, 4);
  for (let suf = 10; suf <= 9990; suf += 10) {
    const candidato = `${pref4}0-${String(suf).padStart(4, '0')}`;
    if (!usados.has(candidato)) return candidato;
  }
  for (let suf = 1; suf <= 9999; suf++) {
    const candidato = `${pref4}0-${String(suf).padStart(4, '0')}`;
    if (!usados.has(candidato)) return candidato;
  }
  throw new Error('No se pudo autogenerar un código disponible bajo esta categoría.');
}

/**
 * POST /api/catalogo/manual
 * Agrega manualmente una nueva categoría general o subcategoría/ítem bajo cualquier categoría existente.
 */
async function agregarManualCatalogo(req, res) {
  try {
    const { nivel, codigo_general, codigo_subcategoria, codigo, descripcion } = req.body || {};

    const descLimpia = String(descripcion || '').trim();
    if (descLimpia.length < 2) {
      return res.status(400).json({
        error: 'Descripción requerida',
        mensaje: 'Debe ingresar un nombre o descripción válida (mínimo 2 caracteres).'
      });
    }

    const nivelFinal = nivel === 'general' ? 'general' : 'subcategoria';
    let codigoPadreFinal = null;

    if (nivelFinal === 'subcategoria') {
      const padreElegido = String(codigo_subcategoria || codigo_general || '').trim();
      if (!padreElegido) {
        return res.status(400).json({
          error: 'Categoría padre requerida',
          mensaje: 'Debe seleccionar una Categoría General existente donde agregar la nueva subcategoría o ítem.'
        });
      }

      const padreExiste = await db.get('SELECT codigo FROM catalogo_sudebip WHERE codigo = ?', [padreElegido]);
      if (!padreExiste) {
        return res.status(404).json({
          error: 'Categoría padre no encontrada',
          mensaje: `La categoría padre '${padreElegido}' no existe en el catálogo.`
        });
      }
      codigoPadreFinal = padreExiste.codigo;
    }

    // Validar o autogenerar código
    let codigoFinal = String(codigo || '').replace(/\s+/g, '').trim();
    if (!codigoFinal) {
      codigoFinal = await generarSiguienteCodigoDisponible(nivelFinal, codigoPadreFinal);
    } else {
      if (!/^\d{4,5}-\d{4}$/.test(codigoFinal)) {
        return res.status(400).json({
          error: 'Formato de código inválido',
          mensaje: 'El código debe seguir el formato institucional XXXXX-XXXX (ejemplo: 20100-0090), o dejarse vacío para autogenerarlo.'
        });
      }

      const dupCodigo = await db.get('SELECT id, descripcion FROM catalogo_sudebip WHERE codigo = ?', [codigoFinal]);
      if (dupCodigo) {
        return res.status(409).json({
          error: 'Código duplicado',
          mensaje: `El código '${codigoFinal}' ya existe en el catálogo (${dupCodigo.descripcion}).`
        });
      }
    }

    // Prevenir duplicados exactos por descripción bajo el mismo padre
    const dupDesc = await db.get(
      'SELECT codigo FROM catalogo_sudebip WHERE UPPER(TRIM(descripcion)) = ? AND COALESCE(codigo_padre, \'\') = ?',
      [descLimpia.toUpperCase(), codigoPadreFinal || '']
    );
    if (dupDesc) {
      return res.status(409).json({
        error: 'Descripción duplicada',
        mensaje: `Ya existe una entrada con el nombre '${descLimpia}' bajo esa misma categoría (${dupDesc.codigo}).`
      });
    }

    const insertRes = await db.run(
      'INSERT INTO catalogo_sudebip (codigo, descripcion, nivel, codigo_padre) VALUES (?, ?, ?, ?)',
      [codigoFinal, descLimpia, nivelFinal, codigoPadreFinal]
    );

    try {
      await reconciliarInconsistenciasCatalogo(db, codigoFinal);
    } catch (recErr) {
      console.warn('[CATALOGO] No se pudieron reconciliar inconsistencias tras alta manual:', recErr.message);
    }

    const nuevoItem = {
      id: insertRes.lastInsertRowid,
      codigo: codigoFinal,
      descripcion: descLimpia,
      nivel: nivelFinal,
      codigo_padre: codigoPadreFinal
    };

    return res.status(201).json({
      success: true,
      item: nuevoItem,
      mensaje: `Se agregó "${descLimpia}" (${codigoFinal}) al catálogo activo.`
    });
  } catch (error) {
    console.error('[CATALOGO] Error al agregar manualmente:', error);
    return res.status(500).json({ error: error.message || 'No se pudo guardar la nueva clasificación.' });
  }
}

module.exports = {
  listarCatalogo,
  obtenerResumenCatalogo,
  previsualizarCatalogoPdf,
  confirmarImportacionCatalogo,
  importarCatalogoPdf,
  agregarManualCatalogo
};
