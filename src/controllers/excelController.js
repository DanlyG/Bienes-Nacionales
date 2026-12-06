/**
 * ==============================================================================
 * CONTROLADOR DE IMPORTACIÓN Y EXPORTACIÓN EXCEL (excelController.js)
 * ==============================================================================
 * Funcionalidades clave:
 * 1. Compatibilidad completa con archivos .xls (Excel 97-2003 BIFF8) y .xlsx (OpenXML)
 *    mediante la librería SheetJS (xlsx), procesando buffers en memoria.
 * 2. Lector tolerante e inteligente de estructura en bloques por 'UNIDAD DE TRABAJO':
 *    - Detecta dinámicamente bloques como 'UNIDAD DE TRABAJO: <NOMBRE>'.
 *    - Mapea las 12 columnas oficiales institucionales (ITEM, BIEN PÚBLICO, DESCRIPCIÓN,
 *      CLASIFICACIÓN DEL BIEN, MARCA, MODELO, SERIAL, COLOR, COSTO Bs. DIGITAL,
 *      ESTADO DEL BIEN, RESPONSABLE DE USO, FIRMA).
 *    - Omite encabezados institucionales, filas VAN / subtotales y notas legales.
 *    - Permite bienes periféricos sin código de bien público (asignando 'S/N-PERIFERICO'
 *      o identificador interno sin descartar la fila).
 *    - Normaliza estados (OPERATIVO, INOPERATIVO, DESINCORPORADO).
 *    - Registra automáticamente en la tabla 'areas' las nuevas unidades detectadas.
 *    - Ofrece opciones de 'reemplazar' o 'actualizar' el inventario.
 * 3. Gestión Dual de Plantillas Maestras Institucionales (Formato Caracas):
 *    - Plantilla independiente para Bienes Operativos.
 *    - Plantilla independiente para Bienes Inoperativos.
 *    - Guarda cabeceras, metadatos, 12 columnas exactas y pie legal en BD.
 * 4. Exportación Oficial Caracas:
 *    - Genera 'Bienes_Operativos.xlsx' y 'Bienes_Inoperativos.xlsx' con la estructura
 *      institucional oficial (encabezado ministerial, bloques por UNIDAD DE TRABAJO,
 *      12 columnas estándar, subtotales VAN y pie de página con firmas y notas legales).
 * 5. Respuestas estrictamente en formato JSON ante cualquier error (try/catch integral).
 */

const path = require('path');
const fs = require('fs');
const xlsx = require('xlsx');
const ExcelJS = require('exceljs');
const { db } = require('../../database/db');

// Columnas estándar oficiales del Formato Caracas (12 columnas)
const COLUMNAS_CARACAS_ESTANDAR = [
  'ITEM',
  'BIEN PÚBLICO',
  'DESCRIPCIÓN',
  'CLASIFICACIÓN DEL BIEN',
  'MARCA',
  'MODELO',
  'SERIAL',
  'COLOR',
  'COSTO Bs. DIGITAL',
  'ESTADO DEL BIEN',
  'RESPONSABLE DE USO',
  'FIRMA'
];

// Metadatos institucionales oficiales del Formato Caracas (Ministerio del Poder Popular para el Ecosocialismo)
const METADATA_CARACAS_DEFECTO = {
  institucion: 'REPÚBLICA BOLIVARIANA DE VENEZUELA',
  ministerio: 'MINISTERIO DEL PODER POPULAR PARA EL ECOSOCIALISMO',
  direccion_general: 'DIRECCIÓN GENERAL DE LA OFICINA DE GESTIÓN ADMINISTRATIVA',
  direccion_bienes: 'DIRECCIÓN DE BIENES PÚBLICOS',
  coordinacion: 'COORDINACIÓN DE ACTUALIZACIÓN DE BIENES MUEBLES E INMUEBLES',
  dependencia: 'DIRECCIÓN DE BIENES PÚBLICOS',
  estado_territorio: 'DISTRITO CAPITAL',
  servicio_unidad_trabajo: 'ADMINISTRATIVO',
  municipio: 'LIBERTADOR',
  pie_legal: 'NOTA: Se hace constar que los bienes muebles descritos en la presente relación se encuentran bajo resguardo y custodia en las áreas indicadas según la normativa vigente de Bienes Públicos.',
  logo_izquierdo: '/img/logo_izquierdo.png',
  logo_derecho: '/img/logo_derecho.png',
  tamano_papel: 'CARTA', // Formato estándar oficial (Carta = 1 / A4 = 9)
  orden_areas: []
};

/**
 * Pre-verificar estado de la base de datos antes de subir archivo
 */
async function precheckImportacion(req, res) {
  try {
    const row = await db.get("SELECT COUNT(*) as total FROM bienes WHERE estado != 'DESINCORPORADO'");
    return res.json({ totalActivos: row ? row.total : 0 });
  } catch (error) {
    console.error('[EXCEL] Error en precheckImportacion:', error);
    return res.status(500).json({ error: 'Error al verificar inventario existente: ' + error.message });
  }
}

/**
 * Normalizador tolerante de nombres de columnas
 */
function mapearColumna(nombreOriginal) {
  if (!nombreOriginal) return null;
  const col = String(nombreOriginal).trim().toUpperCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  if (col === 'ITEM' || col === 'N' || col === 'N°' || col === 'NO' || col === 'NO.' || col === 'NUMERO' || col === 'LINEA') {
    return 'item_num';
  }
  if (col.includes('BIEN') && (col.includes('PUBLICO') || col.includes('NACIONAL') || col.includes('COD') || col.includes('NRO') || col.includes('NO'))) {
    return 'bien_publico';
  }
  if (col.includes('DESCRIP') || col.includes('DENOMINACION') || col.includes('NOMBRE DEL BIEN')) {
    return 'descripcion';
  }
  if (col.includes('SUDEBIP') || col.includes('CLASIF') || col.includes('CATEGORIA')) {
    return 'clasificacion_sudebip';
  }
  if (col.includes('MARCA')) return 'marca';
  if (col.includes('MODELO')) return 'modelo';
  if (col.includes('SERIAL') || col.includes('SERIE')) return 'serial';
  if (col.includes('COLOR')) return 'color';
  if (col.includes('COSTO') || col.includes('VALOR') || col.includes('PRECIO') || col.includes('BS.')) {
    return 'costo';
  }
  if (col.includes('ESTADO') || col.includes('CONDICION')) return 'estado';
  if (col.includes('AREA') || col.includes('UNIDAD') || col.includes('DEPENDENCIA') || col.includes('OFICINA') || col.includes('UBICACION')) {
    return 'unidad_trabajo';
  }
  if (col.includes('RESPONSABLE') || col.includes('CUSTODIO') || col.includes('USO') || col.includes('USUARIO')) {
    return 'responsable_uso';
  }
  if (col.includes('FIRMA')) return 'firma';
  if (col.includes('OBSERV') || col.includes('NOTA')) return 'observaciones';
  if (col.includes('QR') || col.includes('CODIGO QR')) return 'codigo_qr';
  if (col.includes('PERIFERICO')) return 'es_periferico';

  return null;
}

/**
 * Detectar si un texto corresponde a un periférico informático habitual
 */
function esProbablePeriferico(texto) {
  if (!texto) return false;
  const t = String(texto).toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return /(?:TECLADO|MOUSE|RATON|MONITOR|PANTALLA|CORNETA|PARLANTE|WEBCAM|CAMARA|CABLE|ADAPTADOR|REGULADOR|UPS|FUENTE|AURICULAR|HEADSET|PAD)/i.test(t);
}

/**
 * Extractor y limpiador inteligente de nombre de Unidad de Trabajo / Área.
 * Cuando se detecta una fila con 'UNIDAD DE TRABAJO: ...', extrae únicamente el nombre
 * de la unidad/área y descarta por completo la palabra FECHA y cualquier valor o número
 * de fecha a la derecha (como '46387' o '15/01/2024'), dejando el nombre limpio (ej: ARCHIVO).
 */
function limpiarNombreUnidadTrabajo(texto) {
  if (!texto) return '';
  let str = String(texto)
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "") // Normalizar tildes
    .toUpperCase();

  // Remover prefijos comunes de cabecera de área
  str = str.replace(/^(?:UNIDAD\s+DE\s+TRABAJO|DEPENDENCIA|UBICACION|AREA|DEPARTAMENTO)\s*[:\-]?\s*/i, '');

  // Descartar por completo la palabra FECHA y cualquier valor o texto que aparezca a la derecha
  str = str.split(/\bFECHA\b/i)[0];

  // Descartar posibles números de serie de fecha de Excel (ej: 46387) o formatos de fecha residuales
  str = str.replace(/\b\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}\b.*$/i, '');
  str = str.replace(/\b\d{4,6}\b.*$/, '');

  // Limpiar artículos iniciales o símbolos redundantes
  str = str.replace(/^(DE|DEL|LA|EL)\s+/i, '');
  str = str.replace(/[:\-;,\/\s_]+$/, '');

  // Eliminar espacios en blanco duplicados
  str = str.replace(/\s+/g, ' ').trim();

  return str;
}

/**
 * Extractor inteligente de filas para soportar hojas planas y estructuradas por bloques
 * (ej. hojas con cabeceras 'UNIDAD DE TRABAJO: <NOMBRE>' y filas 'VAN / TOTAL')
 */
