/**
 * ==============================================================================
 * CONTROLADOR DE CÓDIGOS QR GENÉRICOS (qrController.js)
 * ==============================================================================
 * Gestiona la generación, listado, vinculación e impresión en PDF (2.5x2.5 cm)
 * de etiquetas QR correlativas (ej: QR001, QR002...) listas para vincular
 * a bienes existentes mediante su número de bien público.
 */

const { db } = require('../../database/db');
const QRCode = require('qrcode');

/**
 * Normaliza y formatea el código QR numérico (ej: 1 -> QR001)
 */
function formatearCodigoQr(num, prefijo = 'QR') {
  return `${prefijo}${String(num).padStart(3, '0')}`;
}

/**
 * Normaliza cualquier variante de entrada textual a formato estándar (ej: qr1, qr-001, QR 5 -> QR001 / QR005)
 */
function formatearCodigoQrFlexible(entrada, prefijoDefecto = 'QR') {
  if (!entrada) return '';
  const txt = String(entrada).trim().toUpperCase();
  const match = txt.match(/^QR[\-_ ]?(\d+)$/i);
  if (match) {
    return `QR${String(parseInt(match[1], 10)).padStart(3, '0')}`;
  }
  return txt;
}

/**
 * Obtiene el número correlativo más alto existente en la base de datos
 */
