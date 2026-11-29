/**
 * ==============================================================================
 * CONEXIÓN Y ABSTRACCIÓN DE BASE DE DATOS (db.js)
 * ==============================================================================
 * Este módulo abstrae el acceso a la base de datos para funcionar de manera
 * híbrida y transparente:
 * 1. En la nube / Vercel: Conecta con Turso / LibSQL Cloud mediante TURSO_DATABASE_URL
 *    y TURSO_AUTH_TOKEN (persistente y sin depender del disco efímero de Vercel).
 * 2. En local / desarrollo: Utiliza un archivo local SQLite (./data/bienes.db o /tmp/bienes.db).
 *
 * Provee métodos unificados y promesificados:
 * - db.query(sql, params): Retorna un arreglo de objetos representando filas.
 * - db.get(sql, params): Retorna el primer objeto encontrado o null.
 * - db.run(sql, params): Ejecuta INSERT/UPDATE/DELETE y retorna { lastInsertRowid, rowsAffected }.
 * - db.batch(statements): Ejecuta múltiples consultas en una sola transacción.
 * - db.exec(sql): Ejecuta scripts DDL multi-sentencia (como schema.sql).
 */

const path = require('path');
const fs = require('fs');
const { createClient } = require('@libsql/client');
require('dotenv').config();

// Determinar el destino de almacenamiento local si no hay URL remota
const isVercel = process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME;
const localDir = isVercel ? '/tmp' : path.join(__dirname, '..', 'data');

if (!fs.existsSync(localDir)) {
  try {
    fs.mkdirSync(localDir, { recursive: true });
  } catch (err) {
    console.warn('Aviso al crear directorio de datos local:', err.message);
  }
}

// Configuración de URL: Remota de Turso (libsql://...) o archivo local (file:...)
const localDbFile = path.resolve(localDir, 'bienes.db');
const localDbUrl = process.platform === 'win32'
  ? `file:${localDbFile.replace(/\\/g, '/')}`
  : `file:${localDbFile}`;

const dbUrl = process.env.TURSO_DATABASE_URL || localDbUrl;
const authToken = process.env.TURSO_AUTH_TOKEN || undefined;

console.log(`[DB] Conectando a Base de Datos: ${dbUrl.startsWith('file:') ? 'SQLite Local (' + dbUrl + ')' : 'Turso LibSQL Cloud'}`);

const client = createClient({
  url: dbUrl,
  authToken: authToken
});

// Normalizador de filas de LibSQL a objetos planos JS { columna: valor }
function formatRow(columns, row) {
  const obj = {};
  columns.forEach((col, idx) => {
    obj[col] = row[idx];
  });
  return obj;
}

// Limpiar comentarios de sentencias SQL
function stripComments(sql) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, '')  // Comentarios multilínea /* ... */
    .replace(/--.*$/gm, '')            // Comentarios de una línea -- ...
    .trim();
}

const db = {
  client,

  /**
   * Ejecuta una consulta SELECT y retorna un array de objetos
   */
  async query(sql, args = []) {
    const res = await client.execute({ sql, args });
    return res.rows.map(row => formatRow(res.columns, row));
  },

  /**
   * Ejecuta una consulta SELECT y retorna la primera fila o null
   */
  async get(sql, args = []) {
    const res = await client.execute({ sql, args });
    if (res.rows.length === 0) return null;
    return formatRow(res.columns, res.rows[0]);
  },

  /**
   * Ejecuta un INSERT, UPDATE o DELETE
   */
  async run(sql, args = []) {
    const res = await client.execute({ sql, args });
    return {
      lastInsertRowid: res.lastInsertRowid !== undefined ? Number(res.lastInsertRowid) : null,
      rowsAffected: res.rowsAffected || 0
    };
  },

  /**
   * Ejecuta una transacción por lotes
   */
  async batch(statements) {
    return await client.batch(statements, 'write');
  },

  /**
   * Ejecuta scripts DDL multi-sentencia limpiando comentarios ANTES de dividir por ';'
   */
  async exec(sqlScript) {
    const cleanScript = stripComments(sqlScript);
    const statements = cleanScript
      .split(';')
      .map(s => s.trim())
      .filter(s => s.length > 0);

    for (const stmt of statements) {
      await client.execute(stmt);
    }
  }
};

module.exports = { db };
