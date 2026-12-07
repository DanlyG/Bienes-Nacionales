/**
 * ==============================================================================
 * SERVIDOR PRINCIPAL EXPRESS (server.js)
 * ==============================================================================
 * Aplicación Web / PWA de Gestión de Bienes Muebles Nacionales.
 * Configurada para operar tanto en entorno local como en funciones Serverless de Vercel.
 *
 * Puntos clave de configuración:
 * - Cookies HttpOnly con cookie-parser para sesiones JWT de 8 horas.
 * - Archivos estáticos en /public (HTML5, PWA manifest, service-worker, logo e iconos).
 * - Enrutamiento de API bajo el prefijo /api.
 * - Fallback SPA para permitir recargas de página fluidas en el cliente.
 * - Inicialización automática de esquema y seed si la BD está virgen.
 */

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const path = require('path');
const fs = require('fs');
const https = require('https');
require('dotenv').config();

const apiRoutes = require('./src/routes/api');
const { runSeed } = require('./database/seed');

const app = express();
const PORT = process.env.PORT || 3000;
const HTTPS_PORT = process.env.HTTPS_PORT || 3443;

// Confiar en proxy inverso (túneles HTTPS locales o despliegues en nube)
app.set('trust proxy', 1);

// ==============================================================================
// MIDDLEWARES GENERALES Y SEGURIDAD
// ==============================================================================
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false
}));

const allowedOrigins = [
  'https://bienes-nacionales.vercel.app',
  /^https:\/\/bienes-nacionales-[a-z0-9-]+-danlyg\.vercel\.app$/i,
  /^http:\/\/localhost(:\d+)?$/i,
  /^http:\/\/127\.0\.0\.1(:\d+)?$/i
];
if (process.env.CORS_ORIGIN) {
  allowedOrigins.push(process.env.CORS_ORIGIN);
}

app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    const permitido = allowedOrigins.some((rule) =>
      rule instanceof RegExp ? rule.test(origin) : rule === origin
    );
    return permitido ? callback(null, true) : callback(new Error('Origen no permitido por CORS'));
  },
  credentials: true
}));
app.use(cookieParser());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Servir la carpeta pública (Frontend PWA estático) con prevención de caché en archivos clave
app.use(express.static(path.join(__dirname, 'public'), {
  dotfiles: 'allow',
  setHeaders: (res, filePath) => {
    // Evitar que el navegador sirva versiones viejas en desarrollo / actualizaciones
    if (filePath.endsWith('.html') || filePath.endsWith('.js') || filePath.endsWith('.css') || filePath.endsWith('manifest.webmanifest')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
  }
}));

// Servir el router de APIs bajo /api
app.use('/api', apiRoutes);

// Redirección amigable si se invocan rutas sin el prefijo /api
app.use('/plantillas', (req, res, next) => {
  req.url = '/plantillas' + req.url;
  apiRoutes(req, res, next);
});
app.use('/excel', (req, res, next) => {
  req.url = '/excel' + req.url;
  apiRoutes(req, res, next);
});

// Manejo 404 estricto en JSON para cualquier método (GET, POST, PUT, DELETE) bajo /api/* o rutas de datos
app.all(['/api/*', '/plantillas/*', '/excel/*'], (req, res) => {
  return res.status(404).json({
    error: 'Endpoint API no encontrado',
    mensaje: `La ruta solicitada '${req.method} ${req.path}' no existe en el servidor.`
  });
});

// Middleware global de captura de errores para responder SIEMPRE con JSON
app.use((err, req, res, next) => {
  console.error('[SERVER ERROR]', err);
  if (res.headersSent) {
    return next(err);
  }
  const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  const statusCode = err.status || (err.name === 'MulterError' ? 400 : 500);
  return res.status(statusCode).json({
    error: err.name || 'Error en el servidor',
    mensaje: isProd && statusCode >= 500
      ? 'Ocurrió un error interno al procesar la solicitud.'
      : (err.message || 'Ocurrió un error inesperado al procesar la solicitud.')
  });
});

// Manejo de SPA (Single Page Application): Cualquier ruta no API devuelve index.html
app.get('*', (req, res) => {
  if (req.xhr || req.headers.accept?.includes('application/json')) {
    return res.status(404).json({
      error: 'Ruta no encontrada',
      mensaje: `La ruta '${req.path}' no existe en la API.`
    });
  }
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Inicialización de servidor y verificación de base de datos
async function startServer() {
  try {
    await runSeed();
  } catch (err) {
    console.warn('[DB] Verificación de siembra automática:', err.message);
  }

  // Si no está corriendo en entorno serverless (Vercel), iniciar puerto local
  if (!process.env.VERCEL) {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`=================================================================`);
      console.log(`🏛️  SISTEMA DE GESTIÓN DE BIENES NACIONALES (PWA)`);
      console.log(`🌐 HTTP local:   http://localhost:${PORT}`);
      console.log(`🔑 Usuarios demo:`);
      console.log(`   - Administrador: admin / admin123`);
      console.log(`   - Trabajador:    trabajador1 / trabajador123`);
      console.log(`   - Root (Oculto): root / root1234 (Entrar por Administrador)`);
      console.log(`=================================================================`);
    });

    // Soporte opcional de servidor HTTPS local (para probar cámara desde teléfonos en red local)
    const keyPath = process.env.SSL_KEY || path.join(__dirname, 'certs', 'key.pem');
    const certPath = process.env.SSL_CERT || path.join(__dirname, 'certs', 'cert.pem');
    if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
      try {
        const sslOpts = { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) };
        https.createServer(sslOpts, app).listen(HTTPS_PORT, '0.0.0.0', () => {
          console.log(`🔒 HTTPS local:  https://localhost:${HTTPS_PORT} (cámara habilitada en red)`);
        });
      } catch (sslErr) {
        console.warn('[HTTPS] No se pudo iniciar servidor HTTPS local:', sslErr.message);
      }
    }
  }
}

// Iniciar servidor si es el script principal
if (require.main === module) {
  startServer();
}

module.exports = app;