function extraerFilasDeLibro(workbook) {
  if (!workbook || !workbook.SheetNames || workbook.SheetNames.length === 0) {
    return [];
  }

  // Priorizar hojas con nombres institucionales conocidos si existen
  let nombresHojas = workbook.SheetNames;
  const hojasPrioritarias = nombresHojas.filter(n =>
    /INV|INVENTARIO|ENERO|JULIO|BIENES|DATOS|ACTIVOS/i.test(n)
  );
  if (hojasPrioritarias.length > 0) {
    nombresHojas = [...hojasPrioritarias, ...nombresHojas.filter(n => !hojasPrioritarias.includes(n))];
  }

  const itemsGlobales = [];
  let contadorPerifericoSinCodigo = 1;

  for (const nombreHoja of nombresHojas) {
    const hoja = workbook.Sheets[nombreHoja];
    if (!hoja) continue;

    const matriz = xlsx.utils.sheet_to_json(hoja, { header: 1, defval: '' });
    if (!matriz || matriz.length === 0) continue;

    let currentArea = 'DEPOSITO';
    let colMap = null;
    let itemsHoja = [];

    for (let r = 0; r < matriz.length; r++) {
      const row = matriz[r];
      if (!row || row.length === 0) continue;

      // Cadena representativa de la fila en mayúsculas sin acentos
      const rowStr = row.map(c => String(c || '').trim()).join(' ')
        .toUpperCase()
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "");

      // Omitir filas vacías
      if (rowStr.replace(/[\s\-_]/g, '').length === 0) continue;

      // 1. Detectar cambio de bloque de Unidad de Trabajo / Área (descartando FECHA y valores de fecha)
      let posibleArea = '';

      // Primero revisar celda por celda en la fila para mayor precisión
      for (let c = 0; c < row.length; c++) {
        const cellRaw = String(row[c] || '').trim().toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        if (cellRaw.includes('UNIDAD DE TRABAJO') || cellRaw.includes('DEPENDENCIA') || cellRaw.includes('UBICACION')) {
          posibleArea = limpiarNombreUnidadTrabajo(cellRaw);
          break;
        }
      }

      // Si no se detectó en una celda individual, buscar en la fila completa concatenada
      if (!posibleArea) {
        const matchArea = rowStr.match(/(?:UNIDAD\s+DE\s+TRABAJO|DEPENDENCIA|UBICACION|AREA|DEPARTAMENTO)\s*[:\-]?\s*([A-Z0-9\s\-\.\/]{3,120})/i);
        if (matchArea && matchArea[1]) {
          posibleArea = limpiarNombreUnidadTrabajo(matchArea[1]);
        }
      }

      // Validar que el área extraída no confunda encabezados de columnas y tenga una longitud válida
      if (
        posibleArea &&
        posibleArea.length >= 3 &&
        !posibleArea.includes('BIEN PUBLICO') &&
        !posibleArea.includes('DESCRIP') &&
        !posibleArea.includes('SERIAL') &&
        !posibleArea.includes('COSTO')
      ) {
        currentArea = posibleArea.toUpperCase();
      }

      // 2. Detectar si la fila contiene cabeceras de columnas
      let matchesCount = 0;
      const tempColMap = {};
      for (let c = 0; c < row.length; c++) {
        const cellVal = String(row[c] || '').trim();
        const mapped = mapearColumna(cellVal);
        if (mapped) {
          tempColMap[c] = mapped;
          matchesCount++;
        }
      }

      // Si encontramos 3 o más columnas institucionales, activamos este mapa
      if (matchesCount >= 3) {
        colMap = tempColMap;
        continue;
      }

      // 3. Omitir filas de totales, cierres VAN o resúmenes de bloque
      if (
        rowStr.startsWith('VAN') ||
        rowStr.startsWith('VIENEN') ||
        rowStr.startsWith('TOTAL') ||
        rowStr.startsWith('SUBTOTAL') ||
        rowStr.includes('VAN ') ||
        rowStr.includes('SUBTOTAL') ||
        rowStr.includes('RESUMEN GENERAL')
      ) {
        continue;
      }

      // 4. Omitir filas institucionales de cabecera superior y notas legales/firmas
      if (
        rowStr.includes('REPUBLICA BOLIVARIANA') ||
        rowStr.includes('MINISTERIO DEL PODER') ||
        rowStr.includes('DIRECCION GENERAL') ||
        rowStr.includes('UNIDAD TERRITORIAL') ||
        rowStr.includes('RELACION DE BIENES') ||
        rowStr.includes('INVENTARIO DE BIENES') ||
        rowStr.startsWith('NOTA:') ||
        rowStr.includes('SE HACE CONSTAR') ||
        rowStr.includes('ELABORADO POR') ||
        rowStr.includes('REVISADO POR') ||
        rowStr.includes('APROBADO POR') ||
        rowStr.includes('FIRMA Y SELLO')
      ) {
        continue;
      }

      // 5. Procesar fila de datos cuando el mapa de columnas está activo
      if (colMap) {
        const itemData = {};
        let hasSubstantialData = false;

        for (const [colIdxStr, fieldName] of Object.entries(colMap)) {
          const colIdx = parseInt(colIdxStr, 10);
          const rawVal = row[colIdx] !== undefined ? String(row[colIdx]).trim() : '';
          if (rawVal !== '') {
            itemData[fieldName] = rawVal;
            if (
              fieldName === 'bien_publico' ||
              fieldName === 'descripcion' ||
              fieldName === 'serial' ||
              fieldName === 'marca'
            ) {
              hasSubstantialData = true;
            }
          }
        }

        // Si la fila no contiene datos sustanciales, omitirla
        if (!hasSubstantialData) continue;

        // Asignar o preservar unidad de trabajo (siempre limpia sin 'FECHA' ni fechas residuales)
        if (!itemData.unidad_trabajo || itemData.unidad_trabajo.trim() === '') {
          itemData.unidad_trabajo = currentArea;
        } else {
          itemData.unidad_trabajo = limpiarNombreUnidadTrabajo(itemData.unidad_trabajo) || currentArea;
        }

        // Manejo especial de periféricos o bienes sin código de bien público
        const tieneBp = itemData.bien_publico &&
          itemData.bien_publico.toUpperCase() !== 'S/N' &&
          itemData.bien_publico.toUpperCase() !== 'NO POSEE' &&
          itemData.bien_publico.toUpperCase() !== 'N/A';

        const esPerifPorNombre = esProbablePeriferico(itemData.descripcion);

        if (!tieneBp) {
          if (esPerifPorNombre) {
            itemData.bien_publico = `S/N-PERIFERICO-${contadorPerifericoSinCodigo++}`;
            itemData.es_periferico = '1';
          } else {
            itemData.bien_publico = `S/N-ASIGNAR-${contadorPerifericoSinCodigo++}`;
          }
        } else if (esPerifPorNombre && !itemData.es_periferico) {
          itemData.es_periferico = '1';
        }

        itemsHoja.push(itemData);
      }
    }

    // Fallback: si la hoja era tabular plana tradicional sin bloques detectados
    if (itemsHoja.length === 0) {
      const fallbackRows = xlsx.utils.sheet_to_json(hoja, { defval: '' });
      for (const f of fallbackRows) {
        const itemData = {};
        for (const [k, v] of Object.entries(f)) {
          const mapped = mapearColumna(k);
          if (mapped) itemData[mapped] = String(v).trim();
        }
        if (itemData.bien_publico || itemData.descripcion || itemData.serial) {
          if (!itemData.unidad_trabajo) itemData.unidad_trabajo = currentArea;
          if (!itemData.bien_publico) {
            itemData.bien_publico = `S/N-PERIFERICO-${contadorPerifericoSinCodigo++}`;
            itemData.es_periferico = '1';
          }
          itemsHoja.push(itemData);
        }
      }
    }

    itemsGlobales.push(...itemsHoja);

    // Si ya extrajimos filas de una hoja de inventario principal, no duplicar a menos que haya bloques reales
    if (itemsGlobales.length > 0 && hojasPrioritarias.includes(nombreHoja)) {
      break;
    }
  }

  return itemsGlobales;
}

/**
 * Normalizar estado del bien patrimonial
 */
function normalizarEstadoBien(estadoCrudo) {
  if (!estadoCrudo) return { estado: 'OPERATIVO', advertencia: null };
  const upper = String(estadoCrudo).trim().toUpperCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  if (upper.includes('INOPER') || upper.includes('DANO') || upper.includes('DEFECT') || upper.includes('AVERI') || upper.includes('MALO')) {
    return {
      estado: 'INOPERATIVO',
      advertencia: estadoCrudo !== 'INOPERATIVO' ? `Estado '${estadoCrudo}' normalizado como 'INOPERATIVO'` : null
    };
  }
  if (upper.includes('DESINC') || upper.includes('BAJA')) {
    return {
      estado: 'DESINCORPORADO',
      advertencia: estadoCrudo !== 'DESINCORPORADO' ? `Estado '${estadoCrudo}' normalizado como 'DESINCORPORADO'` : null
    };
  }
  if (upper.includes('OPER') || upper.includes('BUEN') || upper.includes('REGULAR') || upper.includes('ACTIVO')) {
    return {
      estado: 'OPERATIVO',
      advertencia: estadoCrudo !== 'OPERATIVO' ? `Estado '${estadoCrudo}' normalizado como 'OPERATIVO'` : null
    };
  }

  return {
    estado: 'OPERATIVO',
    advertencia: `Estado ambiguo '${estadoCrudo}'. Clasificado provisionalmente como 'OPERATIVO'`
  };
}

/**
 * IMPORTACIÓN TOLERANTE DE EXCEL (.xlsx / .xls)
 * Lee archivos antiguos y modernos, detecta bloques por UNIDAD DE TRABAJO,
 * registra nuevas áreas dinámicamente y ofrece modos 'reemplazar' o 'actualizar'.
 */
