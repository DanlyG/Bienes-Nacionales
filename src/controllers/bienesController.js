/**
 * ==============================================================================
 * CONTROLADOR DE INVENTARIO Y BIENES MUEBLES (bienesController.js)
 * ==============================================================================
 * Maneja el ciclo de inventario patrimonial:
 * - Filtros por Responsable (incluyendo 'Sin responsable asignado').
 * - Áreas / Unidades de Trabajo dinámicas (listar y crear nueva área).
 * - Generador de QR consecutivo autoincremental sincronizado con la Base de Datos.
 * - Soporte para Periféricos con Bien Público Compartido y asociación de bienes.
 * - Edición consciente con registro automático de modificaciones.
 */

const { db } = require('../../database/db');
const { evaluarInconsistenciasBien } = require('../services/inconsistenciasService');

let tablaResponsablesVerificada = false;

/**
 * Garantiza que la tabla 'responsables' exista incluso en entornos Serverless (Vercel)
 * donde no se ejecuta runSeed() al arrancar.
 */
async function asegurarTablaResponsables() {
  if (tablaResponsablesVerificada) return;
  await db.run(`
    CREATE TABLE IF NOT EXISTS responsables (
      id SERIAL PRIMARY KEY,
      nombre TEXT UNIQUE NOT NULL,
      creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  tablaResponsablesVerificada = true;
}

/**
 * Listar bienes activos con filtros avanzados (estado, área, responsable, búsqueda)
 */
async function listarBienes(req, res) {
  try {
    const { busqueda, estado, unidad_trabajo, responsable, clasificacion, solo_inconsistencias } = req.query;

    let sql = `
      SELECT b.*
      FROM bienes b
      WHERE b.estado != 'DESINCORPORADO'
    `;
    const params = [];

    // Filtro de búsqueda general
    if (busqueda && busqueda.trim() !== '') {
      const q = `%${busqueda.trim()}%`;
      sql += ` AND (
        b.bien_publico ILIKE ? OR
        b.descripcion ILIKE ? OR
        b.serial ILIKE ? OR
        b.marca ILIKE ? OR
        b.modelo ILIKE ? OR
        b.codigo_qr ILIKE ? OR
        b.responsable_uso ILIKE ? OR
        b.clasificacion_sudebip ILIKE ? OR
        b.subcategoria ILIKE ? OR
        b.categoria_general ILIKE ?
      )`;
      params.push(q, q, q, q, q, q, q, q, q, q);
    }

    // Filtro por estado ('OPERATIVO' o 'INOPERATIVO')
    if (estado && estado !== 'TODOS') {
      sql += ` AND b.estado = ?`;
      params.push(estado);
    }

    // Filtro por Área / Dependencia (coincidencia exacta y flexible sin distinguir mayúsculas ni espacios)
    if (unidad_trabajo && unidad_trabajo !== 'TODAS') {
      const uLimpia = unidad_trabajo.trim().toUpperCase();
      sql += ` AND (
        UPPER(TRIM(b.unidad_trabajo)) = ?
        OR UPPER(TRIM(b.unidad_trabajo)) LIKE ?
        OR ? LIKE '%' || UPPER(TRIM(b.unidad_trabajo)) || '%'
      )`;
      params.push(uLimpia, `${uLimpia}%`, uLimpia);
    }

    // FILTRO ADICIONAL POR RESPONSABLE
    if (responsable && responsable !== 'TODOS') {
      if (responsable === 'SIN_RESPONSABLE') {
        sql += ` AND (b.responsable_uso IS NULL OR b.responsable_uso = '' OR TRIM(b.responsable_uso) = '')`;
      } else {
        sql += ` AND b.responsable_uso = ?`;
        params.push(responsable);
      }
    }

    // FILTRO ADICIONAL POR CLASIFICACIÓN (Categoría o Subcategoría)
    if (clasificacion && clasificacion !== 'TODAS') {
      const cleanClasif = clasificacion.trim();
      const prefijo = cleanClasif.split('-')[0].substring(0, 2);
      sql += ` AND (
        b.clasificacion_sudebip = ? OR
        b.clasificacion_sudebip ILIKE ? OR
        b.subcategoria ILIKE ? OR
        b.categoria_general ILIKE ?
      )`;
      params.push(cleanClasif, `${prefijo}%`, `%${cleanClasif}%`, `%${cleanClasif}%`);
    }

    // Filtro de alertas de importación
    if (solo_inconsistencias === 'true') {
      sql += ` AND b.inconsistencias IS NOT NULL AND b.inconsistencias != '' AND b.inconsistencias != '[]'`;
    }

    sql += ` ORDER BY b.bien_publico ASC, b.es_periferico ASC, b.id ASC`;

    const rows = await db.query(sql, params);
    return res.json(rows);
  } catch (error) {
    console.error('Error al listar bienes:', error);
    return res.status(500).json({ error: 'Error al obtener la lista de bienes.' });
  }
}

/**
 * Obtener lista de responsables únicos para el filtro y selector de inventario
 */
async function listarResponsables(req, res) {
  try {
    await asegurarTablaResponsables();
    const rows = await db.query(`
      SELECT DISTINCT sub.nombre AS responsable_uso FROM (
        SELECT nombre FROM responsables WHERE nombre IS NOT NULL AND TRIM(nombre) != ''
        UNION
        SELECT responsable_uso AS nombre FROM bienes
        WHERE estado != 'DESINCORPORADO' AND responsable_uso IS NOT NULL AND TRIM(responsable_uso) != ''
      ) AS sub
      ORDER BY sub.nombre ASC
    `);
    const responsables = rows.map(r => r.responsable_uso);
    return res.json(responsables);
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}

/**
 * Registrar un nuevo responsable en el catálogo
 */
async function crearResponsable(req, res) {
  try {
    await asegurarTablaResponsables();
    const { nombre } = req.body;
    if (!nombre || !nombre.trim()) {
      return res.status(400).json({ error: 'Debe ingresar el nombre del responsable.' });
    }
    const cleanNombre = nombre.trim();
    const existe = await db.get(
      'SELECT id, nombre FROM responsables WHERE UPPER(TRIM(nombre)) = UPPER(?)',
      [cleanNombre]
    );
    if (!existe) {
      await db.run('INSERT INTO responsables (nombre) VALUES (?)', [cleanNombre]);
    }
    return res.status(201).json({
      mensaje: `Responsable '${cleanNombre}' registrado en el catálogo.`,
      nombre: existe ? existe.nombre : cleanNombre
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}

/**
 * Listar todas las Áreas / Unidades de Trabajo registradas
 * Excluye áreas ficticias o genéricas (como 'ADMINISTRACION') cuando existen áreas oficiales reales
 * como 'COORDINACION DE ADMINISTRACION' y ningún bien activo pertenece a ella.
 */
async function listarAreas(req, res) {
  try {
    // Si existen bienes residuales con 'ADMINISTRACION', reasignarlos a 'COORDINACION DE ADMINISTRACION'
    try {
      await db.run(
        "UPDATE bienes SET unidad_trabajo = 'COORDINACION DE ADMINISTRACION' WHERE UPPER(TRIM(unidad_trabajo)) = 'ADMINISTRACION'"
      );
      await db.run(
        "DELETE FROM areas WHERE UPPER(TRIM(nombre)) = 'ADMINISTRACION'"
      );
    } catch (migErr) {
      // Ignorar errores de migración leve
    }

    // Unir áreas únicas normalizadas de bienes y tabla areas, omitiendo ADMINISTRACION
    const rows = await db.query(`
      SELECT DISTINCT UPPER(TRIM(unidad_trabajo)) as nombre
      FROM bienes
      WHERE estado != 'DESINCORPORADO' AND unidad_trabajo IS NOT NULL AND TRIM(unidad_trabajo) != ''
        AND UPPER(TRIM(unidad_trabajo)) != 'ADMINISTRACION'
      UNION
      SELECT DISTINCT UPPER(TRIM(nombre)) as nombre
      FROM areas
      WHERE nombre IS NOT NULL AND TRIM(nombre) != ''
        AND UPPER(TRIM(nombre)) != 'ADMINISTRACION'
      ORDER BY nombre ASC
    `);
    return res.json(rows.map(r => r.nombre));
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}

/**
 * Registrar una nueva Área / Unidad de Trabajo dinámica (+ Añadir nueva)
 */
async function crearArea(req, res) {
  try {
    const { nombre, descripcion } = req.body;
    if (!nombre || nombre.trim() === '') {
      return res.status(400).json({ error: 'El nombre del área es obligatorio.' });
    }

    const areaLimpia = nombre.trim().toUpperCase();
    const existe = await db.get('SELECT id FROM areas WHERE nombre = ?', [areaLimpia]);

    if (!existe) {
      await db.run(
        'INSERT INTO areas (nombre, descripcion) VALUES (?, ?)',
        [areaLimpia, descripcion ? descripcion.trim() : null]
      );
    }

    return res.json({
      mensaje: `Área '${areaLimpia}' guardada exitosamente.`,
      area: areaLimpia
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}

/**
 * Actualizar / Renombrar un Área existente y sincronizar los bienes asociados
 */
async function actualizarArea(req, res) {
  try {
    const { nombreActual } = req.params;
    const { nombreNuevo, descripcion } = req.body;

    if (!nombreActual || !nombreActual.trim()) {
      return res.status(400).json({ error: 'Debe especificar el área actual a renombrar.' });
    }
    if (!nombreNuevo || !nombreNuevo.trim()) {
      return res.status(400).json({ error: 'Debe ingresar el nuevo nombre del área.' });
    }

    const actual = nombreActual.trim().toUpperCase();
    const nuevo = nombreNuevo.trim().toUpperCase();

    if (actual === nuevo) {
      return res.json({ mensaje: 'No hay cambios en el nombre del área.', area: nuevo });
    }

    // Actualizar en tabla areas evitando conflictos UNIQUE si el área destino ya existe
    const areaNuevoExiste = await db.get('SELECT id FROM areas WHERE UPPER(TRIM(nombre)) = ?', [nuevo]);
    const areaRow = await db.get('SELECT id FROM areas WHERE UPPER(TRIM(nombre)) = ?', [actual]);

    if (areaNuevoExiste) {
      if (areaRow && areaRow.id !== areaNuevoExiste.id) {
        await db.run('DELETE FROM areas WHERE id = ?', [areaRow.id]);
      }
    } else {
      if (areaRow) {
        await db.run(
          'UPDATE areas SET nombre = ?, descripcion = COALESCE(?, descripcion) WHERE id = ?',
          [nuevo, descripcion ? descripcion.trim() : null, areaRow.id]
        );
      } else {
        await db.run(
          'INSERT INTO areas (nombre, descripcion) VALUES (?, ?)',
          [nuevo, descripcion ? descripcion.trim() : 'Creada por renombramiento']
        );
      }
    }

    // Actualizar en tabla bienes
    const resultadoBienes = await db.run(
      'UPDATE bienes SET unidad_trabajo = ?, actualizado_en = CURRENT_TIMESTAMP WHERE UPPER(TRIM(unidad_trabajo)) = ?',
      [nuevo, actual]
    );

    const cambiados = resultadoBienes ? resultadoBienes.changes || 0 : 0;

    // Registrar en auditoría
    try {
      await db.run(
        `INSERT INTO auditoria_sistema (tipo_evento, descripcion, usuario_id, usuario_nombre, usuario_rol, ip)
         VALUES ('EDICION_AREA', ?, ?, ?, ?, ?)`,
        [
          `Renombramiento de área: '${actual}' → '${nuevo}' (${cambiados} bienes actualizados)`,
          req.user ? req.user.id : null,
          req.user ? req.user.nombre : 'Administrador',
          req.user ? req.user.rol : 'administrador',
          req.ip || '127.0.0.1'
        ]
      );
    } catch (auditErr) {
      console.warn('[AUDITORIA] Advertencia:', auditErr.message);
    }

    return res.json({
      mensaje: `Área '${actual}' renombrada a '${nuevo}' exitosamente (${cambiados} bien(es) actualizados).`,
      area: nuevo,
      bienesAfectados: cambiados
    });
  } catch (error) {
    console.error('Error al actualizar área:', error);
    return res.status(500).json({ error: 'Error al actualizar área: ' + error.message });
  }
}

/**
 * Eliminar un Área vacía
 */
async function eliminarArea(req, res) {
  try {
    const { nombre } = req.params;
    if (!nombre || !nombre.trim()) {
      return res.status(400).json({ error: 'Debe especificar el área a eliminar.' });
    }

    const areaLimpia = nombre.trim().toUpperCase();

    // Comprobar si existen bienes activos en esta área
    const activos = await db.get(
      "SELECT COUNT(id) as total FROM bienes WHERE UPPER(TRIM(unidad_trabajo)) = ? AND estado != 'DESINCORPORADO'",
      [areaLimpia]
    );

    if (activos && activos.total > 0) {
      return res.status(400).json({
        error: `No es posible eliminar el área '${areaLimpia}' porque contiene ${activos.total} bien(es) activo(s). Trasládelos a otra área antes de eliminarla.`
      });
    }

    // Eliminar de tabla areas
    await db.run('DELETE FROM areas WHERE UPPER(TRIM(nombre)) = ?', [areaLimpia]);

    // Registrar en auditoría
    try {
      await db.run(
        `INSERT INTO auditoria_sistema (tipo_evento, descripcion, usuario_id, usuario_nombre, usuario_rol, ip)
         VALUES ('ELIMINACION_AREA', ?, ?, ?, ?, ?)`,
        [
          `Eliminación del área: '${areaLimpia}'`,
          req.user ? req.user.id : null,
          req.user ? req.user.nombre : 'Administrador',
          req.user ? req.user.rol : 'administrador',
          req.ip || '127.0.0.1'
        ]
      );
    } catch (auditErr) {
      console.warn('[AUDITORIA] Advertencia:', auditErr.message);
    }

    return res.json({ mensaje: `Área '${areaLimpia}' eliminada exitosamente.` });
  } catch (error) {
    console.error('Error al eliminar área:', error);
    return res.status(500).json({ error: 'Error al eliminar área: ' + error.message });
  }
}

/**
 * Calcular el siguiente código QR correlativo disponible sincronizado con la BD
 * Examina todos los códigos QR existentes (ej: 'QR-001', 'QR-020') y retorna el máximo + 1
 */
async function obtenerSiguienteQr(req, res) {
  try {
    const rows = await db.query(`
      SELECT codigo_qr
      FROM bienes
      WHERE codigo_qr IS NOT NULL AND codigo_qr != ''
    `);

    let maxNum = 0;
    const patron = /^QR-(\d+)$/i;

    rows.forEach(r => {
      const match = r.codigo_qr.trim().match(patron);
      if (match) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > maxNum) {
          maxNum = num;
        }
      }
    });

    const siguienteNum = maxNum + 1;
    // Formatear con padding de 3 dígitos (ej: QR-001, QR-021)
    const siguienteQr = `QR-${String(siguienteNum).padStart(3, '0')}`;

    return res.json({
      siguiente_qr: siguienteQr,
      max_existente: maxNum,
      total_con_qr: rows.length
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}

/**
 * Obtener detalle de un bien por su ID interno
 */
async function obtenerBienPorId(req, res) {
  try {
    const { id } = req.params;
    const bien = await db.get('SELECT * FROM bienes WHERE id = ?', [id]);

    if (!bien) {
      return res.status(404).json({ error: 'Bien mueble no encontrado.' });
    }

    // Elementos periféricos asociados que comparten el mismo número de bien público
    const asociados = await db.query(
      `SELECT id, bien_publico, descripcion, marca, modelo, serial, estado, es_periferico, codigo_qr
       FROM bienes
       WHERE bien_publico = ? AND id != ? AND estado != 'DESINCORPORADO'
       ORDER BY es_periferico ASC, id ASC`,
      [bien.bien_publico, bien.id]
    );

    const historial = await db.query(
      `SELECT * FROM historial_bienes WHERE bien_id = ? ORDER BY fecha DESC`,
      [bien.id]
    );

    return res.json({
      bien,
      asociados,
      historial
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}

/**
 * Buscar bien por Código QR o Número de Bien Público
 */
async function buscarPorCodigo(req, res) {
  try {
    const { codigo } = req.query;
    if (!codigo || codigo.trim() === '') {
      return res.status(400).json({ error: 'Debe ingresar un código QR o número de bien público.' });
    }

    const cleanCodigo = codigo.trim();
    const cleanUpper = cleanCodigo.toUpperCase();

    // Normalizar formato de código QR (ej: qr1, qr-001, QR 1 -> QR001 y variante QR-001)
    let codigoQrNormalizado = cleanUpper;
    let codigoQrConGuion = cleanUpper;
    const matchQr = cleanUpper.match(/^QR[\-_ ]?(\d+)$/i);
    if (matchQr) {
      const numPad = String(parseInt(matchQr[1], 10)).padStart(3, '0');
      codigoQrNormalizado = `QR${numPad}`;
      codigoQrConGuion = `QR-${numPad}`;
    }

    // 1. Buscar coincidencia por código QR en bienes (tolerante a mayúsculas y formato con/sin guion)
    let items = await db.query(
      `SELECT * FROM bienes 
       WHERE (UPPER(TRIM(codigo_qr)) = ? OR UPPER(TRIM(codigo_qr)) = ? OR UPPER(TRIM(codigo_qr)) = ?)
         AND estado != 'DESINCORPORADO'
       ORDER BY es_periferico ASC, id ASC`,
      [cleanUpper, codigoQrNormalizado, codigoQrConGuion]
    );

    // 2. Si no encontró directo en bienes, verificar si el QR está ASIGNADO en codigos_qr
    //    y tomar el Número de Bien Público asociado como clave principal de consulta
    if (items.length === 0 && matchQr) {
      const qrAsignado = await db.get(
        `SELECT bien_id, bien_publico FROM codigos_qr
         WHERE (UPPER(TRIM(codigo)) = ? OR UPPER(TRIM(codigo)) = ? OR UPPER(TRIM(codigo)) = ?)
           AND estado = 'ASIGNADO'`,
        [cleanUpper, codigoQrNormalizado, codigoQrConGuion]
      );
      if (qrAsignado) {
        if (qrAsignado.bien_publico) {
          items = await db.query(
            `SELECT * FROM bienes WHERE UPPER(TRIM(bien_publico)) = UPPER(TRIM(?)) AND estado != 'DESINCORPORADO'
             ORDER BY es_periferico ASC, id ASC`,
            [qrAsignado.bien_publico]
          );
        }
        if (items.length === 0 && qrAsignado.bien_id) {
          items = await db.query(
            `SELECT * FROM bienes WHERE id = ? AND estado != 'DESINCORPORADO'`,
            [qrAsignado.bien_id]
          );
        }
      }
    }

    // 3. Si no encontró por QR, buscar directamente por bien_publico
    if (items.length === 0) {
      items = await db.query(
        `SELECT * FROM bienes WHERE UPPER(TRIM(bien_publico)) = ? AND estado != 'DESINCORPORADO'
         ORDER BY es_periferico ASC, id ASC`,
        [cleanUpper]
      );
    }

    if (items.length === 0) {
      // Verificar si es un código QR genérico disponible para asignación
      const qrDisponible = await db.get(
        "SELECT * FROM codigos_qr WHERE (UPPER(TRIM(codigo)) = ? OR UPPER(TRIM(codigo)) = ?) AND estado = 'DISPONIBLE'",
        [cleanUpper, codigoQrNormalizado]
      );
      const esFormatoQr = /^QR[\-_ ]?\d+$/i.test(cleanCodigo);

      if (qrDisponible || esFormatoQr) {
        return res.json({
          encontrado: false,
          es_qr_disponible: true,
          codigo_qr: qrDisponible ? qrDisponible.codigo : codigoQrNormalizado,
          mensaje: `El código QR '${qrDisponible ? qrDisponible.codigo : codigoQrNormalizado}' está generado y disponible, pero aún no ha sido asignado a ningún bien mueble.`
        });
      }

      return res.status(404).json({
        encontrado: false,
        es_qr_disponible: false,
        codigo: cleanCodigo,
        mensaje: `No se encontró ningún bien activo asociado al código '${cleanCodigo}'.`
      });
    }

    const bienPrincipal = items[0];
    const todosRelacionados = await db.query(
      `SELECT * FROM bienes WHERE bien_publico = ? AND estado != 'DESINCORPORADO' ORDER BY es_periferico ASC, id ASC`,
      [bienPrincipal.bien_publico]
    );

    return res.json({
      encontrado: true,
      bien: bienPrincipal,
      elementos_asociados: todosRelacionados
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}

/**
 * Registrar un Nuevo Bien Mueble
 */
async function crearBien(req, res) {
  try {
    const {
      bien_publico,
      descripcion,
      clasificacion_sudebip,
      categoria_general,
      subcategoria,
      marca,
      modelo,
      serial,
      color,
      costo,
      estado,
      unidad_trabajo,
      responsable_uso,
      observaciones,
      codigo_qr,
      es_periferico
    } = req.body;

    if (!bien_publico || !descripcion || !clasificacion_sudebip || !marca || !modelo || !serial || !estado) {
      return res.status(400).json({
        error: 'Campos requeridos faltantes',
        mensaje: 'Debe completar: Número de Bien, Descripción, Clasificación, Marca, Modelo, Serial y Estado.'
      });
    }

    if (estado !== 'OPERATIVO' && estado !== 'INOPERATIVO') {
      return res.status(400).json({
        error: 'Estado no admitido',
        mensaje: "El estado debe ser estrictamente 'OPERATIVO' o 'INOPERATIVO'."
      });
    }

    // Si viene código QR, verificar que no esté ocupado por otro bien activo
    if (codigo_qr && codigo_qr.trim() !== '') {
      const qrEnUso = await db.get(
        `SELECT id, bien_publico, descripcion FROM bienes WHERE codigo_qr = ? AND estado != 'DESINCORPORADO'`,
        [codigo_qr.trim()]
      );
      if (qrEnUso) {
        return res.status(400).json({
          error: 'Código QR ya ocupado',
          mensaje: `El código QR '${codigo_qr}' ya se encuentra asignado al bien '${qrEnUso.bien_publico}' (${qrEnUso.descripcion}).`
        });
      }
    }

    // Registrar el área en la tabla 'areas' automáticamente si es nueva
    const areaFinal = unidad_trabajo ? unidad_trabajo.trim().toUpperCase() : 'DEPOSITO';
    const existeArea = await db.get('SELECT id FROM areas WHERE nombre = ?', [areaFinal]);
    if (!existeArea) {
      await db.run('INSERT INTO areas (nombre) VALUES (?)', [areaFinal]);
    }

    // Registrar el responsable en el catálogo si se proporcionó
    if (responsable_uso && responsable_uso.trim() !== '') {
      await asegurarTablaResponsables();
      const respLimpio = responsable_uso.trim();
      const existeResp = await db.get('SELECT id FROM responsables WHERE UPPER(TRIM(nombre)) = UPPER(?)', [respLimpio]);
      if (!existeResp) {
        await db.run('INSERT INTO responsables (nombre) VALUES (?)', [respLimpio]);
      }
    }

    const result = await db.run(
      `INSERT INTO bienes (
        bien_publico, descripcion, clasificacion_sudebip, categoria_general, subcategoria,
        marca, modelo, serial, color, costo, estado, unidad_trabajo, responsable_uso,
        observaciones, codigo_qr, es_periferico, creado_por
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        bien_publico.trim(),
        descripcion.trim(),
        clasificacion_sudebip.trim(),
        categoria_general || null,
        subcategoria || null,
        marca.trim(),
        modelo.trim(),
        serial.trim(),
        color ? color.trim() : null,
        costo ? parseFloat(costo) : 0.0,
        estado,
        areaFinal,
        responsable_uso ? responsable_uso.trim() : null,
        observaciones ? observaciones.trim() : null,
        codigo_qr ? codigo_qr.trim() : null,
        es_periferico ? 1 : 0,
        req.user ? req.user.nombre : 'Sistema'
      ]
    );

    const nuevoId = result.lastInsertRowid;

    await db.run(
      `INSERT INTO historial_bienes (bien_id, bien_publico, tipo_evento, descripcion_cambio, usuario_id, usuario_nombre, usuario_rol)
       VALUES (?, ?, 'CREACION', ?, ?, ?, ?)`,
      [
        nuevoId,
        bien_publico.trim(),
        `Registro inicial del activo [${descripcion.trim()}] en estado [${estado}] y área [${areaFinal}]`,
        req.user.id,
        req.user.nombre,
        req.user.rol
      ]
    );

    return res.status(201).json({
      mensaje: 'Bien registrado satisfactoriamente.',
      id: nuevoId
    });
  } catch (error) {
    console.error('Error al crear bien:', error);
    return res.status(500).json({ error: error.message });
  }
}

