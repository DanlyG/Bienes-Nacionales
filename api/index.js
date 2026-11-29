/**
 * ==============================================================================
 * ENTRADA SERVERLESS PARA VERCEL (api/index.js)
 * ==============================================================================
 * Vercel redirige todas las llamadas de la API a esta función serverless.
 * Importa la instancia de la aplicación Express configurada en server.js.
 */

const app = require('../server');

module.exports = app;
