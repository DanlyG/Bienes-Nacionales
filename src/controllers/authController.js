/**
 * ==============================================================================
 * CONTROLADOR DE AUTENTICACIÓN Y USUARIOS (authController.js)
 * ==============================================================================
 * Gestiona el ciclo de vida de usuarios y sesiones:
 * - Login con verificación de pestaña/rol ('trabajador' vs 'administrador').
 * - Mensajes de error claros y diferenciados: "Usuario inválido" vs "Contraseña inválida".
 * - Soporte para superusuario 'root' 100% oculto en UI (entra por pestaña Administrador).
 * - Permite a los Administradores crear otros Administradores y Trabajadores.
 * - Soporte para foto de perfil opcional en la creación de usuarios.
 * - Registro de actividad de sesión para inspección exclusiva de Root.
 * - Exclusión absoluta de Root en las listas de usuarios vistas por Administradores.
 */

const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { db } = require('../../database/db');
const { JWT_SECRET } = require('../middleware/auth');

function validarFotoPerfil(foto) {
  if (!foto) return true;
  if (typeof foto !== 'string' || foto.length > 2 * 1024 * 1024) return false;
  if (foto.startsWith('/img/')) return !foto.includes('..');
  return /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(foto);
}

/**
 * Iniciar Sesión con selector de rol en UI
 */
async function login(req, res) {
  try {
    const { username, password, tabRol } = req.body;

    if (!username || !password) {
      return res.status(400).json({ error: 'Faltan campos obligatorios', mensaje: 'Debe ingresar su usuario y contraseña.' });
    }

    // Buscar usuario en base de datos
    const user = await db.get('SELECT * FROM usuarios WHERE username = ?', [username.trim()]);
    const match = user ? await bcrypt.compare(password, user.password) : false;
    if (!user || !match) {
      return res.status(401).json({
        error: 'Credenciales inválidas',
        mensaje: 'Usuario o contraseña incorrectos. Verifique e intente nuevamente.'
      });
    }

    // REGLA DE PESTAÑA DE LOGIN:
    // 1. Si seleccionó 'Trabajador', solo usuarios con rol 'trabajador' pueden ingresar.
    // 2. Si seleccionó 'Administrador', pueden ingresar usuarios 'administrador' O 'root' (Superusuario oculto).
    if (tabRol === 'trabajador' && user.rol !== 'trabajador') {
      return res.status(403).json({
        error: 'Pestaña incorrecta',
        mensaje: 'Esta cuenta cuenta con privilegios superiores. Debe iniciar sesión en la pestaña Administrador.'
      });
    }

    if (tabRol === 'administrador' && user.rol === 'trabajador') {
      return res.status(403).json({
        error: 'Pestaña incorrecta',
        mensaje: 'Su cuenta tiene rol de Trabajador. Por favor ingrese en la pestaña Trabajador.'
      });
    }

    // Generar JWT con expiración estricta de 8 horas (jornada laboral)
    const token = jwt.sign(
      {
        id: user.id,
        username: user.username,
        nombre: user.nombre,
        rol: user.rol,
        cargo: user.cargo
      },
      JWT_SECRET,
      { expiresIn: '8h' }
    );

    // Configurar cookie HttpOnly
    const isHttps = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL) || req.secure || req.headers['x-forwarded-proto'] === 'https';
    res.cookie('token', token, {
      httpOnly: true,
      secure: isHttps,
      sameSite: 'lax',
      maxAge: 8 * 60 * 60 * 1000
    });

    const ip = req.ip || req.connection.remoteAddress || '127.0.0.1';
    const fechaDia = new Date().toISOString().split('T')[0];

    // Registrar en auditoría del sistema
    await db.run(
      `INSERT INTO auditoria_sistema (tipo_evento, descripcion, usuario_id, usuario_nombre, usuario_rol, ip)
       VALUES ('LOGIN', ?, ?, ?, ?, ?)`,
      [`Inicio de sesión exitoso bajo rol [${user.rol}]`, user.id, user.nombre, user.rol, ip]
    );

    // Registrar o actualizar sesión de actividad (para control de horas visto por root)
    const sesionHoy = await db.get(
      'SELECT id, minutos_activo FROM sesiones_actividad WHERE usuario_id = ? AND fecha_dia = ?',
      [user.id, fechaDia]
    );

    if (sesionHoy) {
      await db.run(
        'UPDATE sesiones_actividad SET ultimo_ping = CURRENT_TIMESTAMP, ip = ? WHERE id = ?',
        [ip, sesionHoy.id]
      );
    } else {
      await db.run(
        `INSERT INTO sesiones_actividad (usuario_id, usuario_nombre, usuario_rol, fecha_dia, ip, minutos_activo)
         VALUES (?, ?, ?, ?, ?, 0)`,
        [user.id, user.nombre, user.rol, fechaDia, ip]
      );
    }

    return res.json({
      mensaje: 'Autenticación exitosa',
      token,
      user: {
        id: user.id,
        username: user.username,
        nombre: user.nombre,
        rol: user.rol,
        cargo: user.cargo,
        foto_perfil: user.foto_perfil || null
      }
    });
  } catch (error) {
    console.error('Error en login:', error);
    return res.status(500).json({ error: 'Error interno en el proceso de autenticación.' });
  }
}

