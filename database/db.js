/**
 * ==============================================================================
 * CONEXIÓN Y ABSTRACCIÓN DE BASE DE DATOS POSTGRESQL (db.js)
 * ==============================================================================
 * Utiliza un Pool de conexiones de PostgreSQL (pg) para soportar múltiples
 * usuarios concurrentes sin bloqueos de escritura (a diferencia de SQLite).
 *
 * Variables de entorno soportadas:
 * - DATABASE_URL: Cadena de conexión PostgreSQL (ej. Neon, Supabase, Railway, local)
 * - PG_SSL: 'false' para desactivar SSL en entornos locales sin TLS.
 *
 * Provee métodos unificados y promesificados:
 * - db.query(sql, params): Retorna un arreglo de objetos representando filas.
 * - db.get(sql, params): Retorna el primer objeto encontrado o null.
 * - db.run(sql, params): Ejecuta INSERT/UPDATE/DELETE y retorna { lastInsertRowid, rowsAffected }.
 * - db.batch(statements): Ejecuta múltiples consultas en una sola transacción.
 * - db.exec(sql): Ejecuta scripts DDL multi-sentencia (como schema.sql).
 */

const { Pool, types } = require('pg');
require('dotenv').config();

// Convertir BIGINT (OID 20, ej. COUNT(*)) y NUMERIC (OID 1700) a números JS
types.setTypeParser(20, (val) => (val === null ? null : parseInt(val, 10)));
types.setTypeParser(1700, (val) => (val === null ? null : parseFloat(val)));

const connectionString = process.env.DATABASE_URL;

function resolveSslConfig() {
  if (process.env.PG_SSL === 'false') {
    return false;
  }
  if (connectionString && /localhost|127\.0\.0\.1/i.test(connectionString) && !/sslmode=require/i.test(connectionString)) {
    return false;
  }
  return { rejectUnauthorized: false };
}

let pool = null;

function getPool() {
  if (pool) return pool;

  if (!connectionString && !process.env.PGHOST) {
    throw new Error(
      '[DB] Falta configurar DATABASE_URL en el archivo .env (o variables PGHOST/PGUSER/PGPASSWORD/PGDATABASE) para conectar a PostgreSQL.'
    );
  }

  pool = new Pool({
    connectionString: connectionString || undefined,
    ssl: resolveSslConfig(),
    max: parseInt(process.env.PG_POOL_MAX || '10', 10),
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000
  });

  pool.on('error', (err) => {
    console.error('[DB] Error inesperado en el pool de PostgreSQL:', err.message);
  });

  console.log('[DB] Pool de conexiones PostgreSQL inicializado.');
  return pool;
}

/**
 * Convierte placeholders estilo SQLite ('?') a estilo PostgreSQL ('$1, $2, ...')
 * ignorando signos '?' dentro de literales de texto entre comillas simples.
 */
function convertPlaceholders(sql) {
  let index = 0;
  let inSingleQuote = false;
  let result = '';

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      // Manejar comillas escapadas ''
      if (inSingleQuote && sql[i + 1] === "'") {
        result += "''";
        i++;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      result += ch;
    } else if (ch === '?' && !inSingleQuote) {
      index++;
      result += `$${index}`;
    } else {
      result += ch;
    }
  }
  return result;
}

const db = {
  get pool() {
    return getPool();
  },

  /**
   * Ejecuta una consulta SELECT y retorna un array de objetos
   */
  async query(sql, args = []) {
    const pgSql = convertPlaceholders(sql);
    const res = await getPool().query(pgSql, args);
    return res.rows;
  },

  /**
   * Ejecuta una consulta SELECT y retorna la primera fila o null
   */
  async get(sql, args = []) {
    const pgSql = convertPlaceholders(sql);
    const res = await getPool().query(pgSql, args);
    return res.rows.length > 0 ? res.rows[0] : null;
  },

  /**
   * Ejecuta un INSERT, UPDATE o DELETE
   */
  async run(sql, args = []) {
    const pgSql = convertPlaceholders(sql).trim();
    const isInsert = /^\s*INSERT\b/i.test(pgSql);
    const hasReturning = /\bRETURNING\b/i.test(pgSql);

    if (isInsert && !hasReturning) {
      try {
        const res = await getPool().query(`${pgSql.replace(/;+\s*$/, '')} RETURNING id`, args);
        return {
          lastInsertRowid: res.rows[0]?.id !== undefined ? Number(res.rows[0].id) : null,
          rowsAffected: res.rowCount || 0
        };
      } catch (err) {
        // Si la tabla no tiene columna 'id' (42703 = undefined_column), ejecutar sin RETURNING
        if (err.code !== '42703') throw err;
      }
    }

    const res = await getPool().query(pgSql, args);
    return {
      lastInsertRowid: res.rows?.[0]?.id !== undefined ? Number(res.rows[0].id) : null,
      rowsAffected: res.rowCount || 0
    };
  },

  /**
   * Ejecuta una transacción por lotes
   */
  async batch(statements) {
    const client = await getPool().connect();
    const results = [];
    try {
      await client.query('BEGIN');
      for (const stmt of statements) {
        const rawSql = typeof stmt === 'string' ? stmt : stmt.sql;
        const args = typeof stmt === 'string' ? [] : (stmt.args || []);
        const pgSql = convertPlaceholders(rawSql);
        const res = await client.query(pgSql, args);
        results.push(res);
      }
      await client.query('COMMIT');
      return results;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  },

  /**
   * Ejecuta scripts DDL multi-sentencia (como schema.sql)
   */
  async exec(sqlScript) {
    await getPool().query(sqlScript);
  },

  /**
   * Cierra el pool de conexiones (útil para scripts CLI)
   */
  async close() {
    if (pool) {
      await pool.end();
      pool = null;
    }
  }
};

module.exports = { db, convertPlaceholders };