/**
 * Edición Consciente de un Bien Mueble
 */
async function actualizarBien(req, res) {
  try {
    const { id } = req.params;
    const datosNuevos = req.body;

    const actual = await db.get('SELECT * FROM bienes WHERE id = ?', [id]);
    if (!actual) {
      return res.status(404).json({ error: 'Bien no encontrado.' });
    }

    if (actual.estado === 'DESINCORPORADO') {
      return res.status(400).json({ error: 'Un bien desincorporado no puede editarse.' });
    }

    if (datosNuevos.estado && datosNuevos.estado !== 'OPERATIVO' && datosNuevos.estado !== 'INOPERATIVO') {
      return res.status(400).json({ error: "El estado debe ser 'OPERATIVO' o 'INOPERATIVO'." });
    }

    if (datosNuevos.codigo_qr && datosNuevos.codigo_qr.trim() !== actual.codigo_qr) {
      const qrEnUso = await db.get(
        `SELECT id, bien_publico FROM bienes WHERE codigo_qr = ? AND id != ? AND estado != 'DESINCORPORADO'`,
        [datosNuevos.codigo_qr.trim(), id]
      );
      if (qrEnUso) {
        return res.status(400).json({
          error: `El código QR '${datosNuevos.codigo_qr}' ya pertenece al bien '${qrEnUso.bien_publico}'.`
        });
      }
    }

    // Registrar el área en la tabla 'areas' si es nueva
    if (datosNuevos.unidad_trabajo) {
      const areaFinal = datosNuevos.unidad_trabajo.trim().toUpperCase();
      const existeArea = await db.get('SELECT id FROM areas WHERE nombre = ?', [areaFinal]);
      if (!existeArea) {
        await db.run('INSERT INTO areas (nombre) VALUES (?)', [areaFinal]);
      }
    }

    // Registrar el responsable en la tabla 'responsables' si es nuevo
    if (datosNuevos.responsable_uso && datosNuevos.responsable_uso.trim() !== '') {
      await asegurarTablaResponsables();
      const respLimpio = datosNuevos.responsable_uso.trim();
      const existeResp = await db.get('SELECT id FROM responsables WHERE UPPER(TRIM(nombre)) = UPPER(?)', [respLimpio]);
      if (!existeResp) {
        await db.run('INSERT INTO responsables (nombre) VALUES (?)', [respLimpio]);
      }
    }

    const camposMonitoreados = [
      'bien_publico', 'descripcion', 'clasificacion_sudebip', 'marca', 'modelo',
      'serial', 'color', 'costo', 'estado', 'unidad_trabajo', 'responsable_uso',
      'observaciones', 'codigo_qr', 'es_periferico'
    ];

    const diferencias = {};
    const cambiosTexto = [];

    camposMonitoreados.forEach(campo => {
      if (datosNuevos[campo] !== undefined) {
        let valNuevo = datosNuevos[campo];
        let valViejo = actual[campo];

        if (campo === 'costo') {
          valNuevo = parseFloat(valNuevo) || 0.0;
          valViejo = parseFloat(valViejo) || 0.0;
        }

        if (String(valNuevo).trim() !== String(valViejo || '').trim()) {
          diferencias[campo] = { anterior: valViejo, nuevo: valNuevo };
          cambiosTexto.push(`${campo}: '${valViejo || 'vacío'}' → '${valNuevo}'`);
        }
      }
    });

    const clasificacionFinal = datosNuevos.clasificacion_sudebip !== undefined
      ? datosNuevos.clasificacion_sudebip.trim()
      : actual.clasificacion_sudebip;
    const serialFinal = datosNuevos.serial !== undefined
      ? datosNuevos.serial.trim()
      : actual.serial;

    const catalogoMatch = clasificacionFinal
      ? await db.get('SELECT codigo FROM catalogo_sudebip WHERE codigo = ?', [clasificacionFinal.trim()])
      : null;
    const codigosValidos = new Set(catalogoMatch ? [catalogoMatch.codigo.trim()] : []);
    const nuevasInconsistencias = evaluarInconsistenciasBien(
      { clasificacion_sudebip: clasificacionFinal, serial: serialFinal },
      codigosValidos
    );
    const inconsistenciasActuales = actual.inconsistencias && actual.inconsistencias !== '[]'
      ? actual.inconsistencias
      : null;
    const cambioInconsistencias = nuevasInconsistencias !== inconsistenciasActuales;

    if (cambiosTexto.length === 0 && !cambioInconsistencias) {
      return res.json({ mensaje: 'No se detectaron modificaciones en el bien.' });
    }

    if (cambiosTexto.length === 0 && cambioInconsistencias) {
      await db.run(
        'UPDATE bienes SET inconsistencias = ?, actualizado_en = CURRENT_TIMESTAMP WHERE id = ?',
        [nuevasInconsistencias, id]
      );
      return res.json({
        mensaje: 'Alertas de inconsistencia actualizadas.',
        cambios: { inconsistencias: { anterior: inconsistenciasActuales, nuevo: nuevasInconsistencias } }
      });
    }

    let tipoEvento = 'EDICION';
    if (diferencias.estado) tipoEvento = 'CAMBIO_ESTADO';
    else if (diferencias.unidad_trabajo) tipoEvento = 'CAMBIO_UBICACION';
    else if (diferencias.codigo_qr) tipoEvento = 'ASIGNACION_QR';

    await db.run(
      `UPDATE bienes SET
        bien_publico = ?,
        descripcion = ?,
        clasificacion_sudebip = ?,
        categoria_general = COALESCE(?, categoria_general),
        subcategoria = COALESCE(?, subcategoria),
        marca = ?,
        modelo = ?,
        serial = ?,
        color = ?,
        costo = ?,
        estado = ?,
        unidad_trabajo = ?,
        responsable_uso = ?,
        observaciones = ?,
        codigo_qr = ?,
        es_periferico = ?,
        inconsistencias = ?,
        actualizado_en = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [
        datosNuevos.bien_publico !== undefined ? datosNuevos.bien_publico.trim() : actual.bien_publico,
        datosNuevos.descripcion !== undefined ? datosNuevos.descripcion.trim() : actual.descripcion,
        clasificacionFinal,
        datosNuevos.categoria_general || null,
        datosNuevos.subcategoria || null,
        datosNuevos.marca !== undefined ? datosNuevos.marca.trim() : actual.marca,
        datosNuevos.modelo !== undefined ? datosNuevos.modelo.trim() : actual.modelo,
        serialFinal,
        datosNuevos.color !== undefined ? datosNuevos.color.trim() : actual.color,
        datosNuevos.costo !== undefined ? parseFloat(datosNuevos.costo) : actual.costo,
        datosNuevos.estado !== undefined ? datosNuevos.estado : actual.estado,
        datosNuevos.unidad_trabajo !== undefined ? datosNuevos.unidad_trabajo.trim().toUpperCase() : actual.unidad_trabajo,
        datosNuevos.responsable_uso !== undefined ? datosNuevos.responsable_uso.trim() : actual.responsable_uso,
        datosNuevos.observaciones !== undefined ? datosNuevos.observaciones.trim() : actual.observaciones,
        datosNuevos.codigo_qr !== undefined ? (datosNuevos.codigo_qr ? datosNuevos.codigo_qr.trim() : null) : actual.codigo_qr,
        datosNuevos.es_periferico !== undefined ? (datosNuevos.es_periferico ? 1 : 0) : actual.es_periferico,
        nuevasInconsistencias,
        id
      ]
    );

    await db.run(
      `INSERT INTO historial_bienes (bien_id, bien_publico, tipo_evento, descripcion_cambio, detalles_json, usuario_id, usuario_nombre, usuario_rol)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        datosNuevos.bien_publico || actual.bien_publico,
        tipoEvento,
        `Modificaciones: ${cambiosTexto.join(', ')}`,
        JSON.stringify(diferencias),
        req.user.id,
        req.user.nombre,
        req.user.rol
      ]
    );

    return res.json({
      mensaje: 'Bien actualizado con éxito.',
      cambios: diferencias
    });
  } catch (error) {
    console.error('Error al actualizar bien:', error);
    return res.status(500).json({ error: error.message });
  }
}