async function importarExcel(req, res) {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: 'No se ha adjuntado ningún archivo Excel (.xlsx o .xls válido).' });
    }

    const { modo } = req.body;
    if (modo !== 'reemplazar' && modo !== 'actualizar') {
      return res.status(400).json({ error: "El modo de importación debe ser 'reemplazar' o 'actualizar'." });
    }

    // SheetJS procesa indistintamente buffers de .xls (BIFF8) y .xlsx (OpenXML)
    let workbook;
    try {
      workbook = xlsx.read(req.file.buffer, { type: 'buffer' });
    } catch (readError) {
      console.error('[EXCEL] Error al leer buffer del archivo:', readError);
      return res.status(400).json({
        error: 'El archivo suministrado no es un libro Excel (.xlsx / .xls) válido o está dañado.'
      });
    }

    const filasCargadas = extraerFilasDeLibro(workbook);

    if (filasCargadas.length === 0) {
      return res.status(400).json({
        error: 'No se encontraron registros de bienes válidos en el archivo Excel. Verifique la estructura de columnas.'
      });
    }

    // Catálogo de clasificación oficial para validaciones
    const catalogoRows = await db.query('SELECT codigo FROM catalogo_sudebip');
    const codigosValidos = new Set(catalogoRows.map(r => r.codigo));

    // Si el modo es reemplazar, limpiar inventario activo respetando desincorporaciones
    if (modo === 'reemplazar') {
      await db.run("DELETE FROM bienes WHERE estado != 'DESINCORPORADO'");
    }

    let insertados = 0;
    let actualizados = 0;
    let totalInconsistenciasDetectadas = 0;
    const areasRegistradas = new Set();

    for (const datosItem of filasCargadas) {
      const bien_publico = datosItem.bien_publico || 'S/N-IMPORT';
      const descripcion = datosItem.descripcion || 'Bien sin descripción importado';
      const clasificacion_sudebip = datosItem.clasificacion_sudebip || '20000-0000';
      const marca = datosItem.marca || 'GENERICO';
      const modelo = datosItem.modelo || 'GENERICO';
      const serial = datosItem.serial || 'NO POSEE';
      const color = datosItem.color || '';
      const costo = parseFloat(String(datosItem.costo || '0').replace(/[^0-9\.]/g, '')) || 0.0;
      // Garantizar que la unidad de trabajo esté 100% limpia sin residuos de 'FECHA' ni correlativos
      const unidad_trabajo = datosItem.unidad_trabajo
        ? (limpiarNombreUnidadTrabajo(datosItem.unidad_trabajo) || 'DEPOSITO')
        : 'DEPOSITO';
      const responsable_uso = datosItem.responsable_uso ? datosItem.responsable_uso.trim() : '';
      const observaciones = datosItem.observaciones || '';
      const codigo_qr = datosItem.codigo_qr || null;
      const es_periferico = datosItem.es_periferico && ['1', 'SI', 'TRUE', 'SÍ'].includes(String(datosItem.es_periferico).toUpperCase()) ? 1 : 0;

      // 1. Registro automático del área en la tabla 'areas' si no existe
      if (unidad_trabajo && !areasRegistradas.has(unidad_trabajo)) {
        areasRegistradas.add(unidad_trabajo);
        const existeArea = await db.get('SELECT id FROM areas WHERE UPPER(nombre) = ?', [unidad_trabajo]);
        if (!existeArea) {
          await db.run('INSERT INTO areas (nombre, descripcion) VALUES (?, ?)', [
            unidad_trabajo,
            'Área registrada automáticamente desde importación institucional'
          ]);
        }
      }

      // 2. Normalización de estado y validaciones no bloqueantes
      const inconsistencias = [];
      const { estado: estadoNormalizado, advertencia } = normalizarEstadoBien(datosItem.estado);
      if (advertencia) inconsistencias.push(advertencia);

      if (!codigosValidos.has(clasificacion_sudebip)) {
        inconsistencias.push(`Código de clasificación '${clasificacion_sudebip}' provisional o no catalogado`);
      }

      if (!serial || serial === '' || serial.toUpperCase() === 'S/N') {
        inconsistencias.push("Serial no especificado o 'S/N' (use 'NO POSEE' si aplica)");
      }

      if (inconsistencias.length > 0) {
        totalInconsistenciasDetectadas += inconsistencias.length;
      }
      const jsonInconsistencias = inconsistencias.length > 0 ? JSON.stringify(inconsistencias) : null;

      // 3. Modo actualizar: buscar si el bien ya existe
      if (modo === 'actualizar') {
        const existente = await db.get(
          "SELECT id FROM bienes WHERE bien_publico = ? AND (serial = ? OR ? = 'NO POSEE') AND estado != 'DESINCORPORADO'",
          [bien_publico, serial, serial]
        );

        if (existente) {
          await db.run(
            `UPDATE bienes SET
              descripcion = ?, clasificacion_sudebip = ?, marca = ?, modelo = ?,
              color = ?, costo = ?, estado = ?, unidad_trabajo = ?, responsable_uso = ?,
              observaciones = ?, es_periferico = ?, inconsistencias = ?, actualizado_en = CURRENT_TIMESTAMP
             WHERE id = ?`,
            [
              descripcion, clasificacion_sudebip, marca, modelo,
              color, costo, estadoNormalizado, unidad_trabajo, responsable_uso,
              observaciones, es_periferico, jsonInconsistencias, existente.id
            ]
          );
          actualizados++;
          continue;
        }
      }

      // 4. Inserción de nuevo bien
      await db.run(
        `INSERT INTO bienes (
          bien_publico, descripcion, clasificacion_sudebip, marca, modelo, serial,
          color, costo, estado, unidad_trabajo, responsable_uso, observaciones,
          codigo_qr, es_periferico, inconsistencias, creado_por
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          bien_publico, descripcion, clasificacion_sudebip, marca, modelo, serial,
          color, costo, estadoNormalizado, unidad_trabajo, responsable_uso, observaciones,
          codigo_qr, es_periferico, jsonInconsistencias, req.user ? req.user.nombre : 'Sistema'
        ]
      );
      insertados++;
    }

    // Registro en auditoría del sistema
    await db.run(
      `INSERT INTO auditoria_sistema (tipo_evento, descripcion, usuario_id, usuario_nombre, usuario_rol, ip)
       VALUES ('IMPORTACION_MASIVA', ?, ?, ?, ?, ?)`,
      [
        `Importación de Excel (${filasCargadas.length} filas procesadas). Modo: ${modo}. Insertados: ${insertados}, Actualizados: ${actualizados}, Áreas: ${areasRegistradas.size}, Inconsistencias: ${totalInconsistenciasDetectadas}`,
        req.user ? req.user.id : null,
        req.user ? req.user.nombre : 'Sistema',
        req.user ? req.user.rol : 'administrador',
        req.ip || '127.0.0.1'
      ]
    );

    return res.json({
      mensaje: 'Importación procesada con éxito.',
      resumen: {
        totalProcesadas: filasCargadas.length,
        insertados,
        actualizados,
        areasDetectadas: areasRegistradas.size,
        inconsistenciasDetectadas: totalInconsistenciasDetectadas
      }
    });

  } catch (error) {
    console.error('[EXCEL] Error crítico durante la importación:', error);
    return res.status(500).json({
      error: 'Error durante el procesamiento de la importación: ' + error.message
    });
  }
}

/**
 * Función interna para procesar y registrar una plantilla institucional maestra
 */
async function procesarGuardadoPlantilla(buffer, tipo, nombrePersonalizado, req) {
  const workbook = xlsx.read(buffer, { type: 'buffer' });
  const primeraHoja = workbook.Sheets[workbook.SheetNames[0]];
  const matriz = xlsx.utils.sheet_to_json(primeraHoja, { header: 1, defval: '' });

  if (!matriz || matriz.length === 0) {
    throw new Error('La plantilla adjunta no contiene celdas legibles.');
  }

  // Extraer encabezados institucionales superiores de forma tolerante (ignorando guías amarillas/personales)
  let filaEncabezadosIndex = -1;
  let columnasDetectadas = [];

  let institucion = METADATA_CARACAS_DEFECTO.institucion;
  let ministerio = METADATA_CARACAS_DEFECTO.ministerio;
  let direccion_general = METADATA_CARACAS_DEFECTO.direccion_general;
  let direccion_bienes = METADATA_CARACAS_DEFECTO.direccion_bienes;
  let coordinacion = METADATA_CARACAS_DEFECTO.coordinacion;
  let dependencia = METADATA_CARACAS_DEFECTO.dependencia;
  let estado_territorio = METADATA_CARACAS_DEFECTO.estado_territorio;
  let servicio_unidad_trabajo = METADATA_CARACAS_DEFECTO.servicio_unidad_trabajo;
  let municipio = METADATA_CARACAS_DEFECTO.municipio;
  let pie_legal = METADATA_CARACAS_DEFECTO.pie_legal;

  // Función para ignorar notas informativas o guías amarillas de llenado
  const esGuiaPersonal = (txt) => {
    const s = String(txt || '').toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return s.includes('ORGANIZACION POR PUESTO') ||
           s.includes('ESCRITORIO: SI ES COMPARTIDO') ||
           s.includes('EJEMPLO DE LA DESCRIPCION') ||
           s.includes('GAVETAS O PUERTAS') ||
           s.includes('EXPRESADO EN');
  };

  for (let r = 0; r < Math.min(matriz.length, 15); r++) {
    const row = matriz[r];
    if (!row || row.length === 0) continue;

    // Detectar fila de columnas oficiales
    let matchesCount = 0;
    const cols = [];
    for (let c = 0; c < row.length; c++) {
      const val = String(row[c] || '').trim();
      if (val) {
        cols.push(val);
        if (mapearColumna(val)) matchesCount++;
      }
    }

    if (matchesCount >= 3) {
      filaEncabezadosIndex = r;
      columnasDetectadas = cols;
      break;
    }

    // Extraer campos institucionales de celdas superiores limpias
    for (let c = 0; c < row.length; c++) {
      const celda = String(row[c] || '').trim();
      if (!celda || esGuiaPersonal(celda)) continue;
      const u = celda.toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

      if (u.includes('REPUBLICA BOLIVARIANA')) institucion = celda;
      if (u.includes('MINISTERIO DEL PODER POPULAR')) ministerio = celda;
      if (u.includes('DIRECCION GENERAL') || u.includes('GESTION ADMINISTRATIVA')) direccion_general = celda;
      if (u.includes('DIRECCION DE BIENES PUBLICOS') || u.includes('BIENES PUBLICOS')) direccion_bienes = celda;
      if (u.includes('COORDINACION DE ACTUALIZACION') || u.includes('BIENES MUEBLES')) coordinacion = celda;

      if (u.includes('UNIDAD DE TRABAJO O DEPENDENCIA') || u.includes('DEPENDENCIA')) {
        const p = celda.split(/[:\-]/);
        if (p.length > 1 && p[1].trim()) dependencia = p.slice(1).join('-').trim();
      }
      if (u.includes('ESTADO O TERRITORIO')) {
        const p = celda.split(/[:\-]/);
        if (p.length > 1 && p[1].trim()) estado_territorio = p.slice(1).join('-').trim();
      }
      if (u.includes('SERVICIO UNID')) {
        const p = celda.split(/[:\-]/);
        if (p.length > 1 && p[1].trim()) servicio_unidad_trabajo = p.slice(1).join('-').trim();
      }
      if (u.includes('MUNICIPIO')) {
        const p = celda.split(/[:\-]/);
        if (p.length > 1 && p[1].trim()) municipio = p.slice(1).join('-').trim();
      }
      if (u.includes('NOTA:') || u.includes('SE HACE CONSTAR')) {
        pie_legal = celda;
      }
    }
  }

  // Si no se detectaron columnas en las primeras 15 filas, usar el estándar oficial de 12 columnas
  if (columnasDetectadas.length < 3) {
    columnasDetectadas = [...COLUMNAS_CARACAS_ESTANDAR];
  }

  // Preservar logos existentes y orden de áreas de la plantilla activa previa
  const plantillaPrevia = await db.get(
    'SELECT metadata_json FROM plantillas_institucionales WHERE tipo = ? AND activo = 1 ORDER BY id DESC LIMIT 1',
    [tipo]
  );
  let metadataPrevia = {};
  if (plantillaPrevia && plantillaPrevia.metadata_json) {
    try { metadataPrevia = JSON.parse(plantillaPrevia.metadata_json); } catch (e) {}
  }

  const nombrePlantilla = nombrePersonalizado ||
    (tipo === 'OPERATIVO'
      ? 'Plantilla Oficial Caracas - Bienes Operativos'
      : 'Plantilla Oficial Caracas - Bienes Inoperativos');

  const metadata = {
    institucion,
    ministerio,
    direccion_general,
    direccion_bienes,
    coordinacion,
    dependencia,
    estado_territorio,
    servicio_unidad_trabajo,
    municipio,
    pie_legal,
    logo_izquierdo: metadataPrevia.logo_izquierdo || METADATA_CARACAS_DEFECTO.logo_izquierdo,
    logo_derecho: metadataPrevia.logo_derecho || METADATA_CARACAS_DEFECTO.logo_derecho,
    orden_areas: metadataPrevia.orden_areas || [],
    totalColumnas: columnasDetectadas.length,
    fechaCarga: new Date().toISOString()
  };

  // Desactivar plantilla anterior del mismo tipo
  await db.run('UPDATE plantillas_institucionales SET activo = 0 WHERE tipo = ?', [tipo]);

  // Insertar nueva plantilla (almacenando únicamente el esqueleto/estructura, sin arrastrar datos viejos)
  await db.run(
    `INSERT INTO plantillas_institucionales (
      nombre, formato, tipo, encabezados_json, metadata_json, activo, creado_por
    ) VALUES (?, 'Caracas', ?, ?, ?, 1, ?)`,
    [
      nombrePlantilla,
      tipo,
      JSON.stringify(columnasDetectadas),
      JSON.stringify(metadata),
      req.user ? req.user.nombre : 'Administrador'
    ]
  );

  // Registrar auditoría con captura segura de errores para evitar que restricciones CHECK bloqueen la subida
  try {
    await db.run(
      `INSERT INTO auditoria_sistema (tipo_evento, descripcion, usuario_id, usuario_nombre, usuario_rol, ip)
       VALUES ('PLANTILLA_INSTITUCIONAL', ?, ?, ?, ?, ?)`,
      [
        `Actualización de Plantilla Maestra [${tipo}] '${nombrePlantilla}' con ${columnasDetectadas.length} columnas`,
        req.user ? req.user.id : null,
        req.user ? req.user.nombre : 'Administrador',
        req.user ? req.user.rol : 'administrador',
        req.ip || '127.0.0.1'
      ]
    );
  } catch (auditErr) {
    console.warn('[AUDITORIA] Advertencia no bloqueante al registrar auditoría de plantilla:', auditErr.message);
  }

  return {
    nombre: nombrePlantilla,
    tipo,
    columnas: columnasDetectadas,
    metadata
  };
}

/**
 * Cargar plantilla institucional de Bienes Operativos (.xls / .xlsx)
 */
async function cargarPlantillaOperativos(req, res) {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: 'No se ha adjuntado ningún archivo de plantilla (.xlsx / .xls).' });
    }

    const resultado = await procesarGuardadoPlantilla(
      req.file.buffer,
      'OPERATIVO',
      req.body.nombre,
      req
    );

    return res.json({
      mensaje: 'Plantilla de Bienes Operativos actualizada con éxito.',
      ...resultado
    });
  } catch (error) {
    console.error('[PLANTILLA] Error al cargar plantilla de operativos:', error);
    return res.status(500).json({ error: 'Error al procesar plantilla de operativos: ' + error.message });
  }
}

/**
 * Cargar plantilla institucional de Bienes Inoperativos (.xls / .xlsx)
 */
async function cargarPlantillaInoperativos(req, res) {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: 'No se ha adjuntado ningún archivo de plantilla (.xlsx / .xls).' });
    }

    const resultado = await procesarGuardadoPlantilla(
      req.file.buffer,
      'INOPERATIVO',
      req.body.nombre,
      req
    );

    return res.json({
      mensaje: 'Plantilla de Bienes Inoperativos actualizada con éxito.',
      ...resultado
    });
  } catch (error) {
    console.error('[PLANTILLA] Error al cargar plantilla de inoperativos:', error);
    return res.status(500).json({ error: 'Error al procesar plantilla de inoperativos: ' + error.message });
  }
}

/**
 * Endpoint unificado para cargar plantilla institucional (compatibilidad hacia atrás)
 */
async function cargarPlantillaInstitucional(req, res) {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: 'No se ha adjuntado ningún archivo de plantilla (.xlsx / .xls).' });
    }

    const tipo = (req.body.tipo || 'OPERATIVO').toUpperCase();
    const tipoValido = tipo === 'INOPERATIVO' ? 'INOPERATIVO' : 'OPERATIVO';

    const resultado = await procesarGuardadoPlantilla(
      req.file.buffer,
      tipoValido,
      req.body.nombre,
      req
    );

    return res.json({
      mensaje: `Plantilla Institucional [${tipoValido}] guardada con éxito.`,
      ...resultado
    });
  } catch (error) {
    console.error('[PLANTILLA] Error al guardar plantilla institucional:', error);
    return res.status(500).json({ error: 'Error al procesar plantilla: ' + error.message });
  }
}

/**
 * Obtener estado de las dos plantillas activas (Operativos e Inoperativos)
 */
async function obtenerPlantillas(req, res) {
  try {
    const filas = await db.query(
      'SELECT id, nombre, formato, tipo, encabezados_json, metadata_json, actualizado_en FROM plantillas_institucionales WHERE activo = 1'
    );

    const plantillas = {
      operativos: null,
      inoperativos: null
    };

    filas.forEach(p => {
      const objetoPlantilla = {
        id: p.id,
        nombre: p.nombre,
        formato: p.formato,
        tipo: p.tipo,
        encabezados: JSON.parse(p.encabezados_json || '[]'),
        metadata: p.metadata_json ? JSON.parse(p.metadata_json) : METADATA_CARACAS_DEFECTO,
        actualizado_en: p.actualizado_en
      };

      if (p.tipo === 'INOPERATIVO') {
        plantillas.inoperativos = objetoPlantilla;
      } else {
        plantillas.operativos = objetoPlantilla;
      }
    });

    // Fallbacks si alguna no está registrada
    if (!plantillas.operativos) {
      plantillas.operativos = {
        nombre: 'Plantilla Oficial Caracas - Bienes Operativos',
        tipo: 'OPERATIVO',
        encabezados: [...COLUMNAS_CARACAS_ESTANDAR],
        metadata: METADATA_CARACAS_DEFECTO
      };
    }
    if (!plantillas.inoperativos) {
      plantillas.inoperativos = {
        nombre: 'Plantilla Oficial Caracas - Bienes Inoperativos',
        tipo: 'INOPERATIVO',
        encabezados: [...COLUMNAS_CARACAS_ESTANDAR],
        metadata: METADATA_CARACAS_DEFECTO
      };
    }

    return res.json(plantillas);
  } catch (error) {
    console.error('[PLANTILLA] Error en obtenerPlantillas:', error);
    return res.status(500).json({ error: 'Error al consultar plantillas: ' + error.message });
  }
}

/**
 * Obtener la plantilla maestra activa (compatibilidad hacia atrás)
 */
async function obtenerPlantillaActiva(req, res) {
  try {
    const tipo = (req.query.tipo || 'OPERATIVO').toUpperCase();
    const plantilla = await db.get(
      'SELECT * FROM plantillas_institucionales WHERE activo = 1 AND tipo = ? ORDER BY id DESC LIMIT 1',
      [tipo]
    ) || await db.get(
      'SELECT * FROM plantillas_institucionales WHERE activo = 1 ORDER BY id DESC LIMIT 1'
    );

    if (!plantilla) {
      return res.json({
        nombre: 'Plantilla Oficial Institucional Caracas',
        tipo: 'OPERATIVO',
        encabezados: [...COLUMNAS_CARACAS_ESTANDAR],
        metadata: METADATA_CARACAS_DEFECTO
      });
    }

    return res.json({
      id: plantilla.id,
      nombre: plantilla.nombre,
      formato: plantilla.formato,
      tipo: plantilla.tipo,
      encabezados: JSON.parse(plantilla.encabezados_json),
      metadata: plantilla.metadata_json ? JSON.parse(plantilla.metadata_json) : METADATA_CARACAS_DEFECTO,
      actualizado_en: plantilla.actualizado_en
    });
  } catch (error) {
    console.error('[PLANTILLA] Error en obtenerPlantillaActiva:', error);
    return res.status(500).json({ error: 'Error al consultar plantilla activa: ' + error.message });
  }
}

/**
 * ==============================================================================
 * CONSTRUCTOR DE LIBRO EXCEL — FORMATO CARACAS FIEL AL ORIGINAL
 * (excelController.js › construirLibroFormatoCaracas)
 *
 * Genera un .xlsx que replica fielmente el formato del XLS de referencia:
 *   - Hoja "LEYENDA DE INVENTARIO" + hoja principal "INV. JULIO-DICIEMBRE"
 *   - Vista Page Break Preview activada
 *   - Anchos exactos de columnas A..M del archivo original
 *   - Fuente Arial 12 pt en datos, cabecera 47.25 pt / datos 42 pt de alto
 *   - Encabezado repetido en cada bloque/página con logos institucionales
 *   - Cuadrito lateral H:I / J:K para Servicio, Municipio y Fecha
 *   - VIENEN..... y VAN en columnas H/I con relleno azul #99CCFF y #,##0.000000
 *   - Pie legal, Ministro, Nota y número de página tras cada VAN
 *   - Salto de página explícito entre unidades de trabajo
 *   - Costos conservados con sus decimales reales
 *   - Periféricos agrupados bajo el mismo ITEM sin filas sintéticas
 *   - Sin resaltados amarillos de guía
 * ==============================================================================
 */
async function construirLibroFormatoCaracas(filas, tipoBien, opcionesExtra = {}) {
  // ─────────────────────────────────────────────────────────────────────────────
  // CONFIGURACIÓN DESDE BD: encabezados y metadatos del maestro de plantilla
  // ─────────────────────────────────────────────────────────────────────────────
  let encabezados = [...COLUMNAS_CARACAS_ESTANDAR]; // 12 columnas estándar por defecto
  let metadata = { ...METADATA_CARACAS_DEFECTO };   // metadatos institucionales por defecto

  try {
    // Buscar la plantilla activa más reciente del tipo solicitado (si es TODOS, usa la plantilla principal OPERATIVO)
    const tipoPlantilla = tipoBien === 'INOPERATIVO' ? 'INOPERATIVO' : 'OPERATIVO';
    const plantilla = await db.get(
      'SELECT encabezados_json, metadata_json FROM plantillas_institucionales WHERE activo = 1 AND tipo = ? ORDER BY id DESC LIMIT 1',
      [tipoPlantilla]
    );
    if (plantilla) {
      if (plantilla.encabezados_json) encabezados = JSON.parse(plantilla.encabezados_json);
      if (plantilla.metadata_json) {
        // Combinar valores de BD con los valores por defecto (BD tiene prioridad)
        metadata = { ...METADATA_CARACAS_DEFECTO, ...JSON.parse(plantilla.metadata_json) };
      }
    }

    // REGLA INSTITUCIONAL ESTRICTA: El código QR es para gestión interna de la app y jamás debe figurar en la exportación oficial
    encabezados = encabezados.filter(c => !/QR|CODIGO\s*QR/i.test(String(c)));
  } catch (e) {
    console.warn('[EXCEL] Uso de metadatos estándar Caracas (no se encontró plantilla activa):', e.message);
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // AGRUPACIÓN POR UNIDAD DE TRABAJO y determinación del orden de exportación
  // ─────────────────────────────────────────────────────────────────────────────
  const gruposMap = new Map(); // Mapa: nombre_área → [bienes]
  filas.forEach(b => {
    const area = (b.unidad_trabajo || 'DEPOSITO').trim().toUpperCase();
    if (!gruposMap.has(area)) gruposMap.set(area, []);
    gruposMap.get(area).push(b);
  });

  // Filtrar áreas excluidas (no incorporadas) y respetar el orden_areas del maestro de plantilla
  let nombresOrdenados = Array.from(gruposMap.keys());
  if (Array.isArray(metadata.areas_excluidas) && metadata.areas_excluidas.length > 0) {
    const excluidasSet = new Set(metadata.areas_excluidas.map(a => String(a).trim().toUpperCase()));
    nombresOrdenados = nombresOrdenados.filter(area => !excluidasSet.has(area));
  }
  if (metadata.orden_areas && Array.isArray(metadata.orden_areas) && metadata.orden_areas.length > 0) {
    const ordenNorm = metadata.orden_areas.map(a => String(a).trim().toUpperCase());
    nombresOrdenados.sort((a, b) => {
      const iA = ordenNorm.indexOf(a), iB = ordenNorm.indexOf(b);
      if (iA !== -1 && iB !== -1) return iA - iB;
      if (iA !== -1) return -1;
      if (iB !== -1) return 1;
      return 0;
    });
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // CONSTANTES DEL FORMATO CARACAS (extraídas del XLS original)
  // ─────────────────────────────────────────────────────────────────────────────
  // Número de columnas de la tabla (siempre 12)
  const NUM_COLS = 12;
  // Límite calibrado de filas de datos por página para que el pie legal SIEMPRE quepa dentro de la misma página:
  // - Primera página del área: 15 filas de datos (10 encabezado + 15 datos + 1 VAN + 4 pie legal = 30 filas totales).
  // - Páginas de continuación: 14 filas de datos (10 encabezado + 1 VIENEN + 14 datos + 1 VAN + 4 pie legal = 30 filas totales).
  // Esto garantiza que el bloque completo jamás exceda la altura de página ni active saltos automáticos antes del pie legal.
  const FILAS_POR_PAGINA_PAG1 = 15;
  const FILAS_POR_PAGINA_CONT = 14;

  // Nombre de la hoja principal de inventario (igual que el XLS original)
  const NOMBRE_HOJA_INV = 'INV. JULIO-DICIEMBRE';

  // ─────────────────────────────────────────────────────────────────────────────
  // ESTILOS BASE reutilizables (tipografía uniforme Arial 12 pt en toda la hoja)
  // ─────────────────────────────────────────────────────────────────────────────
  const fuenteArial = { name: 'Arial', size: 12 };
  const fuenteArialBold = { name: 'Arial', size: 12, bold: true };
  const fuenteArialPequena = { name: 'Arial', size: 12, bold: true };
  const fuenteArialMini = { name: 'Arial', size: 12, bold: true };

  // Relleno azul #99CCFF para filas VAN y VIENEN (color exacto del XLS original)
  const fillVAN = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF99CCFF' } };

  // Bordes finos negros (para celdas de datos y cuadrito lateral)
  const borde = {
    top: { style: 'thin', color: { argb: 'FF000000' } },
    left: { style: 'thin', color: { argb: 'FF000000' } },
    bottom: { style: 'thin', color: { argb: 'FF000000' } },
    right: { style: 'thin', color: { argb: 'FF000000' } }
  };

  // Fecha formateada para el encabezado
  const fechaHoy = metadata.fecha_emision ||
    new Date().toLocaleDateString('es-VE', { day: '2-digit', month: '2-digit', year: 'numeric' });

  // Columna de costo (índice 1-based dentro de los 12): posición 9 = columna I
  const COL_COSTO_IDX = 9; // columna I (COSTO Bs. DIGITAL) — 1-based
  const COL_H = 8;          // columna H (COLOR en datos, etiqueta VAN/VIENEN)
  const COL_I = 9;          // columna I (COSTO Bs. DIGITAL / valor acumulado)

  // ─────────────────────────────────────────────────────────────────────────────
  // CONFIGURACIÓN DE PÁGINA, MÁRGENES Y TAMAÑO DE PAPEL (RONDA #2)
  // ─────────────────────────────────────────────────────────────────────────────
  // Tamaño de papel: Carta (1) = 21.59 cm x 27.94 cm | A4 (9) = 21.00 cm x 29.70 cm
  let tamanoPapelCod = 1; // Por defecto Carta (estándar institucional oficial)
  const confPapel = String((opcionesExtra && opcionesExtra.tamano_papel) || metadata.tamano_papel || '').toUpperCase();
  if (confPapel.includes('A4') || confPapel === '9') {
    tamanoPapelCod = 9;
  } else if (confPapel.includes('CARTA') || confPapel.includes('LETTER') || confPapel === '1') {
    tamanoPapelCod = 1;
  }

  // Márgenes oficiales exactos de la plantilla de referencia:
  // Superior: 0.7 cm, Inferior: 0.6 cm, Izquierdo: 0.7 cm, Derecho: 0.9 cm, Encabezado: 1.3 cm, Pie: 1.3 cm
  // (Convertidos a pulgadas para OpenXML / ExcelJS: cm / 2.54)
  const margenesOficiales = {
    left:   0.2755905511811024,  // 0.7 cm
    right:  0.35433070866141736, // 0.9 cm
    top:    0.2755905511811024,  // 0.7 cm
    bottom: 0.2362204724409449,  // 0.6 cm
    header: 0.5118110236220472,  // 1.3 cm
    footer: 0.5118110236220472   // 1.3 cm
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // CREAR LIBRO Y HOJAS
  // ─────────────────────────────────────────────────────────────────────────────
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Sistema Integral de Bienes Nacionales';
  workbook.created = new Date();
  workbook.modified = new Date();

  // Cargar logotipos institucionales oficiales (nunca el ícono naranja de la app)
  let logoIzqId = null;
  let logoDerId = null;
  try {
    const pIzq = path.join(__dirname, '../../public', (metadata.logo_izquierdo || '/img/logo_izquierdo.png').replace(/^\//, ''));
    if (fs.existsSync(pIzq)) {
      logoIzqId = workbook.addImage({ filename: pIzq, extension: 'png' });
    }
  } catch (e) { console.warn('[EXCEL] Logo izq:', e.message); }

  try {
    const pDer = path.join(__dirname, '../../public', (metadata.logo_derecho || '/img/logo_derecho.png').replace(/^\//, ''));
    if (fs.existsSync(pDer)) {
      logoDerId = workbook.addImage({ filename: pDer, extension: 'png' });
    }
  } catch (e) { console.warn('[EXCEL] Logo der:', e.message); }

  // ── Hoja 1: LEYENDA DE INVENTARIO (replica fielmente el diseño de la plantilla original) ──
  const wsLeyenda = workbook.addWorksheet('LEYENDA DE INVENTARIO', {
    views: [{ view: 'pageBreakPreview', showGridLines: true }],
    pageSetup: {
      paperSize: tamanoPapelCod,
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
      showGridLines: true,
      horizontalCentered: true,  // Centrar en página: horizontalmente activado
      verticalCentered: false,   // Centrar en página: verticalmente desactivado
      margins: margenesOficiales
    }
  });

  // Anchos de columnas A..E según el formato original de leyenda
  wsLeyenda.columns = [
    { key: 'A', width: 20.71 },
    { key: 'B', width: 11.00 },
    { key: 'C', width: 11.00 },
    { key: 'D', width: 11.57 },
    { key: 'E', width: 40.43 }
  ];

  // Filas de contenido de la tabla A1:E11
  const leyendaRowsData = [
    { vals: ['Organizacion por Puesto de Trabajo', '', '', '', ''], height: 32 },
    { vals: ['ESCRITORIO: ', 'Si es compartido, colocarlo solo una vez en el inventario con el nombre de los responsables de uso asignados.', '', '', ''], height: 84 },
    { vals: ['EJEMPLO DE LA DESCRIPCION: ESCRITORIO DE (material del escritorio: formica, metal, etc.)DE (cantidad de gavetas o puertas expresado en letras) (N.º de gavetas o puertas, si posee, expresado en números)', '', '', '', ''], height: 80 },
    { vals: ['SILLA:  ', 'debe ser la principal que usa el responsable de uso, ya sea secretarial o fija.', '', '', ''], height: 38 },
    { vals: ['EJEMPLO DE LA DESCRIPCION: SILLA (secretarial o para visitantes) (giratoria o fija) TAPIZADO EN (material de la silla: tela, tela y malla, semicuero, etc.)', '', '', '', ''], height: 56 },
    { vals: ['MONITOR: Solo deben colocar las descripciones del bien (Marca, Modelo, Serial y Color) en sus respectivas celdas.', '', '', '', ''], height: 40 },
    { vals: ['CPU:', 'Solo deben colocar las descripciones del bien (Marca, Modelo, Serial y Color) en sus respectivas celdas.', '', '', ''], height: 28 },
    { vals: ['TECLADO:', '', '', '', ''], height: 28 },
    { vals: ['MOUSE:', '', '', '', ''], height: 28 },
    { vals: ['REGULADOR o UPS', 'Solo deben colocar las descripciones del bien (Marca, Modelo, Serial y Color) en sus respectivas celdas.', '', '', ''], height: 40 },
    { vals: ['El resto de los bienes que tenga el puesto de trabajo no tienen orden especifico.', '', '', '', ''], height: 34 }
  ];

  leyendaRowsData.forEach((item, idx) => {
    const r = wsLeyenda.addRow(item.vals);
    r.height = item.height;
    const rowNum = idx + 1;
    for (let c = 1; c <= 5; c++) {
      const cell = r.getCell(c);
      cell.font = { name: 'Arial', size: 12, bold: rowNum === 1 || rowNum === 3 || rowNum === 5 || c === 1 };
      cell.alignment = {
        horizontal: rowNum === 1 ? 'center' : 'left',
        vertical: 'middle',
        wrapText: true
      };
      // Bordes exteriores gruesos (medium) e interiores finos (thin)
      cell.border = {
        top:    { style: rowNum === 1 ? 'medium' : 'thin', color: { argb: 'FF000000' } },
        bottom: { style: rowNum === 11 ? 'medium' : 'thin', color: { argb: 'FF000000' } },
        left:   { style: c === 1 ? 'medium' : 'thin', color: { argb: 'FF000000' } },
        right:  { style: c === 5 ? 'medium' : 'thin', color: { argb: 'FF000000' } }
      };
    }
  });

  // Fondo gris para cabecera A1:E1 y color rojo negrita Arial 12 pt para ejemplos en filas 3 y 5
  for (let c = 1; c <= 5; c++) {
    wsLeyenda.getRow(1).getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9D9D9' } };
  }
  wsLeyenda.getRow(3).getCell(1).font = { name: 'Arial', size: 12, bold: true, color: { argb: 'FFFF0000' } };
  wsLeyenda.getRow(5).getCell(1).font = { name: 'Arial', size: 12, bold: true, color: { argb: 'FFFF0000' } };

  // Combinaciones de celdas exactas de LEYENDA DE INVENTARIO
  wsLeyenda.mergeCells('A1:E1');
  wsLeyenda.mergeCells('B2:E2');
  wsLeyenda.mergeCells('A3:E3');
  wsLeyenda.mergeCells('B4:E4');
  wsLeyenda.mergeCells('A5:E5');
  wsLeyenda.mergeCells('A6:E6');
  wsLeyenda.mergeCells('B7:E9');
  wsLeyenda.mergeCells('B10:E10');
  wsLeyenda.mergeCells('A11:E11');
  wsLeyenda.pageSetup.printArea = 'A1:E11';

  // ── Hoja 2: INV. JULIO-DICIEMBRE (hoja principal de inventario) ──
  const worksheet = workbook.addWorksheet(NOMBRE_HOJA_INV, {
    // Vista Page Break Preview + cuadrícula visibles
    views: [{
      view: 'pageBreakPreview',
      showGridLines: true
    }],
    pageSetup: {
      paperSize: tamanoPapelCod,   // Carta (1 / 21.59x27.94 cm) o A4 (9 / 21.0x29.7 cm) según configuración
      orientation: 'landscape',    // Orientación horizontal
      fitToPage: true,             // Ajustar a 1 página de ancho para evitar cortes verticales (Página 76 / 151)
      fitToWidth: 1,
      fitToHeight: 0,              // Alto automático controlado únicamente por saltos horizontales entre bloques
      showGridLines: true,
      horizontalCentered: true,    // Centrar en página: horizontalmente activado
      verticalCentered: false,     // Centrar en página: verticalmente desactivado
      margins: margenesOficiales   // Márgenes oficiales: sup 0.7, inf 0.6, izq 0.7, der 0.9, encab 1.3, pie 1.3 cm
    }
  });

  // Anchos de columna exactos del XLS original (A..L + columnas vacías M y N)
  worksheet.columns = [
    { key: 'A', width: 10.71 },  // ITEM
    { key: 'B', width: 17.43 },  // BIEN PÚBLICO
    { key: 'C', width: 63.43 },  // DESCRIPCIÓN
    { key: 'D', width: 26.57 },  // CLASIFICACIÓN DEL BIEN
    { key: 'E', width: 22.86 },  // MARCA
    { key: 'F', width: 19.00 },  // MODELO
    { key: 'G', width: 26.43 },  // SERIAL
    { key: 'H', width: 19.00 },  // COLOR
    { key: 'I', width: 18.43 },  // COSTO Bs. DIGITAL
    { key: 'J', width: 28.86 },  // ESTADO DEL BIEN
    { key: 'K', width: 26.71 },  // RESPONSABLE DE USO
    { key: 'L', width: 20.43 },  // FIRMA
    { key: 'M', width: 5.00 },   // Columna vacía M dentro del margen de impresión (ancho pequeño/angosto como formato original)
    { key: 'N', width: 5.00 }    // Columna vacía N dentro del margen de impresión (ancho pequeño/angosto como formato original)
  ];

  // ─────────────────────────────────────────────────────────────────────────────
  // HELPER: agregar el bloque de encabezado institucional en la fila actual
  // Se llama antes de cada bloque de unidad de trabajo (primera hoja y páginas nuevas)
  // Parámetros: ws=worksheet, unidadTrabajo=nombre del área para la fila "UNIDAD DE TRABAJO:"
  // ─────────────────────────────────────────────────────────────────────────────
  function agregarEncabezadoBloque(ws, unidadTrabajo) {
    // Fila 1 del bloque: Dirección General (combinada A:L)
    const fR1 = ws.addRow([
      'DIRECCIÓN GENERAL DE LA OFICINA DE GESTIÓN ADMINISTRATIVA',
      '', '', '', '', '', '', '', '', '', '', ''
    ]);
    ws.mergeCells(fR1.number, 1, fR1.number, 12);
    fR1.height = 42; // igual que el XLS original
    fR1.getCell(1).font = fuenteArialBold;
    fR1.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };

    // Insertar logotipos institucionales con medidas exactas del formato Caracas:
    // Izquierdo: 4,53 cm alto × 15,12 cm ancho (171 px × 571 px a 96 DPI)
    // Derecho:   4,58 cm alto × 9,13 cm ancho (173 px × 345 px a 96 DPI)
    if (logoIzqId !== null) {
      try {
        ws.addImage(logoIzqId, {
          tl: { col: 0.05, row: fR1.number - 1 + 0.05 },
          ext: { width: 571, height: 171 },
          editAs: 'oneCell'
        });
      } catch (err) { console.warn('[EXCEL] Logo izq:', err.message); }
    }
    if (logoDerId !== null) {
      try {
        ws.addImage(logoDerId, {
          tl: { col: 10.05, row: fR1.number - 1 + 0.05 },
          ext: { width: 345, height: 173 },
          editAs: 'oneCell'
        });
      } catch (err) { console.warn('[EXCEL] Logo der:', err.message); }
    }

    // Fila 2: Dirección de Bienes Públicos
    const fR2 = ws.addRow(['DIRECCIÓN DE BIENES PÚBLICOS', '', '', '', '', '', '', '', '', '', '', '']);
    ws.mergeCells(fR2.number, 1, fR2.number, 12);
    fR2.height = 42;
    fR2.getCell(1).font = fuenteArialBold;
    fR2.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };

    // Fila 3: Coordinación
    const fR3 = ws.addRow(['COORDINACIÓN DE ACTUALIZACIÓN DE BIENES MUEBLES E INMUEBLES', '', '', '', '', '', '', '', '', '', '', '']);
    ws.mergeCells(fR3.number, 1, fR3.number, 12);
    fR3.height = 42;
    fR3.getCell(1).font = fuenteArialBold;
    fR3.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };

    // Fila 4: en blanco (igual que el XLS)
    const fR4 = ws.addRow(['', '', '', '', '', '', '', '', '', '', '', '']);
    fR4.height = 42;

    // Fila 5: Ministerio (bloque izquierdo A:L) [MINISTERIO DEL PODER POPULAR...]
    const fR5 = ws.addRow([
      metadata.ministerio || 'MINISTERIO DEL PODER POPULAR PARA EL ECOSOCIALISMO',
      '', '', '', '', '', '', '', '', '', '', ''
    ]);
    ws.mergeCells(fR5.number, 1, fR5.number, 12);
    fR5.height = 42;
    fR5.getCell(1).font = fuenteArialBold;
    fR5.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' };

    // Fila 6: Unidad de Trabajo o Dependencia (A:G) + Servicio Unid. de Trabajo (H:I etiqueta, J:K valor combinado)
    const fR6 = ws.addRow([
      `UNIDAD DE TRABAJO O DEPENDENCIA:  ${metadata.dependencia || 'DIRECCIÓN DE BIENES PÚBLICOS'}`,
      '', '', '', '', '', '',
      'SERVICIO UNID. DE TRABAJO', '', metadata.servicio_unidad_trabajo || 'ADMINISTRATIVO', '', ''
    ]);
    ws.mergeCells(fR6.number, 1, fR6.number, 7);
    ws.mergeCells(fR6.number, 8, fR6.number, 9);
    ws.mergeCells(fR6.number, 10, fR6.number, 11); // J:K combinado
    fR6.height = 42;
    fR6.getCell(1).font = fuenteArialPequena;
    fR6.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' };
    fR6.getCell(8).font = fuenteArialPequena;
    fR6.getCell(8).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    fR6.getCell(10).font = fuenteArialPequena;
    fR6.getCell(10).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    // Bordes del cuadrito lateral (H:I y J:K)
    for (let c = 8; c <= 11; c++) fR6.getCell(c).border = borde;

    // Fila 7: Estado o Territorio (A:G) + Municipio (H:I etiq, J:K valor combinado)
    const fR7 = ws.addRow([
      `ESTADO O TERRITORIO:   ${metadata.estado_territorio || 'DISTRITO CAPITAL'}`,
      '', '', '', '', '', '',
      'MUNICIPIO', '', metadata.municipio || 'LIBERTADOR', '', ''
    ]);
    ws.mergeCells(fR7.number, 1, fR7.number, 7);
    ws.mergeCells(fR7.number, 8, fR7.number, 9);
    ws.mergeCells(fR7.number, 10, fR7.number, 11); // J:K combinado
    fR7.height = 42;
    fR7.getCell(1).font = fuenteArialPequena;
    fR7.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' };
    fR7.getCell(8).font = fuenteArialPequena;
    fR7.getCell(8).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    fR7.getCell(10).font = fuenteArialPequena;
    fR7.getCell(10).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    for (let c = 8; c <= 11; c++) fR7.getCell(c).border = borde;

    // Fila 8: Unidad de Trabajo específica (A:G) + Fecha (H:I etiq, J:K valor combinado)
    const fR8 = ws.addRow([
      `UNIDAD DE TRABAJO: ${unidadTrabajo}`,
      '', '', '', '', '', '',
      'FECHA', '', fechaHoy, '', ''
    ]);
    ws.mergeCells(fR8.number, 1, fR8.number, 7);
    ws.mergeCells(fR8.number, 8, fR8.number, 9);
    ws.mergeCells(fR8.number, 10, fR8.number, 11); // J:K combinado
    fR8.height = 42;
    fR8.getCell(1).font = fuenteArialPequena;
    fR8.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' };
    fR8.getCell(8).font = fuenteArialPequena;
    fR8.getCell(8).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    fR8.getCell(10).font = fuenteArialPequena;
    fR8.getCell(10).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    for (let c = 8; c <= 11; c++) fR8.getCell(c).border = borde;

    // Fila 9: Título "RELACIÓN DE INVENTARIO" (combinada A:L)
    const fR9 = ws.addRow(['RELACIÓN DE INVENTARIO', '', '', '', '', '', '', '', '', '', '', '']);
    ws.mergeCells(fR9.number, 1, fR9.number, 12);
    fR9.height = 42;
    fR9.getCell(1).font = fuenteArialBold;
    fR9.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };

    // Fila 10: Cabecera de las 12 columnas de la tabla (altura 47.25 pt, sin sombreado gris)
    const fR10 = ws.addRow(COLUMNAS_CARACAS_ESTANDAR);
    fR10.height = 47.25; // altura exacta del XLS de referencia
    fR10.font = fuenteArialBold;
    fR10.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    for (let c = 1; c <= 12; c++) {
      fR10.getCell(c).border = borde;
      fR10.getCell(c).font = fuenteArialBold;
      fR10.getCell(c).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    }

    return fR10.number;
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // HELPER: agregar fila VAN (relleno azul #99CCFF únicamente en H e I) y pie legal
  // acumulado = valor numérico del costo acumulado hasta este punto
  // numPagina = número de la página actual para el pie legal
  // ─────────────────────────────────────────────────────────────────────────────
  function agregarFilaVAN(ws, acumulado, numPagina) {
    const rVan = ws.addRow(['', '', '', '', '', '', '', 'VAN ', acumulado, '', '', '']);
    rVan.height = 36;
    for (let c = 1; c <= 12; c++) {
      rVan.getCell(c).border = borde;
    }
    // Sombreado azul #99CCFF únicamente en columnas H (8) e I (9)
    rVan.getCell(COL_H).fill = fillVAN;
    rVan.getCell(COL_I).fill = fillVAN;

    rVan.getCell(COL_H).font = fuenteArialBold;
    rVan.getCell(COL_H).alignment = { horizontal: 'center', vertical: 'middle' };
    rVan.getCell(COL_I).numFmt = '#,##0.000000';
    rVan.getCell(COL_I).alignment = { horizontal: 'center', vertical: 'middle' };
    rVan.getCell(COL_I).font = fuenteArialBold;
    ws.mergeCells(rVan.number, 1, rVan.number, 7);
    ws.mergeCells(rVan.number, 10, rVan.number, 12);

    // Pie legal justo después del VAN: Arial 12 pt negrita y centrado
    const rPieLegal = ws.addRow([
      'SE PROHÍBE TERMINANTEMENTE EFECTUAR TRASPASOS, DESINCORPORACIONES Y CUALQUIER OTRO MOVIMIENTO DE LOS BIENES EN ESTE AMBIENTE SIN CUMPLIR PREVIAMENTE CON LAS NORMAS. EL NO CUMPLIMIENTO DE ESTA DISPOSICIÓN ACARREARA LAS SANCIONES RESPECTIVAS.',
      '', '', '', '', '', '', '', '', '', '', ''
    ]);
    ws.mergeCells(rPieLegal.number, 1, rPieLegal.number, 12);
    rPieLegal.height = 38;
    rPieLegal.getCell(1).font = fuenteArialBold;
    rPieLegal.getCell(1).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };

    // Ministro: Arial 12 pt negrita y centrado
    const rMinistro = ws.addRow([
      'MINISTRO DEL PODER POPULAR PARA ECOSOCIALISMO ',
      '', '', '', '', '', '', '', '', '', '', ''
    ]);
    ws.mergeCells(rMinistro.number, 1, rMinistro.number, 12);
    rMinistro.height = 30;
    rMinistro.getCell(1).font = fuenteArialBold;
    rMinistro.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };

    // Nota de formato: Arial 12 pt negrita y centrado
    const rNota = ws.addRow([
      ' NOTA: SE LE AGRADECE NO MODIFICAR EL FORMATO ',
      '', '', '', '', '', '', '', '', '', '', ''
    ]);
    ws.mergeCells(rNota.number, 1, rNota.number, 12);
    rNota.height = 28;
    rNota.getCell(1).font = fuenteArialBold;
    rNota.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };

    // Número de página: Arial 12 pt negrita y centrado
    const rNumPag = ws.addRow([numPagina, '', '', '', '', '', '', '', '', '', '', '']);
    ws.mergeCells(rNumPag.number, 1, rNumPag.number, 12);
    rNumPag.height = 28;
    rNumPag.getCell(1).font = fuenteArialBold;
    rNumPag.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };

    return rNumPag;
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // HELPER: agregar fila VIENEN..... (relleno azul #99CCFF únicamente en H e I)
  // acumuladoAnterior = costo acumulado de la página anterior (arrastre)
  // ─────────────────────────────────────────────────────────────────────────────
  function agregarFilaVIENEN(ws, acumuladoAnterior) {
    const rVienen = ws.addRow(['', '', '', '', '', '', '', 'VIENEN…..', acumuladoAnterior, '', '', '']);
    rVienen.height = 42;
    for (let c = 1; c <= 12; c++) {
      rVienen.getCell(c).border = borde;
    }
    // Sombreado azul #99CCFF únicamente en columnas H (8) e I (9)
    rVienen.getCell(COL_H).fill = fillVAN;
    rVienen.getCell(COL_I).fill = fillVAN;

    rVienen.getCell(COL_H).font = fuenteArialBold;
    rVienen.getCell(COL_H).alignment = { horizontal: 'center', vertical: 'middle' };
    rVienen.getCell(COL_I).numFmt = '#,##0.000000';
    rVienen.getCell(COL_I).alignment = { horizontal: 'center', vertical: 'middle' };
    rVienen.getCell(COL_I).font = fuenteArialBold;
    ws.mergeCells(rVienen.number, 1, rVienen.number, 7);
    ws.mergeCells(rVienen.number, 10, rVienen.number, 12);
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // CONSTRUCCIÓN PRINCIPAL: iterar áreas, paginar y generar el inventario
  // ─────────────────────────────────────────────────────────────────────────────
  let numPagina = 1;             // contador de página para el pie legal
  let acumuladoTotal = 0;        // suma total de costos (todas las áreas)
  let esPrimerBloque = true;     // para saber si es la primera área (no poner salto antes)
  let ultimaFilaPieAnterior = null; // referencia a la fila final del pie legal anterior para insertar salto horizontal
  let globalItemCount = 0;       // contador global correlativo de ítems principales

  for (const areaNombre of nombresOrdenados) {
    const itemsArea = gruposMap.get(areaNombre) || [];
    if (itemsArea.length === 0) continue;

    // Respetar orden por ID para que los periféricos sigan a su equipo principal
    itemsArea.sort((a, b) => (a.id || 0) - (b.id || 0));

    if (!esPrimerBloque && ultimaFilaPieAnterior) {
      // Insertar salto de página horizontal limpio debajo del pie legal del área anterior
      try { ultimaFilaPieAnterior.addPageBreak(); } catch (e) { /* ignorar */ }
    }

    // Encabezado institucional para esta unidad de trabajo
    agregarEncabezadoBloque(worksheet, areaNombre);
    esPrimerBloque = false;

    // Iniciar sub-paginación de la unidad de trabajo
    let acumuladoAreaEnPagina = 0;    // costo acumulado en la página actual
    let filasEnPaginaActual = 0;      // filas de datos en la página actual
    let acumuladoArrastre = acumuladoTotal; // acumulado traído de páginas anteriores
    let esPaginaInicialArea = true;   // Marca si es la primera página de esta unidad de trabajo

    // Control de celdas combinadas para periféricos agrupados con su equipo principal
    let filaPrincipalInicio = null;
    let filaPrincipalFin = null;

    function aplicarMergePerifericosPendiente() {
      if (filaPrincipalInicio !== null && filaPrincipalFin !== null && filaPrincipalFin > filaPrincipalInicio) {
        try {
          worksheet.mergeCells(filaPrincipalInicio, 1, filaPrincipalFin, 1);
          worksheet.mergeCells(filaPrincipalInicio, 2, filaPrincipalFin, 2);
        } catch (e) { /* ignore collision */ }
      }
      filaPrincipalInicio = null;
      filaPrincipalFin = null;
    }

    for (let i = 0; i < itemsArea.length; i++) {
      const b = itemsArea[i];
      const costoVal = parseFloat(b.costo) || 0.0;

      const bpStr = String(b.bien_publico || '').trim();
      const esPerifSinCodigo = bpStr.toUpperCase().startsWith('S/N-PERIFERICO') ||
                               bpStr.toUpperCase().startsWith('S/N') ||
                               (!bpStr && (b.es_periferico || esProbablePeriferico(b.descripcion)));

      // Límite calibrado: 15 filas de datos en primera página, 14 en páginas de continuación
      const limiteFilasActual = esPaginaInicialArea ? FILAS_POR_PAGINA_PAG1 : FILAS_POR_PAGINA_CONT;

      const puedeAgruparseConAnterior = esPerifSinCodigo &&
                                        filaPrincipalInicio !== null &&
                                        filasEnPaginaActual < limiteFilasActual;

      // Si la página actual alcanzó el límite seguro de filas, cerrar con VAN y su pie legal completo
      // para que el pie de página JAMÁS quede desbordado hacia otra hoja
      if (filasEnPaginaActual >= limiteFilasActual) {
        aplicarMergePerifericosPendiente();

        // Escribir VAN y pie legal completo al final de esta página y colocar el salto limpio después del pie legal
        const acumuladoParaVAN = acumuladoArrastre + acumuladoAreaEnPagina;
        const rFinPie = agregarFilaVAN(worksheet, acumuladoParaVAN, numPagina);
        try { rFinPie.addPageBreak(); } catch (e) { /* ignorar */ }
        numPagina++;

        // Nueva página: encabezado repetido con la misma unidad de trabajo
        agregarEncabezadoBloque(worksheet, areaNombre);

        // Fila VIENEN..... al inicio de la nueva página
        acumuladoArrastre = acumuladoArrastre + acumuladoAreaEnPagina;
        agregarFilaVIENEN(worksheet, acumuladoArrastre);

        // Resetear contadores de página
        filasEnPaginaActual = 0;
        acumuladoAreaEnPagina = 0;
        esPaginaInicialArea = false; // Las siguientes páginas de esta unidad son de continuación
      }

      let itemNumDisplay = '';
      let bpDisplay = '';

      if (puedeAgruparseConAnterior) {
        // El periférico comparte ITEM y BIEN PÚBLICO del equipo principal
        itemNumDisplay = '';
        bpDisplay = '';
      } else {
        // Cerrar grupo de periféricos previo si existía
        aplicarMergePerifericosPendiente();
        globalItemCount++;
        itemNumDisplay = globalItemCount;
        bpDisplay = esPerifSinCodigo ? '' : bpStr;
      }

      // Escribir fila de datos del bien
      const rDato = worksheet.addRow([
        itemNumDisplay,           // A: ITEM
        bpDisplay,                // B: BIEN PÚBLICO
        b.descripcion || '',      // C: DESCRIPCIÓN
        b.clasificacion_sudebip || '', // D: CLASIFICACIÓN DEL BIEN
        b.marca || '',            // E: MARCA
        b.modelo || '',           // F: MODELO
        b.serial || '',           // G: SERIAL
        b.color || '',            // H: COLOR
        costoVal,                 // I: COSTO Bs. DIGITAL (valor decimal real conservado)
        b.estado || '',           // J: ESTADO DEL BIEN
        b.responsable_uso || '',  // K: RESPONSABLE DE USO
        ''                        // L: FIRMA (en blanco para firmar físicamente)
      ]);
      rDato.height = 42; // altura exacta del XLS original para filas de datos

      // Aplicar fuente Arial 12 pt, bordes y alineación centrada (horizontal y vertical) a todas las columnas
      for (let c = 1; c <= 12; c++) {
        rDato.getCell(c).font = (c === COL_I) ? fuenteArialBold : fuenteArial; // Negrita en columna COSTO Bs. DIGITAL
        rDato.getCell(c).border = borde;
        rDato.getCell(c).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      }
      rDato.getCell(COL_I).numFmt = '#,##0.000000'; // 6 decimales exactos como el original

      if (puedeAgruparseConAnterior) {
        filaPrincipalFin = rDato.number;
      } else {
        filaPrincipalInicio = rDato.number;
        filaPrincipalFin = rDato.number;
      }

      acumuladoAreaEnPagina += costoVal;
      filasEnPaginaActual++;
    }

    // Cerrar cualquier grupo de periféricos al final de esta área
    aplicarMergePerifericosPendiente();

    // Al finalizar todos los ítems de esta área, escribir el VAN de cierre de la última página
    const acumuladoFinalArea = acumuladoArrastre + acumuladoAreaEnPagina;
    acumuladoTotal = acumuladoFinalArea;
    ultimaFilaPieAnterior = agregarFilaVAN(worksheet, acumuladoTotal, numPagina);
    numPagina++;
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // ÁREA DE IMPRESIÓN EXACTA A..N (incluye columnas vacías M y N dentro del margen de impresión)
  // ─────────────────────────────────────────────────────────────────────────────
  if (worksheet.rowCount > 0) {
    worksheet.pageSetup.printArea = `A1:N${worksheet.rowCount}`;
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Retornar el buffer .xlsx generado por ExcelJS
  // ─────────────────────────────────────────────────────────────────────────────
  return await workbook.xlsx.writeBuffer();
}

async function exportarTodos(req, res) {
  try {
    const estadoFiltro = String((req && req.query && req.query.estado) || 'TODOS').toUpperCase();
    let whereSql = "b.estado IN ('OPERATIVO', 'INOPERATIVO')";
    let tipoPlantilla = 'TODOS';
    let nombreDefecto = 'Bienes_Inventario';

    if (estadoFiltro === 'OPERATIVO' || estadoFiltro === 'OPERATIVOS') {
      whereSql = "b.estado = 'OPERATIVO'";
      tipoPlantilla = 'OPERATIVO';
      nombreDefecto = 'Bienes_Operativos';
    } else if (estadoFiltro === 'INOPERATIVO' || estadoFiltro === 'INOPERATIVOS') {
      whereSql = "b.estado = 'INOPERATIVO'";
      tipoPlantilla = 'INOPERATIVO';
      nombreDefecto = 'Bienes_Inoperativos';
    }

    const bienes = await db.query(
      `SELECT b.* FROM bienes b
       WHERE ${whereSql}
       ORDER BY (
         SELECT MIN(b2.id) FROM bienes b2 WHERE UPPER(TRIM(b2.unidad_trabajo)) = UPPER(TRIM(b.unidad_trabajo))
       ) ASC, b.id ASC`
    );

    const opcionesExtra = {
      tamano_papel: req && req.query && (req.query.tamano_papel || req.query.papel)
    };
    const buffer = await construirLibroFormatoCaracas(bienes, tipoPlantilla, opcionesExtra);

    let nombre = ((req && req.query && req.query.nombre) || nombreDefecto).replace(/[^a-zA-Z0-9_\-\s\.]/g, '').trim() || nombreDefecto;
    if (!nombre.toLowerCase().endsWith('.xlsx')) nombre += '.xlsx';

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${nombre}"`);
    return res.send(buffer);
  } catch (error) {
    console.error('[EXCEL] Error al exportar inventario:', error);
    return res.status(500).json({ error: 'Error al exportar inventario: ' + error.message });
  }
}

