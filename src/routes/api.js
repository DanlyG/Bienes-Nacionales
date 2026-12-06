/**
 * ==============================================================================
 * ENRUTADOR PRINCIPAL DE LA API REST (api.js)
 * ==============================================================================
 * Define todos los endpoints del backend con protección estricta de roles:
 * - Sesión y autenticación (login, ping de actividad, logout, perfil y usuarios).
 * - Inventario (búsqueda, filtros por responsable, áreas dinámicas, correlativo QR).
 * - Importación/Exportación Excel y Maestro de Plantillas Institucionales (Caracas).
 * - Desincorporación y reportes.
 * - Auditoría de movimientos (admin) y Auditoría de seguridad/sesiones (root).
 */

const express = require('express');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const router = express.Router();

// Limitador de intentos de inicio de sesión contra ataques de fuerza bruta
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutos
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Demasiados intentos',
    mensaje: 'Demasiados intentos de inicio de sesión. Por favor espere 15 minutos antes de volver a intentar.'
  }
});

// Middlewares de autenticación y roles
const { verificarAutenticacion, autorizarRoles } = require('../middleware/auth');

// Controladores
const authController = require('../controllers/authController');
const bienesController = require('../controllers/bienesController');
const excelController = require('../controllers/excelController');
const desincorporarController = require('../controllers/desincorporarController');
const statsController = require('../controllers/statsController');
const auditController = require('../controllers/auditController');
const sudebipController = require('../controllers/sudebipController');
const qrController = require('../controllers/qrController');

// Multer para procesar archivos Excel en memoria
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 30 * 1024 * 1024 }
});

// Middleware seguro para capturar errores de subida de archivo y devolver siempre JSON
function uploadSeguro(campo) {
  return (req, res, next) => {
    upload.single(campo)(req, res, (err) => {
      if (err) {
        console.error('[UPLOAD ERROR]', err);
        if (err instanceof multer.MulterError) {
          return res.status(400).json({
            error: `Error al procesar archivo (${err.code}): ${err.message}`
          });
        }
        return res.status(400).json({
          error: err.message || 'Error al recibir el archivo adjunto.'
        });
      }
      next();
    });
  };
}

// ==============================================================================
// 1. RUTAS DE AUTENTICACIÓN Y SESIÓN
// ==============================================================================
router.post('/auth/login', loginLimiter, authController.login);
router.post('/auth/logout', authController.logout);
router.post('/auth/ping', verificarAutenticacion, authController.registrarPingActividad);

router.get('/auth/perfil', verificarAutenticacion, authController.getPerfil);
router.put('/auth/perfil', verificarAutenticacion, authController.actualizarPerfil);

// Gestión de usuarios (Administrador y Root)
router.get('/auth/usuarios', verificarAutenticacion, autorizarRoles('administrador', 'root'), authController.listarUsuarios);
router.post('/auth/usuarios', verificarAutenticacion, autorizarRoles('administrador', 'root'), authController.crearUsuario);
router.put('/auth/usuarios/:id', verificarAutenticacion, autorizarRoles('administrador', 'root'), authController.actualizarUsuario);
router.delete('/auth/usuarios/:id', verificarAutenticacion, autorizarRoles('administrador', 'root'), authController.eliminarUsuario);
router.post('/auth/restablecer-password', verificarAutenticacion, autorizarRoles('administrador', 'root'), authController.restablecerPassword);

// ==============================================================================
// 2. RUTAS DEL DASHBOARD Y MÉTRICAS
// ==============================================================================
router.get('/dashboard/resumen', verificarAutenticacion, statsController.obtenerResumenDashboard);

// ==============================================================================
// 3. RUTAS DE BIENES E INVENTARIO
// ==============================================================================
router.get('/bienes', verificarAutenticacion, bienesController.listarBienes);
router.get('/bienes/buscar', verificarAutenticacion, bienesController.buscarPorCodigo);
router.get('/bienes/responsables', verificarAutenticacion, bienesController.listarResponsables);
router.post('/bienes/responsables', verificarAutenticacion, bienesController.crearResponsable);
router.put('/bienes/responsables/unificar', verificarAutenticacion, autorizarRoles('administrador', 'root'), bienesController.unificarResponsable);
router.post('/bienes/responsables/unificar', verificarAutenticacion, autorizarRoles('administrador', 'root'), bienesController.unificarResponsable);
router.get('/bienes/areas', verificarAutenticacion, bienesController.listarAreas);
router.post('/bienes/areas', verificarAutenticacion, bienesController.crearArea);
router.put('/bienes/areas/:nombreActual', verificarAutenticacion, autorizarRoles('administrador', 'root'), bienesController.actualizarArea);
router.delete('/bienes/areas/:nombre', verificarAutenticacion, autorizarRoles('administrador', 'root'), bienesController.eliminarArea);
router.get('/bienes/siguiente-qr', verificarAutenticacion, bienesController.obtenerSiguienteQr);
router.get('/bienes/:id', verificarAutenticacion, bienesController.obtenerBienPorId);
router.post('/bienes', verificarAutenticacion, bienesController.crearBien);
router.put('/bienes/:id', verificarAutenticacion, bienesController.actualizarBien);
router.post('/bienes/asignar-qr', verificarAutenticacion, bienesController.asignarQr);
router.post('/bienes/traslado-lote', verificarAutenticacion, autorizarRoles('administrador', 'root'), bienesController.trasladarLote);