/**
 * Ping periódico para registrar tiempo de actividad (sin reloj visible al usuario)
 */
async function registrarPingActividad(req, res) {
  try {
    if (!req.user) return res.status(401).json({ error: 'No autenticado' });

    const fechaDia = new Date().toISOString().split('T')[0];
    const sesion = await db.get(
      'SELECT id, minutos_activo FROM sesiones_actividad WHERE usuario_id = ? AND fecha_dia = ?',
      [req.user.id, fechaDia]
    );

    if (sesion) {
      // Incrementar 1 minuto de actividad
      await db.run(
        `UPDATE sesiones_actividad
         SET ultimo_ping = CURRENT_TIMESTAMP, minutos_activo = minutos_activo + 1
         WHERE id = ?`,
        [sesion.id]
      );
    } else {
      await db.run(
        `INSERT INTO sesiones_actividad (usuario_id, usuario_nombre, usuario_rol, fecha_dia, ip, minutos_activo)
         VALUES (?, ?, ?, ?, ?, 1)`,
        [req.user.id, req.user.nombre, req.user.rol, fechaDia, req.ip || '127.0.0.1']
      );
    }

    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

/**
 * Cerrar sesión
 */
function logout(req, res) {
  res.clearCookie('token');
  return res.json({ mensaje: 'Sesión cerrada correctamente.' });
}

/**
 * Obtener perfil del usuario actual
 */
async function getPerfil(req, res) {
  try {
    const user = await db.get(
      'SELECT id, username, nombre, rol, cargo, foto_perfil, creado_en FROM usuarios WHERE id = ?',
      [req.user.id]
    );
    if (!user) return res.status(404).json({ error: 'Usuario no encontrado.' });
    return res.json(user);
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}

/**
 * Actualizar foto de perfil, datos personales o contraseña propia
 */
async function actualizarPerfil(req, res) {
  try {
    const { foto_perfil, password_actual, nueva_password, nombre, username } = req.body;
    const userId = req.user.id;

    if (foto_perfil !== undefined) {
      if (!validarFotoPerfil(foto_perfil)) {
        return res.status(400).json({ error: 'Formato de foto de perfil inválido (solo PNG, JPG o WEBP hasta 2MB).' });
      }
      await db.run(
        'UPDATE usuarios SET foto_perfil = ?, actualizado_en = CURRENT_TIMESTAMP WHERE id = ?',
        [foto_perfil || null, userId]
      );
    }

    if (nombre && nombre.trim() !== '') {
      await db.run(
        'UPDATE usuarios SET nombre = ?, actualizado_en = CURRENT_TIMESTAMP WHERE id = ?',
        [nombre.trim(), userId]
      );
    }

    if (username && username.trim() !== '') {
      const cleanUser = username.trim().toLowerCase();
      const existe = await db.get('SELECT id FROM usuarios WHERE username = ? AND id != ?', [cleanUser, userId]);
      if (existe) {
        return res.status(400).json({ error: `El nombre de usuario '${cleanUser}' ya está en uso.` });
      }
      await db.run(
        'UPDATE usuarios SET username = ?, actualizado_en = CURRENT_TIMESTAMP WHERE id = ?',
        [cleanUser, userId]
      );
    }

    if (nueva_password) {
      if (!password_actual) {
        return res.status(400).json({ error: 'Debe ingresar la contraseña actual para verificar su identidad.' });
      }

      const currentUser = await db.get('SELECT password FROM usuarios WHERE id = ?', [userId]);
      const match = await bcrypt.compare(password_actual, currentUser.password);
      if (!match) {
        return res.status(400).json({ error: 'La contraseña actual ingresada es incorrecta.' });
      }

      if (nueva_password.length < 6) {
        return res.status(400).json({ error: 'La nueva contraseña debe tener al menos 6 caracteres.' });
      }

      const hashNuevo = await bcrypt.hash(nueva_password, 10);
      await db.run(
        'UPDATE usuarios SET password = ?, actualizado_en = CURRENT_TIMESTAMP WHERE id = ?',
        [hashNuevo, userId]
      );

      await db.run(
        `INSERT INTO auditoria_sistema (tipo_evento, descripcion, usuario_id, usuario_nombre, usuario_rol, ip)
         VALUES ('RESTABLECER_PASSWORD', 'El usuario actualizó su propia contraseña de acceso', ?, ?, ?, ?)`,
        [userId, req.user.nombre, req.user.rol, req.ip || '127.0.0.1']
      );
    }

    const usuarioActualizado = await db.get('SELECT id, username, nombre, rol, cargo, foto_perfil FROM usuarios WHERE id = ?', [userId]);

    return res.json({
      mensaje: 'Perfil actualizado con éxito.',
      user: usuarioActualizado
    });
  } catch (error) {
    return res.status(500).json({ error: 'Error al actualizar perfil: ' + error.message });
  }
}

/**
 * Listar usuarios gestionables
 * REGLAS DE PRIVACIDAD:
 * - Si es 'administrador': Ve usuarios 'administrador' y 'trabajador'.
 *   INVISIBILIDAD ABSOLUTA: Root NUNCA aparece listado ni mencionado.
 * - Si es 'root': Ve todos los usuarios del sistema.
 */
async function listarUsuarios(req, res) {
  try {
    let query = '';

    if (req.user.rol === 'administrador') {
      // Excluye absolutamente a root
      query = `
        SELECT id, username, nombre, rol, cargo, foto_perfil, creado_en
        FROM usuarios
        WHERE rol != 'root'
        ORDER BY CASE WHEN rol = 'administrador' THEN 1 ELSE 2 END, nombre ASC
      `;
    } else if (req.user.rol === 'root') {
      query = `
        SELECT id, username, nombre, rol, cargo, foto_perfil, creado_en
        FROM usuarios
        ORDER BY id ASC
      `;
    } else {
      return res.status(403).json({ error: 'No autorizado para ver la lista de usuarios.' });
    }

    const rows = await db.query(query);
    return res.json(rows);
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}

/**
 * Crear nuevo usuario
 * - Administrador puede crear tanto 'trabajador' como otros 'administrador'.
 * - Root puede crear 'administrador' y 'trabajador'.
 * - Soporte para foto de perfil opcional.
 */
async function crearUsuario(req, res) {
  try {
    const { username, password, nombre, rol, cargo, foto_perfil } = req.body;

    if (!username || !password || !nombre || !rol) {
      return res.status(400).json({ error: 'Todos los campos marcados con (*) son obligatorios.' });
    }

    // Regla de jerarquía: Nadie puede crear otro 'root'
    if (rol === 'root') {
      return res.status(403).json({ error: 'No está permitido crear usuarios con rol root.' });
    }

    // Los administradores pueden crear 'trabajador' y 'administrador'
    if (req.user.rol === 'administrador' && rol !== 'trabajador' && rol !== 'administrador') {
      return res.status(403).json({ error: 'Rol no válido para creación por administrador.' });
    }

    const cleanUsername = username.trim().toLowerCase();
    const existe = await db.get('SELECT id FROM usuarios WHERE username = ?', [cleanUsername]);
    if (existe) {
      return res.status(400).json({ error: `El nombre de usuario '${cleanUsername}' ya está en uso.` });
    }

    if (!validarFotoPerfil(foto_perfil)) {
      return res.status(400).json({ error: 'Formato de foto de perfil inválido (solo PNG, JPG o WEBP hasta 2MB).' });
    }

    const hash = await bcrypt.hash(password, 10);
    const result = await db.run(
      `INSERT INTO usuarios (username, password, nombre, rol, cargo, foto_perfil)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [cleanUsername, hash, nombre.trim(), rol, cargo ? cargo.trim() : 'Funcionario', foto_perfil || null]
    );

    // Auditoría
    await db.run(
      `INSERT INTO auditoria_sistema (tipo_evento, descripcion, usuario_id, usuario_nombre, usuario_rol, ip)
       VALUES ('CREAR_USUARIO', ?, ?, ?, ?, ?)`,
      [`Creación de usuario [${cleanUsername}] con rol [${rol}]`, req.user.id, req.user.nombre, req.user.rol, req.ip || '127.0.0.1']
    );

    return res.status(201).json({
      mensaje: `Usuario '${nombre.trim()}' creado exitosamente con rol ${rol}.`,
      usuarioId: result.lastInsertRowid
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}

/**
 * Restablecer contraseña de un usuario
 */
async function restablecerPassword(req, res) {
  try {
    const { targetUserId, nuevaPassword } = req.body;

    if (!targetUserId || !nuevaPassword || nuevaPassword.length < 6) {
      return res.status(400).json({ error: 'La nueva contraseña debe tener al menos 6 caracteres.' });
    }

    const targetUser = await db.get('SELECT id, username, rol, nombre FROM usuarios WHERE id = ?', [targetUserId]);
    if (!targetUser) {
      return res.status(404).json({ error: 'Usuario no encontrado.' });
    }

    // Un administrador NO puede tocar a root
    if (req.user.rol === 'administrador' && targetUser.rol === 'root') {
      return res.status(403).json({ error: 'Acceso Denegado' });
    }

    const hash = await bcrypt.hash(nuevaPassword, 10);
    await db.run(
      'UPDATE usuarios SET password = ?, actualizado_en = CURRENT_TIMESTAMP WHERE id = ?',
      [hash, targetUserId]
    );

    await db.run(
      `INSERT INTO auditoria_sistema (tipo_evento, descripcion, usuario_id, usuario_nombre, usuario_rol, ip)
       VALUES ('RESTABLECER_PASSWORD', ?, ?, ?, ?, ?)`,
      [
        `Restablecimiento de contraseña para el usuario [${targetUser.username}] (${targetUser.rol})`,
        req.user.id,
        req.user.nombre,
        req.user.rol,
        req.ip || '127.0.0.1'
      ]
    );

    return res.json({
      mensaje: `Contraseña de '${targetUser.nombre}' restablecida satisfactoriamente.`
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}

/**
 * Modificar datos de un usuario existente (Ícono de lápiz / Editar)
 */
async function actualizarUsuario(req, res) {
  try {
    const { id } = req.params;
    const { username, nombre, rol, cargo, foto_perfil } = req.body;

    const targetUser = await db.get('SELECT * FROM usuarios WHERE id = ?', [id]);
    if (!targetUser) {
      return res.status(404).json({ error: 'Usuario no encontrado.' });
    }

    // Regla de jerarquía: Un administrador nunca puede editar ni ver a root
    if (req.user.rol === 'administrador' && targetUser.rol === 'root') {
      return res.status(403).json({ error: 'Acceso Denegado' });
    }

    // Un administrador no puede ascender a nadie a root
    if (rol === 'root' && req.user.rol !== 'root') {
      return res.status(403).json({ error: 'No está autorizado para asignar el rol root.' });
    }

    // Si cambia de username, verificar que no esté ocupado
    if (username && username.trim().toLowerCase() !== targetUser.username.toLowerCase()) {
      const existeOtro = await db.get('SELECT id FROM usuarios WHERE username = ? AND id != ?', [username.trim().toLowerCase(), id]);
      if (existeOtro) {
        return res.status(400).json({ error: `El nombre de usuario '${username.trim()}' ya está en uso.` });
      }
    }

    if (foto_perfil !== undefined && !validarFotoPerfil(foto_perfil)) {
      return res.status(400).json({ error: 'Formato de foto de perfil inválido (solo PNG, JPG o WEBP hasta 2MB).' });
    }

    const nuevoUsername = username ? username.trim().toLowerCase() : targetUser.username;
    const nuevoNombre = nombre ? nombre.trim() : targetUser.nombre;
    const nuevoRol = rol || targetUser.rol;
    const nuevoCargo = cargo !== undefined ? cargo.trim() : targetUser.cargo;
    const nuevaFoto = foto_perfil !== undefined ? (foto_perfil || null) : targetUser.foto_perfil;

    await db.run(
      `UPDATE usuarios SET
        username = ?, nombre = ?, rol = ?, cargo = ?, foto_perfil = ?, actualizado_en = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [nuevoUsername, nuevoNombre, nuevoRol, nuevoCargo, nuevaFoto, id]
    );

    await db.run(
      `INSERT INTO auditoria_sistema (tipo_evento, descripcion, usuario_id, usuario_nombre, usuario_rol, ip)
       VALUES ('CREAR_USUARIO', ?, ?, ?, ?, ?)`,
      [
        `[Actualización de Usuario] Modificación de [${nuevoUsername}] (${nuevoRol}) - Nombre: ${nuevoNombre}`,
        req.user.id,
        req.user.nombre,
        req.user.rol,
        req.ip || '127.0.0.1'
      ]
    );

    return res.json({
      mensaje: `Usuario '${nuevoNombre}' actualizado exitosamente.`,
      usuario: { id, username: nuevoUsername, nombre: nuevoNombre, rol: nuevoRol, cargo: nuevoCargo }
    });
  } catch (error) {
    return res.status(500).json({ error: 'Error al actualizar usuario: ' + error.message });
  }
}

/**
 * Eliminar usuario del sistema (Ícono de papelera / Eliminar)
 * - Prohibido auto-eliminarse: Un usuario no puede eliminar su propia cuenta.
 * - Administrador no puede eliminar a root.
 */
async function eliminarUsuario(req, res) {
  try {
    const { id } = req.params;
    const targetUserId = parseInt(id, 10);

    if (targetUserId === req.user.id) {
      return res.status(400).json({
        error: 'Acción prohibida',
        mensaje: 'No puede eliminar su propia cuenta de usuario.'
      });
    }

    const targetUser = await db.get('SELECT * FROM usuarios WHERE id = ?', [targetUserId]);
    if (!targetUser) {
      return res.status(404).json({ error: 'Usuario no encontrado.' });
    }

    if (req.user.rol === 'administrador' && targetUser.rol === 'root') {
      return res.status(403).json({ error: 'Acceso Denegado' });
    }

    await db.run('DELETE FROM usuarios WHERE id = ?', [targetUserId]);

    await db.run(
      `INSERT INTO auditoria_sistema (tipo_evento, descripcion, usuario_id, usuario_nombre, usuario_rol, ip)
       VALUES ('ELIMINAR_USUARIO', ?, ?, ?, ?, ?)`,
      [
        `Eliminación del usuario [${targetUser.username}] (${targetUser.rol}) - Nombre: ${targetUser.nombre}`,
        req.user.id,
        req.user.nombre,
        req.user.rol,
        req.ip || '127.0.0.1'
      ]
    );

    return res.json({
      mensaje: `Usuario '${targetUser.nombre}' (${targetUser.username}) eliminado correctamente del sistema.`
    });
  } catch (error) {
    return res.status(500).json({ error: 'Error al eliminar usuario: ' + error.message });
  }
}

/**
 * Listar informe de tiempo activo por usuario (Exclusivo para Root)
 */
async function listarSesionesActividad(req, res) {
  try {
    if (req.user.rol !== 'root') {
      return res.status(403).json({ error: 'Exclusivo para superusuario root.' });
    }

    const filas = await db.query(`
      SELECT
        s.fecha_dia,
        s.usuario_nombre,
        s.usuario_rol,
        s.minutos_activo,
        ROUND(s.minutos_activo / 60.0, 1) as horas_activo,
        s.inicio_sesion,
        s.ultimo_ping,
        s.ip
      FROM sesiones_actividad s
      ORDER BY s.fecha_dia DESC, s.minutos_activo DESC
      LIMIT 100
    `);

    return res.json(filas);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

module.exports = {
  login,
  registrarPingActividad,
  logout,
  getPerfil,
  actualizarPerfil,
  listarUsuarios,
  crearUsuario,
  actualizarUsuario,
  eliminarUsuario,
  restablecerPassword,
  listarSesionesActividad
};
