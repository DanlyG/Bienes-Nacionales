/**
 * ==============================================================================
 * SCRIPT DE MIGRACIÓN: SQLite (data/bienes.db) -> PostgreSQL
 * ==============================================================================
 * Copia todas las tablas, registros e IDs desde el archivo local SQLite
 * hacia la base de datos PostgreSQL configurada en DATABASE_URL, y sincroniza
 * las secuencias (SERIAL) para evitar colisiones en futuras inserciones.
 *
 * Uso:
 *   npm run migrate:pg
 *   (o: node database/migrate-sqlite-to-pg.js)
 */

const fs = require('fs');
const path = require('path');
const { createClient } = require('@libsql/client');
const { db } = require('./db');
require('dotenv').config();

const TABLAS_EN_ORDEN = [
  'usuarios',
  'catalogo_sudebip',
  'areas',
  'responsables',
  'bienes',
  'historial_bienes',
  'auditoria_sistema',
  'sesiones_actividad',
  'plantillas_institucionales',
  'desincorporaciones',
  'codigos_qr'
];

async function migrate() {
  const sqlitePath = path.resolve(__dirname, '..', 'data', 'bienes.db');
  if (!fs.existsSync(sqlitePath)) {
    throw new Error(`No se encontró el archivo SQLite en: ${sqlitePath}`);
  }

  const sqliteUrl = process.platform === 'win32'
    ? `file:${sqlitePath.replace(/\\/g, '/')}`
    : `file:${sqlitePath}`;

  console.log(`[MIGRATE] Leyendo SQLite origen: ${sqlitePath}`);
  const sqlite = createClient({ url: sqliteUrl });

  try {
    // 1. Asegurar que el esquema PostgreSQL existe
    const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
    await db.exec(schemaSql);
    // Actualizar constraint de auditoria_sistema si la tabla ya existía sin EDICION_AREA / EDICION_RESPONSABLE
    await db.exec(`
      ALTER TABLE auditoria_sistema DROP CONSTRAINT IF EXISTS auditoria_sistema_tipo_evento_check;
      ALTER TABLE auditoria_sistema ADD CONSTRAINT auditoria_sistema_tipo_evento_check
        CHECK(tipo_evento IN ('LOGIN', 'CREAR_USUARIO', 'RESTABLECER_PASSWORD', 'ELIMINAR_USUARIO', 'IMPORTACION_MASIVA', 'DESINCORPORACION', 'PLANTILLA_INSTITUCIONAL', 'EDICION_AREA', 'EDICION_RESPONSABLE'));
    `);
    console.log('✓ Esquema PostgreSQL verificado.');

    // 2. Migrar cada tabla respetando el orden de llaves foráneas
    for (const tabla of TABLAS_EN_ORDEN) {
      // Verificar si la tabla existe en SQLite
      const check = await sqlite.execute({
        sql: "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
        args: [tabla]
      });
      if (check.rows.length === 0) {
        console.log(`- Saltando '${tabla}' (no existe en SQLite).`);
        continue;
      }

      const res = await sqlite.execute(`SELECT * FROM ${tabla}`);
      const rows = res.rows;
      const columns = res.columns;

      if (rows.length === 0) {
        console.log(`- '${tabla}': 0 registros.`);
        continue;
      }

      const placeholders = columns.map((_, idx) => `$${idx + 1}`).join(', ');
      const colList = columns.map((c) => `"${c}"`).join(', ');
      const insertSql = `INSERT INTO ${tabla} (${colList}) VALUES (${placeholders}) ON CONFLICT (id) DO NOTHING`;

      const client = await db.pool.connect();
      let insertados = 0;
      try {
        await client.query('BEGIN');
        for (const row of rows) {
          const values = columns.map((_, idx) => row[idx]);
          const r = await client.query(insertSql, values);
          insertados += r.rowCount || 0;
        }
        // Sincronizar la secuencia SERIAL de la columna id
        await client.query(
          `SELECT setval(pg_get_serial_sequence($1, 'id'), COALESCE((SELECT MAX(id) FROM ${tabla}), 1), (SELECT COUNT(*) > 0 FROM ${tabla}))`,
          [tabla]
        );
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }

      console.log(`✓ '${tabla}': ${insertados} insertados (de ${rows.length} en SQLite).`);
    }

    console.log('--- [MIGRATE] Migración a PostgreSQL completada con éxito ---');
  } finally {
    sqlite.close();
    await db.close();
  }
}

if (require.main === module) {
  migrate()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[MIGRATE ERROR]', err.message);
      process.exit(1);
    });
}

module.exports = { migrate };