// ==============================================================================
// 3.1 GESTIÓN Y GENERADOR DE CÓDIGOS QR GENÉRICOS (Lotes e Impresión 2.5x2.5 cm)
// ==============================================================================
router.get('/qr/estado', verificarAutenticacion, qrController.obtenerEstadoYProximo);
router.post('/qr/generar', verificarAutenticacion, qrController.generarLote);
router.get('/qr/listar', verificarAutenticacion, qrController.listarQr);
router.get('/qr/consultar', verificarAutenticacion, qrController.consultarQrParaReimpresion);
router.post('/qr/vincular', verificarAutenticacion, qrController.vincularQr);
router.post('/qr/eliminar', verificarAutenticacion, qrController.eliminarQr);
router.get('/qr/imprimir-hoja', verificarAutenticacion, qrController.generarHojaImpresion);

// ==============================================================================
// 4. RUTAS DE EXCEL Y GESTIÓN DUAL DE PLANTILLAS INSTITUCIONALES (Admin y Root)
// ==============================================================================
router.get('/excel/precheck', verificarAutenticacion, autorizarRoles('administrador', 'root'), excelController.precheckImportacion);
router.post('/excel/importar', verificarAutenticacion, autorizarRoles('administrador', 'root'), uploadSeguro('archivo'), excelController.importarExcel);
// Alias de importación directa
router.post('/importar', verificarAutenticacion, autorizarRoles('administrador', 'root'), uploadSeguro('archivo'), excelController.importarExcel);
router.post('/importar/excel', verificarAutenticacion, autorizarRoles('administrador', 'root'), uploadSeguro('archivo'), excelController.importarExcel);

// Plantillas Duales (Operativos e Inoperativos)
router.post('/excel/plantilla/operativos', verificarAutenticacion, autorizarRoles('administrador', 'root'), uploadSeguro('plantilla'), excelController.cargarPlantillaOperativos);
router.post('/excel/plantilla/inoperativos', verificarAutenticacion, autorizarRoles('administrador', 'root'), uploadSeguro('plantilla'), excelController.cargarPlantillaInoperativos);
router.post('/excel/plantillas/operativos', verificarAutenticacion, autorizarRoles('administrador', 'root'), uploadSeguro('plantilla'), excelController.cargarPlantillaOperativos);
router.post('/excel/plantillas/inoperativos', verificarAutenticacion, autorizarRoles('administrador', 'root'), uploadSeguro('plantilla'), excelController.cargarPlantillaInoperativos);
router.get('/excel/plantillas', verificarAutenticacion, autorizarRoles('administrador', 'root'), excelController.obtenerPlantillas);

// Alias directos bajo /plantillas/*
router.post('/plantillas/operativos', verificarAutenticacion, autorizarRoles('administrador', 'root'), uploadSeguro('plantilla'), excelController.cargarPlantillaOperativos);
router.post('/plantillas/inoperativos', verificarAutenticacion, autorizarRoles('administrador', 'root'), uploadSeguro('plantilla'), excelController.cargarPlantillaInoperativos);
router.get('/plantillas', verificarAutenticacion, autorizarRoles('administrador', 'root'), excelController.obtenerPlantillas);

// Compatibilidad hacia atrás con endpoints anteriores
router.post('/excel/plantilla-institucional', verificarAutenticacion, autorizarRoles('administrador', 'root'), uploadSeguro('plantilla'), excelController.cargarPlantillaInstitucional);
router.get('/excel/plantilla-institucional', verificarAutenticacion, autorizarRoles('administrador', 'root'), excelController.obtenerPlantillaActiva);
router.post('/plantillas/institucional', verificarAutenticacion, autorizarRoles('administrador', 'root'), uploadSeguro('plantilla'), excelController.cargarPlantillaInstitucional);
router.get('/plantillas/institucional', verificarAutenticacion, autorizarRoles('administrador', 'root'), excelController.obtenerPlantillaActiva);
router.post('/plantilla/institucional', verificarAutenticacion, autorizarRoles('administrador', 'root'), uploadSeguro('plantilla'), excelController.cargarPlantillaInstitucional);
router.get('/plantilla/institucional', verificarAutenticacion, autorizarRoles('administrador', 'root'), excelController.obtenerPlantillaActiva);