async function exportarOperativos(req, res) {
  try {
    const bienes = await db.query(
      `SELECT b.* FROM bienes b
       WHERE b.estado = 'OPERATIVO'
       ORDER BY (\n         SELECT MIN(b2.id) FROM bienes b2 WHERE UPPER(TRIM(b2.unidad_trabajo)) = UPPER(TRIM(b.unidad_trabajo))\n       ) ASC, b.id ASC`
    );

    const opcionesExtra = {
      tamano_papel: req && req.query && (req.query.tamano_papel || req.query.papel)
    };
    const buffer = await construirLibroFormatoCaracas(bienes, 'OPERATIVO', opcionesExtra);

    let nombre = ((req && req.query && req.query.nombre) || 'Bienes_Operativos').replace(/[^a-zA-Z0-9_\-\s\.]/g, '').trim() || 'Bienes_Operativos';
    if (!nombre.toLowerCase().endsWith('.xlsx')) nombre += '.xlsx';

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${nombre}"`);
    return res.send(buffer);
  } catch (error) {
    console.error('[EXCEL] Error al exportar operativos:', error);
    return res.status(500).json({ error: 'Error al exportar bienes operativos: ' + error.message });
  }
}

/**
 * Exportar archivo oficial: 'Bienes_Inoperativos.xlsx'
 * Respeta el orden natural/original en que aparecen las áreas en la BD/plantilla
 */
