/**
 * ==============================================================================
 * CONTROLADOR DEL CATÁLOGO SUDEBIP (sudebipController.js)
 * ==============================================================================
 * Provee la lista oficial normalizada de clasificaciones SUDEBIP
 * (categorías generales y subcategorías).
 */

const { db } = require('../../database/db');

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

module.exports = {
  listarCatalogo
};