/**
 * Asignar código QR a un bien existente
 */
async function asignarQr(req, res) {
  try {
    const { bien_id, codigo_qr } = req.body;

    if (!bien_id || !codigo_qr) {
      return res.status(400).json({ error: 'Se requiere el ID del bien y el código QR.' });
    }

    const bien = await db.get('SELECT * FROM bienes WHERE id = ?', [bien_id]);
    if (!bien) return res.status(404).json({ error: 'Bien no encontrado.' });

    const enUso = await db.get(
      `SELECT id, bien_publico FROM bienes WHERE codigo_qr = ? AND id != ? AND estado != 'DESINCORPORADO'`,
      [codigo_qr.trim(), bien_id]
    );
    if (enUso) {
      return res.status(400).json({
        error: `El código QR '${codigo_qr}' ya está vinculado al bien '${enUso.bien_publico}'.`
      });
    }

    await db.run(
      'UPDATE bienes SET codigo_qr = ?, actualizado_en = CURRENT_TIMESTAMP WHERE id = ?',
      [codigo_qr.trim().toUpperCase(), bien_id]
    );

    // Sincronizar en tabla codigos_qr
    const cleanQr = codigo_qr.trim().toUpperCase();
    const qrDb = await db.get('SELECT id FROM codigos_qr WHERE codigo = ?', [cleanQr]);
    if (qrDb) {
      await db.run(
        "UPDATE codigos_qr SET estado = 'ASIGNADO', bien_id = ?, bien_publico = ?, asignado_en = CURRENT_TIMESTAMP WHERE codigo = ?",
        [bien_id, bien.bien_publico, cleanQr]
      );
    } else {
      await db.run(
        "INSERT INTO codigos_qr (codigo, estado, bien_id, bien_publico, creado_por, asignado_en) VALUES (?, 'ASIGNADO', ?, ?, ?, CURRENT_TIMESTAMP)",
        [cleanQr, bien_id, bien.bien_publico, req.user ? req.user.nombre : 'Sistema']
      );
    }

    await db.run(
      `INSERT INTO historial_bienes (bien_id, bien_publico, tipo_evento, descripcion_cambio, usuario_id, usuario_nombre, usuario_rol)
       VALUES (?, ?, 'ASIGNACION_QR', ?, ?, ?, ?)`,
      [
        bien_id,
        bien.bien_publico,
        `Se vinculó el código QR [${codigo_qr.trim()}]`,
        req.user.id,
        req.user.nombre,
        req.user.rol
      ]
    );

    return res.json({ mensaje: 'Código QR vinculado exitosamente.' });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}

/**
 * Traslado por Lote: Reubicación masiva de bienes a una nueva Unidad de Trabajo
 * Soporta cambio de estado individual o masivo ('OPERATIVO' / 'INOPERATIVO')
 * y preserva el estado actual si no se modifica (regla de conservación).
 */
async function trasladarLote(req, res) {
  try {
    const { 
      item_ids, 
      items, 
      estados_por_id, 
      estado_global, 
      unidad_trabajo_destino, 
      responsable_destino, 
      nuevo_responsable 
    } = req.body;

    // Normalizar lista de IDs a procesar
    let listaIds = [];
    if (Array.isArray(items) && items.length > 0) {
      listaIds = items.map(it => (typeof it === 'object' ? it.id : it));
    } else if (Array.isArray(item_ids) && item_ids.length > 0) {
      listaIds = item_ids;
    }

    if (listaIds.length === 0) {
      return res.status(400).json({ error: 'Debe proporcionar una lista de bienes a trasladar.' });
    }

    if (!unidad_trabajo_destino || unidad_trabajo_destino.trim() === '') {
      return res.status(400).json({ error: 'Debe especificar el área o unidad de trabajo de destino.' });
    }

    const destinoLimpio = unidad_trabajo_destino.trim().toUpperCase();

    // Normalizar asignación de responsable de uso / custodio
    const rawResp = (responsable_destino !== undefined ? responsable_destino : nuevo_responsable);
    const tieneInstruccionResponsable = rawResp !== undefined && rawResp !== null && String(rawResp).trim() !== '' && String(rawResp).trim() !== '__CONSERVAR__';
    const dejarSinResponsable = String(rawResp).trim() === '__SIN_RESPONSABLE__';
    const nuevoResponsableLimpio = tieneInstruccionResponsable ? (dejarSinResponsable ? null : String(rawResp).trim()) : null;

    // Registrar el área de destino si no existe
    const areaExiste = await db.get('SELECT id FROM areas WHERE UPPER(TRIM(nombre)) = ?', [destinoLimpio]);
    if (!areaExiste) {
      await db.run('INSERT INTO areas (nombre, descripcion) VALUES (?, ?)', [destinoLimpio, 'Creada desde traslado por lote']);
    }

    // Mapa de estados asignados por ítem (si viene en items o estados_por_id)
    const mapaEstados = {};
    if (Array.isArray(items)) {
      items.forEach(it => {
        if (typeof it === 'object' && it.id && it.estado) {
          const est = String(it.estado).toUpperCase().trim();
          if (est === 'OPERATIVO' || est === 'INOPERATIVO') {
            mapaEstados[it.id] = est;
          }
        }
      });
    }
    if (estados_por_id && typeof estados_por_id === 'object') {
      Object.keys(estados_por_id).forEach(k => {
        const est = String(estados_por_id[k]).toUpperCase().trim();
        if (est === 'OPERATIVO' || est === 'INOPERATIVO') {
          mapaEstados[k] = est;
        }
      });
    }

    const estadoGlobalLimpio = (estado_global === 'OPERATIVO' || estado_global === 'INOPERATIVO')
      ? estado_global
      : null;

    let trasladados = 0;
    for (const id of listaIds) {
      const bien = await db.get("SELECT * FROM bienes WHERE id = ? AND estado != 'DESINCORPORADO'", [id]);
      if (!bien) continue;

      const origen = bien.unidad_trabajo || 'SIN ASIGNAR';
      const estadoAnterior = bien.estado || 'OPERATIVO';
      const responsableAnterior = bien.responsable_uso || 'SIN ASIGNAR';

      // Determinar estado final:
      // 1. Estado individual especificado para este bien
      // 2. Estado global (si se activó check masivo)
      // 3. Regla de conservación: conserva su estado original
      const estadoFinal = mapaEstados[id] || estadoGlobalLimpio || estadoAnterior;

      // Determinar responsable final:
      // Si el usuario especificó un nuevo custodio o seleccionó 'Sin responsable', se actualiza;
      // de lo contrario, conserva el responsable de uso original de cada bien.
      const responsableFinal = tieneInstruccionResponsable ? nuevoResponsableLimpio : bien.responsable_uso;

      // Actualizar unidad de trabajo, responsable y estado en la base de datos
      await db.run(
        'UPDATE bienes SET unidad_trabajo = ?, estado = ?, responsable_uso = ?, actualizado_en = CURRENT_TIMESTAMP WHERE id = ?',
        [destinoLimpio, estadoFinal, responsableFinal, id]
      );

      // Descripción del cambio para el historial de movimientos
      let descripcionEvento = `Reubicación por lote: trasladado desde '${origen}' hacia '${destinoLimpio}'`;
      if (estadoAnterior !== estadoFinal) {
        descripcionEvento += ` y cambio de estado a '${estadoFinal}'`;
      }
      if (tieneInstruccionResponsable && responsableAnterior !== (responsableFinal || 'SIN ASIGNAR')) {
        descripcionEvento += `, asignado a custodio: '${responsableFinal || 'SIN ASIGNAR'}'`;
      }

      // Registrar en historial_bienes con compatibilidad y fallback seguro de usuario
      const usuarioId = req.user ? req.user.id : (req.usuario ? req.usuario.id : null);
      const usuarioNombre = req.user ? (req.user.nombre_completo || req.user.nombre || 'Sistema') : (req.usuario ? (req.usuario.nombre_completo || req.usuario.nombre || 'Sistema') : 'Sistema');
      const usuarioRol = req.user ? (req.user.rol || 'SISTEMA') : (req.usuario ? (req.usuario.rol || 'SISTEMA') : 'SISTEMA');

      await db.run(
        `INSERT INTO historial_bienes (bien_id, bien_publico, tipo_evento, descripcion_cambio, detalles_json, usuario_id, usuario_nombre, usuario_rol)
         VALUES (?, ?, 'CAMBIO_UBICACION', ?, ?, ?, ?, ?)`,
        [
          bien.id,
          bien.bien_publico,
          descripcionEvento,
          JSON.stringify({
            origen: origen,
            destino: destinoLimpio,
            estado_anterior: estadoAnterior,
            estado_nuevo: estadoFinal,
            responsable_anterior: responsableAnterior,
            responsable_nuevo: responsableFinal
          }),
          usuarioId,
          usuarioNombre,
          usuarioRol
        ]
      );

      trasladados++;
    }

    return res.json({
      mensaje: `Se trasladaron ${trasladados} bien(es) exitosamente hacia '${destinoLimpio}'.`,
      trasladados: trasladados,
      destino: destinoLimpio
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}

/**
 * Corrección ortográfica y unificación masiva de nombres de responsables/custodios
 */
async function unificarResponsable(req, res) {
  try {
    const { nombreActual, nombreNuevo, confirmarUnificacion } = req.body;

    if (!nombreActual || !nombreActual.trim()) {
      return res.status(400).json({ error: 'Debe especificar el custodio actual que desea corregir.' });
    }
    if (!nombreNuevo || !nombreNuevo.trim()) {
      return res.status(400).json({ error: 'Debe ingresar el nuevo nombre corregido para el custodio.' });
    }

    const actual = nombreActual.trim();
    const nuevo = nombreNuevo.trim();

    if (actual === nuevo) {
      return res.status(400).json({ error: 'El nombre actual y el nuevo nombre son exactamente idénticos.' });
    }

    // Verificar si el nuevo nombre ya existe en la base de datos para otros bienes
    const existente = await db.get(
      `SELECT COUNT(id) as total FROM bienes
       WHERE UPPER(TRIM(responsable_uso)) = UPPER(TRIM(?))
         AND UPPER(TRIM(responsable_uso)) != UPPER(TRIM(?))`,
      [nuevo, actual]
    );

    const totalExistente = existente ? existente.total : 0;

    // Si ya existe y no se ha enviado confirmación explícita de unificación, devolver advertencia
    if (totalExistente > 0 && !confirmarUnificacion) {
      return res.json({
        requiereConfirmacion: true,
        coincidencias: totalExistente,
        nombreExistente: nuevo,
        mensaje: `El custodio '${nuevo}' ya tiene ${totalExistente} bien(es) registrado(s). ¿Desea unificar todos los bienes de '${actual}' bajo este mismo custodio?`
      });
    }

    // Ejecutar la actualización masiva de todos los bienes del custodio
    const resultado = await db.run(
      `UPDATE bienes
       SET responsable_uso = ?, actualizado_en = CURRENT_TIMESTAMP
       WHERE UPPER(TRIM(responsable_uso)) = UPPER(TRIM(?))`,
      [nuevo, actual]
    );

    const cambiados = resultado ? resultado.changes || 0 : 0;

    // Registrar en auditoría del sistema
    try {
      await db.run(
        `INSERT INTO auditoria_sistema (tipo_evento, descripcion, usuario_id, usuario_nombre, usuario_rol, ip)
         VALUES ('EDICION_RESPONSABLE', ?, ?, ?, ?, ?)`,
        [
          `Corrección/Unificación de custodio: '${actual}' → '${nuevo}' (${cambiados} bienes actualizados)`,
          req.user ? req.user.id : null,
          req.user ? req.user.nombre : 'Administrador',
          req.user ? req.user.rol : 'administrador',
          req.ip || '127.0.0.1'
        ]
      );
    } catch (auditErr) {
      console.warn('[AUDITORIA] Advertencia:', auditErr.message);
    }

    return res.json({
      mensaje: `Custodio '${actual}' actualizado a '${nuevo}' exitosamente (${cambiados} bien(es) modificados).`,
      actualizados: cambiados,
      nombreNuevo: nuevo
    });
  } catch (error) {
    console.error('Error al unificar responsable:', error);
    return res.status(500).json({ error: 'Error al actualizar custodio: ' + error.message });
  }
}

module.exports = {
  listarBienes,
  listarResponsables,
  crearResponsable,
  listarAreas,
  crearArea,
  actualizarArea,
  eliminarArea,
  obtenerSiguienteQr,
  obtenerBienPorId,
  buscarPorCodigo,
  crearBien,
  actualizarBien,
  asignarQr,
  trasladarLote,
  unificarResponsable
};