// Exportación Oficial Formato Caracas
router.get('/excel/exportar/todos', verificarAutenticacion, autorizarRoles('administrador', 'root'), excelController.exportarTodos);
router.get('/excel/exportar/operativos', verificarAutenticacion, autorizarRoles('administrador', 'root'), excelController.exportarOperativos);
router.get('/excel/exportar/inoperativos', verificarAutenticacion, autorizarRoles('administrador', 'root'), excelController.exportarInoperativos);
router.get('/exportar/todos', verificarAutenticacion, autorizarRoles('administrador', 'root'), excelController.exportarTodos);
router.get('/exportar/operativos', verificarAutenticacion, autorizarRoles('administrador', 'root'), excelController.exportarOperativos);
router.get('/exportar/inoperativos', verificarAutenticacion, autorizarRoles('administrador', 'root'), excelController.exportarInoperativos);

// Maestro de Plantillas Institucionales (Caracas)
router.get('/excel/maestro-plantilla/:tipo', verificarAutenticacion, autorizarRoles('administrador', 'root'), excelController.obtenerMaestroPlantilla);
router.put('/excel/maestro-plantilla/:tipo', verificarAutenticacion, autorizarRoles('administrador', 'root'), excelController.actualizarMaestroPlantilla);
router.post('/excel/maestro-plantilla/logo/:posicion', verificarAutenticacion, autorizarRoles('administrador', 'root'), uploadSeguro('logo'), excelController.subirLogoMaestroPlantilla);
router.get('/maestro-plantilla/:tipo', verificarAutenticacion, autorizarRoles('administrador', 'root'), excelController.obtenerMaestroPlantilla);
router.put('/maestro-plantilla/:tipo', verificarAutenticacion, autorizarRoles('administrador', 'root'), excelController.actualizarMaestroPlantilla);
router.post('/maestro-plantilla/logo/:posicion', verificarAutenticacion, autorizarRoles('administrador', 'root'), uploadSeguro('logo'), excelController.subirLogoMaestroPlantilla);

// ==============================================================================
// 5. RUTAS DE DESINCORPORACIÓN (Admin y Root)
// ==============================================================================
router.get('/desincorporar/buscar', verificarAutenticacion, autorizarRoles('administrador', 'root'), desincorporarController.buscarParaDesincorporar);
router.post('/desincorporar/ejecutar', verificarAutenticacion, autorizarRoles('administrador', 'root'), desincorporarController.ejecutarDesincorporacion);
router.get('/desincorporar/informe', verificarAutenticacion, autorizarRoles('administrador', 'root'), desincorporarController.listarInformeDesincorporaciones);
router.get('/desincorporar/informe/excel', verificarAutenticacion, autorizarRoles('administrador', 'root'), desincorporarController.exportarInformeExcel);

// ==============================================================================
// 6. RUTAS DE HISTORIAL Y AUDITORÍA
// ==============================================================================
router.get('/auditoria/historial-bienes', verificarAutenticacion, autorizarRoles('administrador', 'root'), auditController.listarHistorialBienes);
router.get('/auditoria/sistema', verificarAutenticacion, autorizarRoles('root'), auditController.listarAuditoriaSistema);
router.get('/auditoria/sesiones', verificarAutenticacion, autorizarRoles('root'), authController.listarSesionesActividad);

// ==============================================================================
// 7. CATÁLOGO DE CLASIFICACIÓN (LECTURA + GESTIÓN DINÁMICA PDF/MANUAL)
// ==============================================================================
router.get('/catalogo/sudebip', verificarAutenticacion, sudebipController.listarCatalogo);
router.get('/catalogo/resumen', verificarAutenticacion, autorizarRoles('administrador', 'root'), sudebipController.obtenerResumenCatalogo);
router.post('/catalogo/previsualizar-pdf', verificarAutenticacion, autorizarRoles('administrador', 'root'), uploadSeguro('archivo'), sudebipController.previsualizarCatalogoPdf);
router.post('/catalogo/confirmar-pdf', verificarAutenticacion, autorizarRoles('administrador', 'root'), sudebipController.confirmarImportacionCatalogo);
router.post('/catalogo/importar-pdf', verificarAutenticacion, autorizarRoles('administrador', 'root'), uploadSeguro('archivo'), sudebipController.importarCatalogoPdf);
router.post('/catalogo/manual', verificarAutenticacion, autorizarRoles('administrador', 'root'), sudebipController.agregarManualCatalogo);

module.exports = router;
