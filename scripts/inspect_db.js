const { db } = require('../database/db');
(async () => {
  try {
    const rows = await db.query("SELECT id, nombre, tipo, encabezados_json, metadata_json FROM plantillas_institucionales");
    for (const r of rows) {
      console.log('ID:', r.id, 'Nombre:', r.nombre, 'Tipo:', r.tipo);
      console.log('Metadata:', r.metadata_json);
    }
  } catch (err) {
    console.error(err);
  }
})();
