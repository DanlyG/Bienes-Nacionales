/**
 * ==============================================================================
 * MIDDLEWARE DE AUTENTICACIÓN Y CONTROL DE ACCESO POR ROLES (auth.js)
 * ==============================================================================
 * Este middleware implementa la seguridad estricta del sistema:
 * 1. Verifica el token JWT firmado en las cookies HttpOnly ('token') o en
 *    la cabecera 'Authorization: Bearer <token>'.
 * 2. Valida la expiración estricta de 8 HORAS CONTINUAS (correspondiente a
 *    la jornada laboral).
 * 3. Control de Acceso Basado en Roles (RBAC):
 *    - 'trabajador': Operaciones de inventario y edición consciente.
 *    - 'administrador': Gestión de trabajadores, historial, import/export, desincorporación.
 *    - 'root': Superusuario oculto, auditoría de seguridad y restablecimiento de admin.
 *
 * REGLA DE PROTECCIÓN ESTRICTA:
 * Si un usuario con rol 'trabajador' intenta consumir endpoints protegidos de
 * 'administrador' o 'root', se rechaza inmediatamente con código HTTP 403 Forbidden.
 * Del mismo modo, un 'administrador' no puede acceder a las funciones de 'root'.
 */

const jwt = require('jsonwebtoken');
require('dotenv').config();

const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
if (!process.env.JWT_SECRET) {
  if (isProd) {
    throw new Error('[SECURITY] FATAL: JWT_SECRET debe estar configurado en variables de entorno en producción.');
  }
  console.warn('[SECURITY] Aviso: JWT_SECRET no definido en .env; usando clave temporal solo para desarrollo local.');
}

const JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');

/**
 * Middleware para verificar si la petición cuenta con sesión activa y válida
 */
function verificarAutenticacion(req, res, next) {
  // Buscar token en cookies HttpOnly, en encabezado Authorization o en query string (para descargas/impresiones directas)
  let token = null;
  if (req.cookies && req.cookies.token) {
    token = req.cookies.token;
  } else if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    token = req.headers.authorization.split(' ')[1];
  } else if (req.query && req.query.token) {
    token = req.query.token;
  }

  if (!token) {
    return res.status(401).json({
      error: 'No autenticado',
      mensaje: 'Debe iniciar sesión para acceder a este recurso.'
    });
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload; // Contiene { id, username, rol, nombre, cargo }
    next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({
        error: 'Sesión Expirada',
        mensaje: 'Su jornada laboral de 8 horas ha culminado. Por favor, vuelva a identificarse.'
      });
    }
    return res.status(401).json({
      error: 'Token Inválido',
      mensaje: 'Firma de autenticación inválida o alterada.'
    });
  }
}

/**
 * Generador de middleware que exige roles específicos.
 * @param  {...string} rolesPermitidos - Lista de roles autorizados (ej: 'administrador', 'root')
 */
function autorizarRoles(...rolesPermitidos) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        error: 'No autenticado',
        mensaje: 'Sesión no detectada.'
      });
    }

    if (!rolesPermitidos.includes(req.user.rol)) {
      return res.status(403).json({
        error: 'Acceso Prohibido (403 Forbidden)',
        mensaje: `El rol '${req.user.rol}' no tiene autorización para ejecutar esta acción. Se requiere: ${rolesPermitidos.join(', ')}.`
      });
    }

    next();
  };
}

module.exports = {
  verificarAutenticacion,
  autorizarRoles,
  JWT_SECRET
};