async function obtenerMaximoNumeroQr() {
  const qrsDb = await db.query('SELECT codigo FROM codigos_qr');
  const bienesDb = await db.query("SELECT codigo_qr FROM bienes WHERE codigo_qr IS NOT NULL AND codigo_qr != ''");

  let maxNum = 0;
  const patron = /^QR[\-_]?(\d+)$/i;

  const procesarTexto = (txt) => {
    if (!txt) return;
    const match = String(txt).trim().match(patron);
    if (match) {
      const n = parseInt(match[1], 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
    }
  };

  qrsDb.forEach(r => procesarTexto(r.codigo));
  bienesDb.forEach(r => procesarTexto(r.codigo_qr));

  return maxNum;
}

/**
 * GET /api/qr/estado
 * Retorna estadísticas de QRs generados y el próximo código correlativo a generar
 */
async function obtenerEstadoYProximo(req, res) {
  try {
    const maxNum = await obtenerMaximoNumeroQr();
    const siguienteCodigo = formatearCodigoQr(maxNum + 1);

    const stats = await db.get(`
      SELECT 
        COUNT(*) as total,
        SUM(CASE WHEN estado = 'DISPONIBLE' THEN 1 ELSE 0 END) as disponibles,
        SUM(CASE WHEN estado = 'ASIGNADO' THEN 1 ELSE 0 END) as asignados
      FROM codigos_qr
    `);

    return res.json({
      success: true,
      siguiente_codigo: siguienteCodigo,
      siguiente_numero: maxNum + 1,
      total: stats && stats.total ? Number(stats.total) : 0,
      disponibles: stats && stats.disponibles ? Number(stats.disponibles) : 0,
      asignados: stats && stats.asignados ? Number(stats.asignados) : 0
    });
  } catch (error) {
    console.error('[QR] Error al obtener estado:', error);
    return res.status(500).json({ error: error.message });
  }
}

/**
 * POST /api/qr/generar
 * Genera un lote de códigos QR consecutivos y los registra como 'DISPONIBLE'
 */
async function generarLote(req, res) {
  try {
    const cantidad = Math.max(1, Math.min(500, parseInt(req.body.cantidad, 10) || 10));
    const prefijo = (req.body.prefijo || 'QR').trim().toUpperCase();

    const maxActual = await obtenerMaximoNumeroQr();
    const inicio = maxActual + 1;
    const fin = maxActual + cantidad;

    const codigosGenerados = [];

    for (let i = inicio; i <= fin; i++) {
      const cod = formatearCodigoQr(i, prefijo);

      // Verificar si ya existe registrado
      const existe = await db.get('SELECT id, estado FROM codigos_qr WHERE codigo = ?', [cod]);
      if (!existe) {
        await db.run(
          'INSERT INTO codigos_qr (codigo, estado, creado_por) VALUES (?, ?, ?)',
          [cod, 'DISPONIBLE', req.user ? req.user.nombre : 'Sistema']
        );
      }

      // Generar imagen DataURL para renderizado inmediato
      const dataUrl = await QRCode.toDataURL(cod, {
        errorCorrectionLevel: 'M',
        margin: 1,
        width: 220,
        color: { dark: '#000000', light: '#FFFFFF' }
      });

      codigosGenerados.push({
        codigo: cod,
        numero: i,
        estado: 'DISPONIBLE',
        dataUrl
      });
    }

    // Registrar en auditoría del sistema
    try {
      await db.run(
        `INSERT INTO auditoria_sistema (tipo_evento, descripcion, usuario_id, usuario_nombre, usuario_rol)
         VALUES ('PLANTILLA_INSTITUCIONAL', ?, ?, ?, ?)`,
        [
          `Generación de lote de ${cantidad} códigos QR (${formatearCodigoQr(inicio, prefijo)} al ${formatearCodigoQr(fin, prefijo)})`,
          req.user ? req.user.id : null,
          req.user ? req.user.nombre : 'Sistema',
          req.user ? req.user.rol : 'sistema'
        ]
      );
    } catch (eAudit) { /* auditoría opcional */ }

    return res.json({
      success: true,
      cantidad,
      rango: {
        desde: formatearCodigoQr(inicio, prefijo),
        hasta: formatearCodigoQr(fin, prefijo)
      },
      codigos: codigosGenerados
    });
  } catch (error) {
    console.error('[QR] Error al generar lote:', error);
    return res.status(500).json({ error: error.message });
  }
}

/**
 * GET /api/qr/listar
 * Lista los códigos QR registrados con filtros de estado y búsqueda textual
 */
async function listarQr(req, res) {
  try {
    const estado = (req.query.estado || 'TODOS').trim().toUpperCase();
    const busqueda = req.query.buscar ? req.query.buscar.trim() : '';
    const limite = Math.max(1, Math.min(1000, parseInt(req.query.limite, 10) || 150));

    let sql = `
      SELECT 
        q.id,
        q.codigo,
        q.estado,
        q.bien_id,
        q.bien_publico,
        q.creado_por,
        q.creado_en,
        q.asignado_en,
        b.descripcion as bien_descripcion,
        b.unidad_trabajo as bien_unidad_trabajo,
        b.responsable_uso as bien_responsable_uso
      FROM codigos_qr q
      LEFT JOIN bienes b ON (q.bien_id = b.id OR (q.bien_publico = b.bien_publico AND b.es_periferico = 0))
    `;
    const params = [];
    const condiciones = [];

    if (estado === 'DISPONIBLE' || estado === 'ASIGNADO') {
      condiciones.push('q.estado = ?');
      params.push(estado);
    }

    if (busqueda) {
      const qNorm = formatearCodigoQrFlexible(busqueda);
      const comodin = `%${busqueda}%`;
      const comodinNorm = `%${qNorm}%`;
      condiciones.push('(q.codigo ILIKE ? OR q.codigo ILIKE ? OR q.bien_publico ILIKE ? OR b.descripcion ILIKE ? OR b.unidad_trabajo ILIKE ?)');
      params.push(comodin, comodinNorm, comodin, comodin, comodin);
    }

    if (condiciones.length > 0) {
      sql += ' WHERE ' + condiciones.join(' AND ');
    }

    sql += ' ORDER BY q.id DESC LIMIT ?';
    params.push(limite);

    const items = await db.query(sql, params);

    return res.json({
      success: true,
      total: items.length,
      items
    });
  } catch (error) {
    console.error('[QR] Error al listar QR:', error);
    return res.status(500).json({ error: error.message });
  }
}

/**
 * GET /api/qr/consultar
 * Consulta el estado detallado de un código QR específico para previsualizar antes de reimprimir
 */
async function consultarQrParaReimpresion(req, res) {
  try {
    const rawCodigo = req.query.codigo;
    if (!rawCodigo || String(rawCodigo).trim() === '') {
      return res.status(400).json({ error: 'Debe especificar el código QR a consultar.' });
    }

    const codigoNorm = formatearCodigoQrFlexible(rawCodigo);

    // 1. Verificar si está asignado a un bien activo en la tabla bienes
    const bien = await db.get(
      `SELECT id, bien_publico, descripcion, clasificacion_sudebip, marca, modelo, serial, estado, unidad_trabajo, responsable_uso, codigo_qr
       FROM bienes 
       WHERE (codigo_qr = ? OR UPPER(codigo_qr) = ?) AND estado != 'DESINCORPORADO'
       ORDER BY es_periferico ASC LIMIT 1`,
      [codigoNorm, codigoNorm.toUpperCase()]
    );

    // 2. Consultar en la tabla codigos_qr
    const qrDb = await db.get(
      'SELECT id, codigo, estado, bien_id, bien_publico, creado_en, asignado_en FROM codigos_qr WHERE codigo = ?',
      [codigoNorm]
    );

    if (bien) {
      return res.json({
        success: true,
        codigo: codigoNorm,
        estado: 'ASIGNADO',
        existe_en_bd: true,
        bien: bien,
        mensaje: `Código asignado al bien Nº ${bien.bien_publico} (${bien.descripcion || 'Sin descripción'}).`
      });
    }

    if (qrDb && qrDb.estado === 'DISPONIBLE') {
      return res.json({
        success: true,
        codigo: codigoNorm,
        estado: 'DISPONIBLE',
        existe_en_bd: true,
        bien: null,
        mensaje: 'Código generado y disponible para ser asignado a un bien mueble.'
      });
    }

    if (qrDb && qrDb.estado === 'ASIGNADO') {
      return res.json({
        success: true,
        codigo: codigoNorm,
        estado: 'ASIGNADO',
        existe_en_bd: true,
        bien: {
          bien_publico: qrDb.bien_publico,
          id: qrDb.bien_id
        },
        mensaje: `Código registrado como asignado al bien Nº ${qrDb.bien_publico || 'S/N'}.`
      });
    }

    // Código aún no registrado en BD, pero válido para imprimir y usar
    return res.json({
      success: true,
      codigo: codigoNorm,
      estado: 'DISPONIBLE',
      existe_en_bd: false,
      bien: null,
      mensaje: 'Código QR no registrado previamente en el catálogo. Al reimprimirlo y escanearlo, el sistema le permitirá vincularlo a un bien existente.'
    });
  } catch (error) {
    console.error('[QR] Error al consultar QR:', error);
    return res.status(500).json({ error: error.message });
  }
}

/**
 * POST /api/qr/vincular
 * Vincula un código QR disponible a un bien mueble existente usando su identificador/bien público.
 * Únicamente exige:
 *   a) Un código QR válido y en estado disponible (sin asignar a otro bien activo).
 *   b) El identificador/Número de Bien Público existente en la base de datos.
 */
async function vincularQr(req, res) {
  try {
    const body = req.body || {};
    const { codigo_qr, bien_publico, bien_id } = body;

    const rawQr = codigo_qr !== undefined && codigo_qr !== null ? String(codigo_qr).trim() : '';
    const rawBienPublico = bien_publico !== undefined && bien_publico !== null ? String(bien_publico).trim() : '';
    const rawBienId = bien_id !== undefined && bien_id !== null && String(bien_id).trim() !== '' ? bien_id : null;

    if (!rawQr || (!rawBienPublico && !rawBienId)) {
      return res.status(400).json({
        error: 'Datos incompletos',
        mensaje: 'Debe proporcionar un código QR válido y el número o ID del bien a vincular.'
      });
    }

    const cleanQr = formatearCodigoQrFlexible(rawQr);
    if (!cleanQr) {
      return res.status(400).json({
        error: 'Código QR inválido',
        mensaje: 'El código QR proporcionado no tiene un formato válido.'
      });
    }

    // 1. Buscar el bien existente (sin exigir campos descriptivos opcionales)
    let bien = null;
    if (rawBienId) {
      bien = await db.get("SELECT * FROM bienes WHERE id = ? AND estado != 'DESINCORPORADO'", [rawBienId]);
    }
    if (!bien && rawBienPublico) {
      bien = await db.get(
        "SELECT * FROM bienes WHERE UPPER(TRIM(bien_publico)) = UPPER(?) AND estado != 'DESINCORPORADO' ORDER BY es_periferico ASC, id ASC LIMIT 1",
        [rawBienPublico]
      );
    }

    if (!bien) {
      return res.status(404).json({
        error: 'Bien no encontrado',
        mensaje: `No se encontró ningún bien activo correspondiente a '${rawBienPublico || rawBienId}'.`
      });
    }

    // 2. Verificar que el código QR esté disponible (no asignado a otro bien activo)
    const qrAlt = cleanQr.replace(/^QR(\d+)$/, 'QR-$1');
    const qrEnUso = await db.get(
      "SELECT id, bien_publico, descripcion FROM bienes WHERE (UPPER(TRIM(codigo_qr)) = ? OR UPPER(TRIM(codigo_qr)) = ?) AND id != ? AND estado != 'DESINCORPORADO'",
      [cleanQr, qrAlt, bien.id]
    );

    if (qrEnUso) {
      return res.status(400).json({
        error: 'Código QR ya ocupado',
        mensaje: `El código '${cleanQr}' ya está asignado al bien Nº '${qrEnUso.bien_publico}' (${qrEnUso.descripcion || 'Sin descripción'}).`
      });
    }

    const qrDb = await db.get(
      'SELECT id, codigo, estado, bien_id, bien_publico FROM codigos_qr WHERE UPPER(TRIM(codigo)) = ? OR UPPER(TRIM(codigo)) = ?',
      [cleanQr, qrAlt]
    );
    if (qrDb && qrDb.estado === 'ASIGNADO' && qrDb.bien_id && Number(qrDb.bien_id) !== Number(bien.id)) {
      const otroBienActivo = await db.get(
        "SELECT id, bien_publico FROM bienes WHERE id = ? AND estado != 'DESINCORPORADO'",
        [qrDb.bien_id]
      );
      if (otroBienActivo) {
        return res.status(400).json({
          error: 'Código QR no disponible',
          mensaje: `El código '${cleanQr}' ya se encuentra asignado al bien Nº '${otroBienActivo.bien_publico}'.`
        });
      }
    }

    // 3. Actualizar el bien en la tabla bienes
    await db.run(
      'UPDATE bienes SET codigo_qr = ?, actualizado_en = CURRENT_TIMESTAMP WHERE id = ?',
      [cleanQr, bien.id]
    );

    // 4. Actualizar o insertar en la tabla codigos_qr
    if (qrDb) {
      await db.run(
        "UPDATE codigos_qr SET estado = 'ASIGNADO', bien_id = ?, bien_publico = ?, asignado_en = CURRENT_TIMESTAMP WHERE id = ?",
        [bien.id, bien.bien_publico, qrDb.id]
      );
    } else {
      await db.run(
        "INSERT INTO codigos_qr (codigo, estado, bien_id, bien_publico, creado_por, asignado_en) VALUES (?, 'ASIGNADO', ?, ?, ?, CURRENT_TIMESTAMP)",
        [cleanQr, bien.id, bien.bien_publico, req.user ? req.user.nombre : 'Sistema']
      );
    }

    // 5. Registrar en historial_bienes
    try {
      await db.run(
        `INSERT INTO historial_bienes (bien_id, bien_publico, tipo_evento, descripcion_cambio, usuario_id, usuario_nombre, usuario_rol)
         VALUES (?, ?, 'ASIGNACION_QR', ?, ?, ?, ?)`,
        [
          bien.id,
          bien.bien_publico,
          `Se vinculó el código QR [${cleanQr}]`,
          req.user ? req.user.id : null,
          req.user ? req.user.nombre : 'Sistema',
          req.user ? req.user.rol : 'sistema'
        ]
      );
    } catch (eHist) {}

    // Obtener bien actualizado
    const bienActualizado = await db.get('SELECT * FROM bienes WHERE id = ?', [bien.id]);

    return res.json({
      success: true,
      mensaje: `¡Código ${cleanQr} vinculado exitosamente al bien Nº ${bien.bien_publico}!`,
      bien: bienActualizado
    });
  } catch (error) {
    console.error('[QR] Error al vincular QR:', error);
    return res.status(500).json({ error: error.message });
  }
}

/**
 * GET /api/qr/imprimir-hoja
 * Genera la vista HTML de alta resolución formateada para impresión de etiquetas
 * con cuadrícula de 2.5cm x 2.5cm por etiqueta lista para Carta / A4.
 * Soporta reimpresión de códigos individuales, rangos o listas separadas por coma.
 */
async function generarHojaImpresion(req, res) {
  try {
    const { desde, hasta, cantidad, codigo } = req.query;
    let codigos = [];

    // 1. Código individual (para reimpresión directa)
    if (codigo && String(codigo).trim() !== '') {
      const cNorm = formatearCodigoQrFlexible(codigo);
      if (cNorm) codigos.push(cNorm);
    }
    // 2. Lista de códigos separados por coma
    else if (req.query.codigos) {
      const listaRaw = Array.isArray(req.query.codigos)
        ? req.query.codigos
        : String(req.query.codigos).split(',');
      codigos = listaRaw
        .map(c => formatearCodigoQrFlexible(c))
        .filter(Boolean);
    }
    // 3. Rango explícito 'desde' y 'hasta'
    else if (desde) {
      const matchDesde = String(desde).trim().match(/^QR[\-_ ]?(\d+)$/i);
      const matchHasta = hasta ? String(hasta).trim().match(/^QR[\-_ ]?(\d+)$/i) : matchDesde;
      if (matchDesde && matchHasta) {
        const n1 = parseInt(matchDesde[1], 10);
        const n2 = parseInt(matchHasta[1], 10);
        const minN = Math.min(n1, n2);
        const maxN = Math.max(n1, n2);
        for (let i = minN; i <= maxN; i++) {
          codigos.push(formatearCodigoQr(i));
        }
      } else {
        const cNorm = formatearCodigoQrFlexible(desde);
        if (cNorm) codigos.push(cNorm);
      }
    }
    // 4. Por cantidad correlativa consecutiva
    else {
      const cant = Math.max(1, Math.min(200, parseInt(cantidad, 10) || 20));
      const maxActual = await obtenerMaximoNumeroQr();
      for (let i = maxActual + 1; i <= maxActual + cant; i++) {
        codigos.push(formatearCodigoQr(i));
      }
    }

    // Limpiar duplicados manteniendo el orden
    codigos = [...new Set(codigos)];

    if (codigos.length === 0) {
      return res.status(400).send('No se especificaron códigos QR válidos para imprimir.');
    }

    // Asegurar que cada código solicitado quede registrado en codigos_qr si aún no existía
    for (const c of codigos) {
      try {
        const existe = await db.get('SELECT id FROM codigos_qr WHERE codigo = ?', [c]);
        if (!existe) {
          // Verificar si ya está asignado a un bien en la tabla bienes
          const bien = await db.get("SELECT id, bien_publico FROM bienes WHERE codigo_qr = ? AND estado != 'DESINCORPORADO'", [c]);
          if (bien) {
            await db.run(
              "INSERT INTO codigos_qr (codigo, estado, bien_id, bien_publico, creado_por, asignado_en) VALUES (?, 'ASIGNADO', ?, ?, ?, CURRENT_TIMESTAMP)",
              [c, bien.id, bien.bien_publico, req.user ? req.user.nombre : 'Sistema']
            );
          } else {
            await db.run(
              "INSERT INTO codigos_qr (codigo, estado, creado_por) VALUES (?, 'DISPONIBLE', ?)",
              [c, req.user ? req.user.nombre : 'Sistema']
            );
          }
        }
      } catch (eReg) { /* registro de compatibilidad */ }
    }

    // Generar DataURL de cada código QR con máxima nitidez
    const etiquetas = [];
    for (const c of codigos) {
      const dataUrl = await QRCode.toDataURL(c, {
        errorCorrectionLevel: 'M',
        margin: 1,
        width: 220,
        color: { dark: '#000000', light: '#FFFFFF' }
      });
      etiquetas.push({ codigo: c, dataUrl });
    }

    const escapeHtml = (str) => String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

    const esReimpresion = req.query.reimpresion === '1' || Boolean(codigo) || Boolean(req.query.codigos);
    const encabezadoTitulo = escapeHtml(esReimpresion
      ? `Reimpresión de Etiquetas QR (${etiquetas.length} ${etiquetas.length === 1 ? 'unidad' : 'unidades'})`
      : `Lote de Etiquetas QR (${etiquetas.length} ${etiquetas.length === 1 ? 'unidad' : 'unidades'})`);

    const detalleRango = escapeHtml(etiquetas.length === 1
      ? `Código: ${etiquetas[0].codigo}`
      : `Rango: ${etiquetas[0].codigo} - ${etiquetas[etiquetas.length - 1].codigo}`);

    // Retornar HTML auto-imprimible con estilos exactos de 2.5 x 2.5 cm
    const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <title>${encabezadoTitulo} - Bienes Nacionales</title>
  <style>
    @page {
      size: letter portrait;
      margin: 1cm 0.8cm;
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      background: #f8fafc;
      color: #0f172a;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .toolbar {
      position: sticky;
      top: 0;
      z-index: 100;
      background: #ffffff;
      border-bottom: 1px solid #e2e8f0;
      padding: 12px 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      box-shadow: 0 2px 4px rgba(0,0,0,0.05);
    }
    .toolbar h1 {
      font-size: 14px;
      font-weight: 800;
      color: #0f172a;
    }
    .toolbar p {
      font-size: 11px;
      color: #64748b;
    }
    .btn-print {
      background: #ea580c;
      color: #ffffff;
      border: none;
      padding: 8px 18px;
      font-size: 13px;
      font-weight: 700;
      border-radius: 8px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }
    .page-preview {
      width: 20cm;
      margin: 20px auto;
      background: #ffffff;
      padding: 1cm 0.8cm;
      box-shadow: 0 4px 20px rgba(0,0,0,0.08);
      border-radius: 4px;
    }
    .labels-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 2mm;
      width: 100%;
    }
    /* Dimensión exacta solicitada: aproximadamente 2.5 x 2.5 cm */
    .qr-card {
      width: 2.5cm;
      height: 2.5cm;
      border: 1px dashed #cbd5e1;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 1mm;
      background: #ffffff;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .qr-card img {
      width: 1.85cm;
      height: 1.85cm;
      display: block;
      image-rendering: pixelated;
    }
    .qr-text {
      font-size: 7.5pt;
      font-weight: 900;
      letter-spacing: 0.5px;
      margin-top: 0.5mm;
      color: #000000;
      text-align: center;
      line-height: 1;
      font-family: 'Courier New', Courier, monospace;
    }
    @media print {
      body {
        background: #ffffff !important;
      }
      .toolbar {
        display: none !important;
      }
      .page-preview {
        width: 100% !important;
        margin: 0 !important;
        padding: 0 !important;
        box-shadow: none !important;
        border-radius: 0 !important;
      }
      .qr-card {
        border: 1px dashed #94a3b8 !important;
      }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <div>
      <h1>${encabezadoTitulo}</h1>
      <p>Medida oficial: 2.5 x 2.5 cm | ${detalleRango}</p>
    </div>
    <div style="display: flex; gap: 10px;">
      <button class="btn-print" onclick="window.print()">
        🖨️ Imprimir / Guardar como PDF
      </button>
      <button class="btn-print" style="background: #475569;" onclick="window.close()">
        Cerrar
      </button>
    </div>
  </div>

  <div class="page-preview">
    <div class="labels-grid">
      ${etiquetas.map(e => `
        <div class="qr-card">
          <img src="${e.dataUrl}" alt="${escapeHtml(e.codigo)}" />
          <div class="qr-text">${escapeHtml(e.codigo)}</div>
        </div>
      `).join('')}
    </div>
  </div>

  <script>
    // Disparar ventana de impresión automáticamente tras cargar
    window.addEventListener('load', () => {
      setTimeout(() => {
        window.print();
      }, 400);
    });
  </script>
</body>
</html>`;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(html);
  } catch (error) {
    console.error('[QR] Error al generar hoja de impresión:', error);
    return res.status(500).send('Error al generar la hoja de etiquetas QR.');
  }
}

/**
 * POST /api/qr/eliminar
 * Elimina uno o varios códigos QR del catálogo.
 * Si alguno ya estaba asignado a un bien, desvincula el QR de dicho bien
 * (dejando el bien en el inventario sin código QR) y registra el evento en historial.
 */
async function eliminarQr(req, res) {
  try {
    const rawCodigos = Array.isArray(req.body && req.body.codigos)
      ? req.body.codigos
      : (req.body && req.body.codigo ? [req.body.codigo] : []);

    const codigos = Array.from(new Set(
      rawCodigos
        .map(c => String(c || '').trim().toUpperCase())
        .filter(Boolean)
    ));

    if (codigos.length === 0) {
      return res.status(400).json({
        error: 'Sin códigos',
        mensaje: 'Debe indicar al menos un código QR para eliminar.'
      });
    }

    let eliminados = 0;
    let desvinculados = 0;
    const usuarioNombre = (req.user && req.user.nombre) || 'Sistema';
    const usuarioId = (req.user && req.user.id) || null;
    const usuarioRol = (req.user && req.user.rol) || 'administrador';

    for (const codigo of codigos) {
      const qrNorm = formatearCodigoQrFlexible(codigo);
      const variantes = Array.from(new Set([codigo, qrNorm].filter(Boolean)));

      // Desvincular cualquier bien que tenga este código QR asignado
      for (const variante of variantes) {
        const bienesVinculados = await db.query(
          'SELECT id, bien_publico, codigo_qr FROM bienes WHERE UPPER(TRIM(codigo_qr)) = ?',
          [variante]
        );

        for (const bien of bienesVinculados) {
          await db.run(
            'UPDATE bienes SET codigo_qr = NULL, actualizado_en = CURRENT_TIMESTAMP WHERE id = ?',
            [bien.id]
          );
          desvinculados++;

          await db.run(
            `INSERT INTO historial_bienes (
              bien_id, bien_publico, tipo_evento, descripcion_cambio,
              detalles_json, usuario_id, usuario_nombre, usuario_rol
            ) VALUES (?, ?, 'EDICION', ?, ?, ?, ?, ?)`,
            [
              bien.id,
              bien.bien_publico,
              `Se eliminó el código QR [${bien.codigo_qr || variante}] del catálogo y se perdió la vinculación con este bien`,
              JSON.stringify({ codigo_qr_anterior: bien.codigo_qr || variante, codigo_qr_nuevo: null }),
              usuarioId,
              usuarioNombre,
              usuarioRol
            ]
          );
        }
      }

      // Eliminar del catálogo codigos_qr
      const placeholders = variantes.map(() => '?').join(', ');
      const delRes = await db.run(
        `DELETE FROM codigos_qr WHERE UPPER(TRIM(codigo)) IN (${placeholders})`,
        variantes
      );
      eliminados += delRes.rowsAffected || 0;
    }

    return res.json({
      success: true,
      eliminados,
      desvinculados,
      mensaje: desvinculados > 0
        ? `Se eliminaron ${eliminados} código(s) QR y se perdió la vinculación en ${desvinculados} bien(es).`
        : `Se eliminaron ${eliminados} código(s) QR del catálogo.`
    });
  } catch (error) {
    console.error('[QR] Error al eliminar códigos QR:', error);
    return res.status(500).json({ error: 'Error al eliminar códigos QR: ' + error.message });
  }
}

module.exports = {
  obtenerEstadoYProximo,
  generarLote,
  listarQr,
  consultarQrParaReimpresion,
  vincularQr,
  generarHojaImpresion,
  eliminarQr,
  formatearCodigoQrFlexible
};