async function exportarInoperativos(req, res) {
  try {
    const bienes = await db.query(
      `SELECT b.* FROM bienes b
       WHERE b.estado = 'INOPERATIVO'
       ORDER BY (\n         SELECT MIN(b2.id) FROM bienes b2 WHERE UPPER(TRIM(b2.unidad_trabajo)) = UPPER(TRIM(b.unidad_trabajo))\n       ) ASC, b.id ASC`
    );

    const opcionesExtra = {
      tamano_papel: req && req.query && (req.query.tamano_papel || req.query.papel)
    };
    const buffer = await construirLibroFormatoCaracas(bienes, 'INOPERATIVO', opcionesExtra);

    let nombre = ((req && req.query && req.query.nombre) || 'Bienes_Inoperativos').replace(/[^a-zA-Z0-9_\-\s\.]/g, '').trim() || 'Bienes_Inoperativos';
    if (!nombre.toLowerCase().endsWith('.xlsx')) nombre += '.xlsx';

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${nombre}"`);
    return res.send(buffer);
  } catch (error) {
    console.error('[EXCEL] Error al exportar inoperativos:', error);
    return res.status(500).json({ error: 'Error al exportar bienes inoperativos: ' + error.message });
  }
}

/**
 * ==============================================================================
 * MAESTRO DE PLANTILLAS INSTITUCIONALES (CARACAS)
 * ==============================================================================
 */

