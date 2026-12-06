/**
 * Servicio centralizado para evaluar y reconciliar inconsistencias de bienes.
 */

function parseInconsistencias(raw) {
  if (!raw || raw === '' || raw === '[]') return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.filter(Boolean);
    if (typeof parsed === 'string' && parsed.trim()) return [parsed.trim()];
  } catch {
    if (typeof raw === 'string' && raw.trim()) return [raw.trim()];
  }
  return [];
}

/**
 * Evalúa las inconsistencias actuales de un bien frente al catálogo SUDEBIP y serial.
 * @param {{ clasificacion_sudebip?: string, serial?: string }} bien
 * @param {Set<string>} codigosValidos
 * @returns {string|null} JSON string con la lista de inconsistencias o null si no hay
 */
function evaluarInconsistenciasBien(bien, codigosValidos) {
  const inconsistencias = [];
  const codigo = (bien.clasificacion_sudebip || '').trim();
  const serial = (bien.serial || '').trim();

  if (!codigo || !codigosValidos.has(codigo)) {
    inconsistencias.push(`Código de clasificación '${codigo || 'N/A'}' provisional o no catalogado`);
  }

  if (!serial || serial.toUpperCase() === 'S/N') {
    inconsistencias.push("Serial no especificado o 'S/N' (use 'NO POSEE' si aplica)");
  }

  return inconsistencias.length > 0 ? JSON.stringify(inconsistencias) : null;
}

/**
 * Reconcilia alertas de código no catalogado en bienes existentes tras agregar o importar catálogo.
 * @param {object} db
 * @param {string|null} codigoEspecifico
 * @returns {Promise<number>} Cantidad de bienes actualizados
 */
async function reconciliarInconsistenciasCatalogo(db, codigoEspecifico = null) {
  const catalogoRows = await db.query('SELECT codigo FROM catalogo_sudebip');
  const codigosValidos = new Set(catalogoRows.map(r => (r.codigo || '').trim()));

  let sql = `
    SELECT id, clasificacion_sudebip, inconsistencias
    FROM bienes
    WHERE inconsistencias IS NOT NULL
      AND inconsistencias != ''
      AND inconsistencias != '[]'
  `;
  const params = [];
  if (codigoEspecifico) {
    sql += ' AND TRIM(clasificacion_sudebip) = ?';
    params.push(codigoEspecifico.trim());
  }

  const bienesConAlertas = await db.query(sql, params);
  let actualizados = 0;

  for (const bien of bienesConAlertas) {
    const lista = parseInconsistencias(bien.inconsistencias);
    if (lista.length === 0) continue;

    const codigoBien = (bien.clasificacion_sudebip || '').trim();
    if (!codigoBien || !codigosValidos.has(codigoBien)) continue;

    const filtradas = lista.filter(msg => !/provisional o no catalogado/i.test(msg));
    if (filtradas.length !== lista.length) {
      const nuevoValor = filtradas.length > 0 ? JSON.stringify(filtradas) : null;
      await db.run(
        'UPDATE bienes SET inconsistencias = ?, actualizado_en = CURRENT_TIMESTAMP WHERE id = ?',
        [nuevoValor, bien.id]
      );
      actualizados++;
    }
  }

  return actualizados;
}

module.exports = {
  parseInconsistencias,
  evaluarInconsistenciasBien,
  reconciliarInconsistenciasCatalogo
};
