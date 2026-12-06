/**
 * ==============================================================================
 * CONTROLADOR DE AUDITORÍA Y TRAZABILIDAD (auditController.js)
 * ==============================================================================
 * Provee los dos niveles de auditoría del sistema:
 * 1. Historial de Movimientos de Bienes:
 *    - Accesible por 'administrador' y 'root'.
 *    - Monitorea únicamente eventos sobre los bienes (creación, asignación de QR,
 *      cambios de área/ubicación, cambios de estado operativo/inoperativo y ediciones).
 * 2. Auditoría de Seguridad y Usuarios:
 *    - Exclusivo para 'root' (Superusuario).
 *    - Monitorea inicios de sesión, creación/eliminación de cuentas, importaciones
 *      masivas y restablecimiento de claves.
 *    - NUNCA muestra contraseñas en texto plano.
 */

const { db } = require('../../database/db');

/**
 * Listar Historial de Movimientos de Bienes
 * (Para Administrador y Root)
 */
async function listarHistorialBienes(req, res) {
  try {
    const { bien_publico, tipo_evento, limite } = req.query;

    let sql = `
      SELECT h.*, b.descripcion as descripcion_bien
      FROM historial_bienes h
      LEFT JOIN bienes b ON h.bien_id = b.id
      WHERE 1=1
    `;
    const params = [];

    if (bien_publico && bien_publico.trim() !== '') {
      sql += ' AND h.bien_publico ILIKE ?';
      params.push(`%${bien_publico.trim()}%`);
    }

    if (tipo_evento && tipo_evento !== 'TODOS') {
      sql += ' AND h.tipo_evento = ?';
      params.push(tipo_evento);
    }

    sql += ' ORDER BY h.fecha DESC LIMIT ?';
    params.push(limite ? parseInt(limite) : 100);

    const rows = await db.query(sql, params);
    return res.json(rows);
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}

/**
 * Listar Auditoría de Seguridad y Usuarios
 * (EXCLUSIVO para rol 'root')
 */
async function listarAuditoriaSistema(req, res) {
  try {
    // Protección estricta: Solo root
    if (req.user.rol !== 'root') {
      return res.status(403).json({
        error: 'Acceso Prohibido',
        mensaje: 'La auditoría de seguridad del sistema es exclusiva del superusuario root.'
      });
    }

    const { tipo_evento, limite } = req.query;

    let sql = 'SELECT * FROM auditoria_sistema WHERE 1=1';
    const params = [];

    if (tipo_evento && tipo_evento !== 'TODOS') {
      sql += ' AND tipo_evento = ?';
      params.push(tipo_evento);
    }

    sql += ' ORDER BY fecha DESC LIMIT ?';
    params.push(limite ? parseInt(limite) : 150);

    const rows = await db.query(sql, params);
    return res.json(rows);
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}

module.exports = {
  listarHistorialBienes,
  listarAuditoriaSistema
};