/**
 * Obtener configuración actual del Maestro de Plantilla para Operativos o Inoperativos
 */
async function obtenerMaestroPlantilla(req, res) {
  try {
    const tipo = (req.params.tipo || 'OPERATIVO').toUpperCase();
    const tipoValido = tipo === 'INOPERATIVO' ? 'INOPERATIVO' : 'OPERATIVO';

    let plantilla = await db.get(
      'SELECT * FROM plantillas_institucionales WHERE tipo = ? AND activo = 1 ORDER BY id DESC LIMIT 1',
      [tipoValido]
    );

    let metadata = { ...METADATA_CARACAS_DEFECTO };
    if (plantilla && plantilla.metadata_json) {
      try {
        metadata = { ...METADATA_CARACAS_DEFECTO, ...JSON.parse(plantilla.metadata_json) };
      } catch (e) {}
    }

    // Áreas de la base de datos disponibles para ordenar
    const areasDb = await db.query(
      `SELECT DISTINCT TRIM(unidad_trabajo) as nombre
       FROM bienes
       WHERE unidad_trabajo IS NOT NULL AND TRIM(unidad_trabajo) != ''
       ORDER BY (SELECT MIN(b2.id) FROM bienes b2 WHERE UPPER(TRIM(b2.unidad_trabajo)) = UPPER(TRIM(bienes.unidad_trabajo))) ASC`
    );
    const nombresAreas = areasDb.map(a => a.nombre);

    return res.json({
      tipo: tipoValido,
      nombre: plantilla ? plantilla.nombre : `Plantilla Oficial Caracas - Bienes ${tipoValido === 'OPERATIVO' ? 'Operativos' : 'Inoperativos'}`,
      metadata,
      areasDisponibles: nombresAreas
    });
  } catch (error) {
    console.error('[PLANTILLA] Error al obtener maestro plantilla:', error);
    return res.status(500).json({ error: 'Error al obtener maestro de plantilla: ' + error.message });
  }
}

