/**
 * ==============================================================================
 * CONTROLADOR DE DESINCORPORACIÓN DE BIENES (desincorporarController.js)
 * ==============================================================================
 * Módulo exclusivo para el Administrador (y Root):
 * 1. Búsqueda directa por número de bien o QR.
 * 2. Soporte para selección discriminada de periféricos asociados al mismo número de bien.
 * 3. Justificación obligatoria del motivo de desincorporación.
 * 4. Actualización del estado a 'DESINCORPORADO' (saliendo de los conteos e inventario activo).
 * 5. Registro formal en 'desincorporaciones', 'historial_bienes' y 'auditoria_sistema'.
 * 6. Generación del Informe de Desincorporaciones con exportación a Excel y datos para PDF.
 */

const xlsx = require('xlsx');
const { db } = require('../../database/db');

/**
 * Buscar bien para desincorporación
 * Devuelve el equipo y sus periféricos vinculados para selección selectiva
 */
async function buscarParaDesincorporar(req, res) {
  try {
    const { codigo } = req.query;
    if (!codigo || codigo.trim() === '') {
      return res.status(400).json({ error: 'Ingrese el número de bien público o código QR.' });
    }

    const cleanCodigo = codigo.trim();
    const cleanUpper = cleanCodigo.toUpperCase();

    // Normalizar formato de código QR (ej: qr1, qr-001, QR 1 -> QR001)
    let codigoQrNormalizado = cleanUpper;
    const matchQr = cleanUpper.match(/^QR[\-_ ]?(\d+)$/i);
    if (matchQr) {
      codigoQrNormalizado = `QR${String(parseInt(matchQr[1], 10)).padStart(3, '0')}`;
    }

    // Buscar coincidencia por QR o por bien_publico en bienes activos (no desincorporados)
    const items = await db.query(
      `SELECT * FROM bienes
       WHERE (UPPER(TRIM(codigo_qr)) = ? OR UPPER(TRIM(codigo_qr)) = ? OR UPPER(TRIM(bien_publico)) = ?) 
         AND estado != 'DESINCORPORADO'
       ORDER BY es_periferico ASC, id ASC`,
      [cleanUpper, codigoQrNormalizado, cleanUpper]
    );

    if (items.length === 0) {
      const qrDisponible = await db.get(
        "SELECT * FROM codigos_qr WHERE (UPPER(TRIM(codigo)) = ? OR UPPER(TRIM(codigo)) = ?) AND estado = 'DISPONIBLE'",
        [cleanUpper, codigoQrNormalizado]
      );
      const esFormatoQr = /^QR[\-_ ]?\d+$/i.test(cleanCodigo);
      if (qrDisponible || esFormatoQr) {
        return res.status(404).json({
          es_qr_disponible: true,
          codigo_qr: qrDisponible ? qrDisponible.codigo : codigoQrNormalizado,
          error: `El código QR '${qrDisponible ? qrDisponible.codigo : codigoQrNormalizado}' está disponible, pero aún no está asignado a ningún bien mueble.`
        });
      }

      return res.status(404).json({
        error: `No se encontraron bienes activos bajo el identificador '${cleanCodigo}'.`
      });
    }

    // Si encontramos elementos, traer todos los que compartan el mismo bien_publico
    const primerItem = items[0];
    const grupoCompleto = await db.query(
      `SELECT * FROM bienes
       WHERE bien_publico = ? AND estado != 'DESINCORPORADO'
       ORDER BY es_periferico ASC, id ASC`,
      [primerItem.bien_publico]
    );

    return res.json({
      bien_publico: primerItem.bien_publico,
      items: grupoCompleto
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}

/**
 * Ejecutar la desincorporación de uno o más ítems seleccionados
 */
async function ejecutarDesincorporacion(req, res) {
  try {
    const { item_ids, motivo_justificacion } = req.body;

    if (!item_ids || !Array.isArray(item_ids) || item_ids.length === 0) {
      return res.status(400).json({ error: 'Debe seleccionar al menos un ítem para desincorporar.' });
    }

    if (!motivo_justificacion || motivo_justificacion.trim().length < 5) {
      return res.status(400).json({
        error: 'Justificación requerida',
        mensaje: 'Debe ingresar un motivo de justificación detallado para el acta de desincorporación.'
      });
    }

    const justificacionLimpia = motivo_justificacion.trim();
    const itemsDesincorporados = [];

    for (const id of item_ids) {
      const bien = await db.get('SELECT * FROM bienes WHERE id = ?', [id]);
      if (!bien) continue;
      if (bien.estado === 'DESINCORPORADO') continue;

      // 1. Cambiar estado a 'DESINCORPORADO' y liberar QR si aplica
      await db.run(
        `UPDATE bienes
         SET estado = 'DESINCORPORADO', actualizado_en = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [id]
      );

      // 2. Registrar en tabla de actas de 'desincorporaciones'
      await db.run(
        `INSERT INTO desincorporaciones (
          bien_id, bien_publico, descripcion_bien, serial, unidad_trabajo, responsable_uso,
          motivo_justificacion, desincorporado_por
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          bien.id,
          bien.bien_publico,
          bien.descripcion,
          bien.serial,
          bien.unidad_trabajo,
          bien.responsable_uso || 'SIN ASIGNAR',
          justificacionLimpia,
          req.user.nombre
        ]
      );

      // 3. Registrar en 'historial_bienes'
      await db.run(
        `INSERT INTO historial_bienes (
          bien_id, bien_publico, tipo_evento, descripcion_cambio, usuario_id,
          usuario_nombre, usuario_rol
        ) VALUES (?, ?, 'DESINCORPORACION', ?, ?, ?, ?)`,
        [
          bien.id,
          bien.bien_publico,
          `Bien desincorporado formalmente. Motivo: ${justificacionLimpia}`,
          req.user.id,
          req.user.nombre,
          req.user.rol
        ]
      );

      itemsDesincorporados.push(bien.bien_publico + ' - ' + bien.descripcion);
    }

    // 4. Registrar en 'auditoria_sistema'
    await db.run(
      `INSERT INTO auditoria_sistema (tipo_evento, descripcion, usuario_id, usuario_nombre, usuario_rol, ip)
       VALUES ('DESINCORPORACION', ?, ?, ?, ?, ?)`,
      [
        `Desincorporación de ${itemsDesincorporados.length} bien(es): ${itemsDesincorporados.join('; ')}. Justificación: ${justificacionLimpia}`,
        req.user.id,
        req.user.nombre,
        req.user.rol,
        req.ip || '127.0.0.1'
      ]
    );

    return res.json({
      mensaje: `Se desincorporaron satisfactoriamente ${itemsDesincorporados.length} bien(es).`,
      desincorporados: itemsDesincorporados
    });
  } catch (error) {
    console.error('Error al desincorporar bienes:', error);
    return res.status(500).json({ error: error.message });
  }
}

/**
 * Listar informe histórico de desincorporaciones
 */
async function listarInformeDesincorporaciones(req, res) {
  try {
    const rows = await db.query(
      `SELECT d.*, b.clasificacion_sudebip, b.marca, b.modelo, b.costo
       FROM desincorporaciones d
       LEFT JOIN bienes b ON d.bien_id = b.id
       ORDER BY d.fecha DESC`
    );
    return res.json(rows);
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}

/**
 * Exportar informe de desincorporaciones a archivo Excel (.xlsx)
 */
async function exportarInformeExcel(req, res) {
  try {
    const rows = await db.query(
      `SELECT d.*, b.clasificacion_sudebip, b.marca, b.modelo, b.costo
       FROM desincorporaciones d
       LEFT JOIN bienes b ON d.bien_id = b.id
       ORDER BY d.fecha DESC`
    );

    const encabezados = [
      'N° ACTA',
      'FECHA Y HORA',
      'BIEN PÚBLICO',
      'DESCRIPCIÓN DEL BIEN',
      'SERIAL',
      'MARCA / MODELO',
      'UNIDAD DE ORIGEN',
      'RESPONSABLE (CUSTODIO)',
      'MOTIVO / JUSTIFICACIÓN DE BAJA',
      'RESPONSABLE DE ACTA'
    ];

    const datos = rows.map((r, i) => [
      i + 1,
      r.fecha,
      r.bien_publico,
      r.descripcion_bien,
      r.serial || 'NO POSEE',
      `${r.marca || ''} ${r.modelo || ''}`.trim(),
      r.unidad_trabajo || '',
      r.responsable_uso || 'SIN ASIGNAR',
      r.motivo_justificacion,
      r.desincorporado_por
    ]);

    const hoja = xlsx.utils.aoa_to_sheet([encabezados, ...datos]);
    hoja['!cols'] = [
      { wch: 8 },
      { wch: 20 },
      { wch: 18 },
      { wch: 35 },
      { wch: 18 },
      { wch: 22 },
      { wch: 22 },
      { wch: 25 },
      { wch: 45 },
      { wch: 25 }
    ];

    const libro = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(libro, hoja, 'Desincorporaciones');
    const buffer = xlsx.write(libro, { type: 'buffer', bookType: 'xlsx' });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="Informe_Bienes_Desincorporados.xlsx"');
    return res.send(buffer);
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}

module.exports = {
  buscarParaDesincorporar,
  ejecutarDesincorporacion,
  listarInformeDesincorporaciones,
  exportarInformeExcel
};