/**
 * Actualizar campos del Maestro de Plantilla (membrete, cuadrito lateral, orden de áreas, pie legal)
 */
async function actualizarMaestroPlantilla(req, res) {
  try {
    const tipo = (req.params.tipo || 'OPERATIVO').toUpperCase();
    const tipoValido = tipo === 'INOPERATIVO' ? 'INOPERATIVO' : 'OPERATIVO';
    const nuevosMetadatos = req.body.metadata || req.body;

    let plantilla = await db.get(
      'SELECT * FROM plantillas_institucionales WHERE tipo = ? AND activo = 1 ORDER BY id DESC LIMIT 1',
      [tipoValido]
    );

    let metadataActual = { ...METADATA_CARACAS_DEFECTO };
    if (plantilla && plantilla.metadata_json) {
      try {
        metadataActual = { ...METADATA_CARACAS_DEFECTO, ...JSON.parse(plantilla.metadata_json) };
      } catch (e) {}
    }

    const metadataCombinada = {
      ...metadataActual,
      ...nuevosMetadatos,
      fechaActualizacion: new Date().toISOString()
    };

    if (plantilla) {
      await db.run(
        'UPDATE plantillas_institucionales SET metadata_json = ?, actualizado_en = CURRENT_TIMESTAMP WHERE id = ?',
        [JSON.stringify(metadataCombinada), plantilla.id]
      );
    } else {
      await db.run(
        `INSERT INTO plantillas_institucionales (
          nombre, formato, tipo, encabezados_json, metadata_json, activo, creado_por
        ) VALUES (?, 'Caracas', ?, ?, ?, 1, ?)`,
        [
          `Plantilla Oficial Caracas - Bienes ${tipoValido === 'OPERATIVO' ? 'Operativos' : 'Inoperativos'}`,
          tipoValido,
          JSON.stringify(COLUMNAS_CARACAS_ESTANDAR),
          JSON.stringify(metadataCombinada),
          req.user ? req.user.nombre : 'Administrador'
        ]
      );
    }

    return res.json({
      mensaje: `Maestro de Plantilla [${tipoValido}] actualizado exitosamente.`,
      metadata: metadataCombinada
    });
  } catch (error) {
    console.error('[PLANTILLA] Error al actualizar maestro de plantilla:', error);
    return res.status(500).json({ error: 'Error al guardar maestro de plantilla: ' + error.message });
  }
}

/**
 * Subir o actualizar imágenes de logotipos institucionales (izquierdo o derecho)
 */
async function subirLogoMaestroPlantilla(req, res) {
  try {
    const posicion = req.params.posicion === 'derecho' ? 'derecho' : 'izquierdo';
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: 'No se ha adjuntado ninguna imagen para el logotipo.' });
    }

    const ext = path.extname(req.file.originalname || '').toLowerCase();
    const allowedExts = ['.png', '.jpg', '.jpeg', '.webp'];
    if (!allowedExts.includes(ext)) {
      return res.status(400).json({ error: 'Formato de logotipo no permitido. Solo se aceptan imágenes PNG, JPG o WEBP.' });
    }

    // Verificar firma binaria (magic bytes) para evitar archivos HTML/SVG renombrados
    const buf = req.file.buffer;
    const isPng = buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47;
    const isJpg = buf.length >= 3 && buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF;
    const isWebp = buf.length >= 12 && buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP';
    if (!isPng && !isJpg && !isWebp) {
      return res.status(400).json({ error: 'El archivo adjunto no es una imagen válida (PNG, JPG o WEBP).' });
    }

    const fileName = `logo_${posicion}${ext}`;
    const targetPath = path.join(__dirname, '../../public/img', fileName);

    fs.writeFileSync(targetPath, req.file.buffer);

    // Actualizar metadata de las plantillas activas para enlazar el nuevo logo
    const plantillas = await db.query('SELECT id, metadata_json FROM plantillas_institucionales WHERE activo = 1');
    const relUrl = `/img/${fileName}`;

    for (const p of plantillas) {
      let meta = {};
      try { meta = JSON.parse(p.metadata_json || '{}'); } catch(e){}
      if (posicion === 'derecho') meta.logo_derecho = relUrl;
      else meta.logo_izquierdo = relUrl;
      await db.run('UPDATE plantillas_institucionales SET metadata_json = ? WHERE id = ?', [JSON.stringify(meta), p.id]);
    }

    return res.json({
      mensaje: `Logotipo ${posicion} actualizado correctamente.`,
      url: `${relUrl}?t=${Date.now()}`
    });
  } catch (error) {
    console.error('[PLANTILLA] Error al subir logo:', error);
    return res.status(500).json({ error: 'Error al subir imagen de logo: ' + error.message });
  }
}

module.exports = {
  precheckImportacion,
  importarExcel,
  cargarPlantillaOperativos,
  cargarPlantillaInoperativos,
  cargarPlantillaInstitucional,
  obtenerPlantillas,
  obtenerPlantillaActiva,
  exportarTodos,
  exportarOperativos,
  exportarInoperativos,
  obtenerMaestroPlantilla,
  actualizarMaestroPlantilla,
  subirLogoMaestroPlantilla
};
