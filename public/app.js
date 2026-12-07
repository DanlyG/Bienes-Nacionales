/**
 * ==============================================================================
 * CLIENTE JAVASCRIPT MODULAR Y CONTROLADOR DE UI/UX (app.js)
 * ==============================================================================
 * Actualizaciones y mejoras:
 * 1. Modales estéticos integrados (éxito, error y confirmación; sin alert/confirm/prompt nativos).
 * 2. Modal estilizado en "Buscar Bien" con opción de ingresar número o escanear QR.
 * 3. Botón "Asociar con otro bien" con autorelleno de datos para periféricos.
 * 4. Áreas dinámicas con opción "+ Añadir nueva" persistente en base de datos.
 * 5. Generador de QR consecutivo autoincremental sincronizado con la BD (sin duplicados).
 * 6. Filtro adicional por Responsable ("Sin responsable asignado" + lista dinámica).
 * 7. Limpieza estricta de credenciales en login al cerrar sesión.
 * 8. Invisibilidad total del superusuario root y sus paneles para el Administrador.
 * 9. Registro de tiempo de sesión en segundo plano para auditoría root (sin reloj público).
 * 10. Cintillo visual destacado al activar el modo de edición de un bien.
 * 11. Eliminación de siglas "SUDEBIP" en toda la interfaz (reemplazado por "Clasificación").
 * 12. Gestión de Plantilla Institucional Maestra (Formato Caracas) para exportación oficial.
 */

// ==============================================================================
// ESTADO GLOBAL DE LA APLICACIÓN
// ==============================================================================
const state = {
  usuario: null,                 // Datos del usuario autenticado
  token: null,                   // Token JWT en memoria
  loginTab: 'trabajador',        // Pestaña activa en login: 'trabajador' o 'administrador'
  vistaActual: 'dashboard',      // Vista activa
  horaInicioJornada: null,       // Timestamp de inicio para control de 8h
  timerPingInterval: null,       // Intervalo de ping de actividad para root
  escanerCamara: null,           // Instancia de Html5Qrcode
  camaraActiva: false,           // Estado de la cámara QR
  bienesCache: [],               // Lista de bienes cargados en memoria
  catalogoClasificacion: [],     // Catálogo de clasificación con códigos y descripciones
  areasRegistradas: [],          // Áreas dinámicas cargadas
  areasTocadas: {},              // Estado de primer toque para tarjetas de área
  filtroAlertasActivo: false,    // Filtro de solo inconsistencias
  bienSeleccionado: null,        // Bien cargado en el modal de detalle
  contextoAsociar: 'nuevo',      // Contexto de asociación: 'nuevo' o 'edit'
  callbackConfirmacion: null     // Callback activo para el modal de confirmación estética
};

const DURACION_JORNADA_MS = 8 * 60 * 60 * 1000;

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ==============================================================================
// 1. SISTEMA DE MODALES ESTÉTICOS (ÉXITO, ERROR Y CONFIRMACIÓN)
// ==============================================================================
function mostrarExito(titulo, mensaje) {
  document.getElementById('exito-titulo').textContent = titulo || 'Operación Exitosa';
  document.getElementById('exito-mensaje').textContent = mensaje || 'Acción completada satisfactoriamente.';
  document.getElementById('modal-alerta-exito').classList.remove('hidden');
}

function cerrarAlertaExito() {
  document.getElementById('modal-alerta-exito').classList.add('hidden');
}

function mostrarError(titulo, mensaje) {
  document.getElementById('error-titulo').textContent = titulo || 'Ha ocurrido un error';
  document.getElementById('error-mensaje').textContent = mensaje || 'No se pudo completar la operación.';
  document.getElementById('modal-alerta-error').classList.remove('hidden');
}

function cerrarAlertaError() {
  document.getElementById('modal-alerta-error').classList.add('hidden');
}

function mostrarConfirmacion(titulo, mensaje, onConfirm, textoBoton = 'Confirmar', esPeligroso = false) {
  return new Promise((resolve) => {
    document.getElementById('confirm-titulo').textContent = titulo || '¿Desea Continuar?';
    document.getElementById('confirm-mensaje').textContent = mensaje || 'Esta acción requiere confirmación.';
    const btnAccion = document.getElementById('btn-confirm-accion');
    if (btnAccion) {
      btnAccion.textContent = textoBoton;
      if (esPeligroso) {
        btnAccion.className = 'flex-1 py-2.5 px-4 bg-red-600 hover:bg-red-700 text-white font-bold text-xs rounded-xl shadow-md transition';
      } else {
        btnAccion.className = 'flex-1 py-2.5 px-4 bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs rounded-xl shadow-md transition';
      }
    }
    state.callbackConfirmacion = (confirmado) => {
      if (confirmado && typeof onConfirm === 'function') {
        onConfirm();
      }
      resolve(confirmado);
    };
    document.getElementById('modal-confirmacion').classList.remove('hidden');
  });
}

function cerrarConfirmacion(confirmado) {
  document.getElementById('modal-confirmacion').classList.add('hidden');
  if (typeof state.callbackConfirmacion === 'function') {
    state.callbackConfirmacion(confirmado);
  }
  state.callbackConfirmacion = null;
}

/**
 * Muestra una notificación flotante (toast) con estética clara institucional
 */
function mostrarNotificacionFlotante(mensaje, tipo = 'info') {
  let contenedor = document.getElementById('toast-flotante-container');
  if (!contenedor) {
    contenedor = document.createElement('div');
    contenedor.id = 'toast-flotante-container';
    contenedor.className = 'fixed top-4 right-4 left-4 sm:left-auto sm:w-96 z-[110] flex flex-col gap-2 pointer-events-none';
    document.body.appendChild(contenedor);
  }

  const estilos = {
    success: 'bg-white border-emerald-300 text-slate-800 shadow-lg',
    warning: 'bg-white border-amber-300 text-slate-800 shadow-lg',
    error: 'bg-white border-red-300 text-slate-800 shadow-lg',
    info: 'bg-white border-orange-300 text-slate-800 shadow-lg'
  };
  const iconos = {
    success: '<i class="fa-solid fa-circle-check text-emerald-600 text-base shrink-0"></i>',
    warning: '<i class="fa-solid fa-triangle-exclamation text-amber-500 text-base shrink-0"></i>',
    error: '<i class="fa-solid fa-circle-xmark text-red-600 text-base shrink-0"></i>',
    info: '<i class="fa-solid fa-circle-info text-orange-600 text-base shrink-0"></i>'
  };

  const toast = document.createElement('div');
  toast.className = `pointer-events-auto flex items-start gap-2.5 px-4 py-3 rounded-2xl border text-xs font-semibold transition-all duration-300 ${estilos[tipo] || estilos.info}`;
  toast.innerHTML = `${iconos[tipo] || iconos.info}<span class="flex-1 leading-snug"></span>`;
  toast.querySelector('span').textContent = mensaje;
  contenedor.appendChild(toast);

  setTimeout(() => {
    toast.classList.add('opacity-0', 'translate-y-1');
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

// ==============================================================================
// 1.1 SELECTOR PERSONALIZADO DE ESTÉTICA CLARA PARA MÓVILES
// ==============================================================================
let selectPersonalizadoActivo = null;

async function abrirModalSelectPersonalizado(selectEl) {
  if (!selectEl || selectEl.disabled) return;
  const modal = document.getElementById('modal-select-personalizado');
  const tituloEl = document.getElementById('modal-select-titulo');
  const buscadorBox = document.getElementById('modal-select-buscador-box');
  const buscador = document.getElementById('modal-select-buscador');
  if (!modal) return;

  if (selectEl.id === 'edit-responsable') {
    const valorActual = selectEl.value;
    await cargarResponsablesEnFiltro();
    poblarSelectResponsablesEdit(valorActual);
  }

  selectPersonalizadoActivo = selectEl;

  let titulo = selectEl.getAttribute('title') || 'Seleccionar opción';
  const parentDiv = selectEl.closest('div');
  const label = parentDiv ? parentDiv.querySelector('label') : null;
  if (label && label.textContent.trim()) {
    titulo = label.textContent.trim();
  }
  if (tituloEl) tituloEl.textContent = titulo;

  if (buscador) buscador.value = '';
  if (buscadorBox) {
    if (selectEl.options.length > 6) buscadorBox.classList.remove('hidden');
    else buscadorBox.classList.add('hidden');
  }

  renderizarOpcionesSelectPersonalizado('');
  modal.classList.remove('hidden');
}

function renderizarOpcionesSelectPersonalizado(filtroTexto) {
  const contenedor = document.getElementById('modal-select-opciones');
  if (!contenedor || !selectPersonalizadoActivo) return;

  const q = (filtroTexto || '').trim().toLowerCase();
  contenedor.innerHTML = '';

  const opciones = Array.from(selectPersonalizadoActivo.options);
  const filtradas = q
    ? opciones.filter(o => o.textContent.toLowerCase().includes(q))
    : opciones;

  if (filtradas.length === 0) {
    contenedor.innerHTML = '<p class="text-xs text-slate-400 text-center py-6">No se encontraron opciones.</p>';
    return;
  }

  filtradas.forEach(opt => {
    const seleccionada = opt.value === selectPersonalizadoActivo.value;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = seleccionada
      ? 'w-full text-left px-3.5 py-2.5 rounded-xl border border-orange-300 bg-orange-50 text-orange-800 text-xs font-bold flex items-center justify-between gap-2 transition'
      : 'w-full text-left px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-orange-50/50 text-slate-800 text-xs font-medium flex items-center justify-between gap-2 transition';

    const span = document.createElement('span');
    span.className = 'truncate';
    span.textContent = opt.textContent;
    btn.appendChild(span);

    if (seleccionada) {
      const icon = document.createElement('i');
      icon.className = 'fa-solid fa-check text-orange-600 text-xs shrink-0';
      btn.appendChild(icon);
    }

    btn.onclick = () => {
      selectPersonalizadoActivo.value = opt.value;
      selectPersonalizadoActivo.dispatchEvent(new Event('change', { bubbles: true }));
      cerrarModalSelectPersonalizado();
    };
    contenedor.appendChild(btn);
  });
}

function filtrarOpcionesSelectPersonalizado() {
  const buscador = document.getElementById('modal-select-buscador');
  renderizarOpcionesSelectPersonalizado(buscador ? buscador.value : '');
}

function cerrarModalSelectPersonalizado() {
  const modal = document.getElementById('modal-select-personalizado');
  if (modal) modal.classList.add('hidden');
  selectPersonalizadoActivo = null;
}

// Interceptar selects nativos en dispositivos móviles/táctiles para evitar el selector oscuro del SO
document.addEventListener('mousedown', (e) => {
  const selectEl = e.target.closest('select');
  if (!selectEl || selectEl.disabled) return;
  const esMovilOTactil = window.innerWidth <= 900 || window.matchMedia('(pointer: coarse)').matches;
  if (esMovilOTactil) {
    e.preventDefault();
    selectEl.blur();
    abrirModalSelectPersonalizado(selectEl);
  }
});

// ==============================================================================
// 2. CONTROL DE RED Y PETICIONES API (ONLINE-FIRST ESTRICTO)
// ==============================================================================
window.addEventListener('offline', () => {
  const modal = document.getElementById('modal-offline');
  if (modal) modal.classList.remove('hidden');
});

window.addEventListener('online', () => {
  const modal = document.getElementById('modal-offline');
  if (modal) modal.classList.add('hidden');
});

function cerrarModalOffline() {
  const modal = document.getElementById('modal-offline');
  if (modal) modal.classList.add('hidden');
}

async function apiFetch(url, options = {}) {
  if (!navigator.onLine) {
    const modal = document.getElementById('modal-offline');
    if (modal) modal.classList.remove('hidden');
    throw new Error('Sin conexión a internet');
  }

  options.credentials = 'include';
  options.headers = options.headers || {};

  if (typeof options.body === 'string' && !options.headers['Content-Type'] && !options.headers['content-type']) {
    options.headers['Content-Type'] = 'application/json';
  }

  if (state.token && !options.headers['Authorization']) {
    options.headers['Authorization'] = `Bearer ${state.token}`;
  }

  try {
    const res = await fetch(url, options);

    // Protección universal contra respuestas HTML (Unexpected token '<')
    const originalJson = res.json.bind(res);
    res.json = async () => {
      try {
        return await originalJson();
      } catch (parseErr) {
        return {
          error: `Error de servidor (${res.status})`,
          mensaje: 'El servidor devolvió una respuesta no válida (HTML). Revise los registros del backend.'
        };
      }
    };

    if (res.status === 401) {
      // En el endpoint de login permitimos que el formulario capture la respuesta JSON con "Usuario inválido" o "Contraseña inválida"
      if (url.includes('/auth/login')) {
        return res;
      }
      if (state.usuario) {
        cerrarSesionLocal();
      }
      throw new Error('Sesión no autorizada o expirada.');
    }

    if (res.status === 403) {
      const data = await res.json().catch(() => ({}));
      mostrarError('Acceso Denegado (403)', data.mensaje || 'No posee permisos para ejecutar esta acción.');
      throw new Error(data.mensaje || 'Acceso Denegado');
    }

    return res;
  } catch (err) {
    if (!navigator.onLine || err.message.includes('Failed to fetch') || err.message.includes('NetworkError')) {
      const modal = document.getElementById('modal-offline');
      if (modal) modal.classList.remove('hidden');
    }
    throw err;
  }
}

// ==============================================================================
// 3. CONTROL DE JORNADA DE 8 HORAS Y REGISTRO EN SEGUNDO PLANO PARA ROOT
// ==============================================================================
function iniciarControlJornada(tiempoInicio) {
  state.horaInicioJornada = tiempoInicio || Date.now();
  localStorage.setItem('sigr_jornada_inicio', state.horaInicioJornada);

  if (state.timerPingInterval) clearInterval(state.timerPingInterval);

  // Ping de actividad silencioso cada 60 segundos (para auditoría de root)
  state.timerPingInterval = setInterval(async () => {
    const transcurrido = Date.now() - state.horaInicioJornada;

    // Verificar si se cumplieron 8 horas continuas
    if (transcurrido >= DURACION_JORNADA_MS) {
      clearInterval(state.timerPingInterval);
      if (document.visibilityState === 'visible') {
        const modalJornada = document.getElementById('modal-jornada');
        if (modalJornada) modalJornada.classList.remove('hidden');
      } else {
        cerrarSesionLocal();
      }
      return;
    }

    // Ping para sumar actividad
    try {
      await apiFetch('/api/auth/ping', { method: 'POST' });
    } catch (e) {
      // Ignorar errores menores de ping
    }
  }, 60000);
}

function confirmarFinJornada() {
  const modalJornada = document.getElementById('modal-jornada');
  if (modalJornada) modalJornada.classList.add('hidden');
  cerrarSesionLocal();
}

// ==============================================================================
// 4. AUTENTICACIÓN, LOGIN Y ROLES
// ==============================================================================
function seleccionarTabLogin(rolTab) {
  state.loginTab = rolTab;
  const btnTrabajador = document.getElementById('btn-tab-trabajador');
  const btnAdmin = document.getElementById('btn-tab-admin');
  const errorBox = document.getElementById('login-error');
  if (errorBox) errorBox.classList.add('hidden');

  if (rolTab === 'trabajador') {
    btnTrabajador.className = 'w-full py-2.5 px-2 text-xs sm:text-sm font-bold rounded-xl transition duration-150 bg-white text-orange-600 shadow-sm flex items-center justify-center gap-1.5 truncate';
    btnAdmin.className = 'w-full py-2.5 px-2 text-xs sm:text-sm font-bold rounded-xl transition duration-150 text-slate-600 hover:text-slate-900 flex items-center justify-center gap-1.5 truncate';
  } else {
    btnAdmin.className = 'w-full py-2.5 px-2 text-xs sm:text-sm font-bold rounded-xl transition duration-150 bg-white text-purple-600 shadow-sm flex items-center justify-center gap-1.5 truncate';
    btnTrabajador.className = 'w-full py-2.5 px-2 text-xs sm:text-sm font-bold rounded-xl transition duration-150 text-slate-600 hover:text-slate-900 flex items-center justify-center gap-1.5 truncate';
  }
}

function togglePasswordVisibility(inputId, iconId) {
  const input = document.getElementById(inputId);
  const icon = document.getElementById(iconId);
  if (!input || !icon) return;

  if (input.type === 'password') {
    input.type = 'text';
    icon.classList.remove('fa-eye');
    icon.classList.add('fa-eye-slash');
  } else {
    input.type = 'password';
    icon.classList.remove('fa-eye-slash');
    icon.classList.add('fa-eye');
  }
}

async function ejecutarLogin(e) {
  e.preventDefault();
  const username = document.getElementById('login-username').value.trim();
  const password = document.getElementById('login-password').value;
  const errorBox = document.getElementById('login-error');
  const errorMsg = document.getElementById('login-error-msg');
  const submitBtn = document.getElementById('btn-login-submit');

  errorBox.classList.add('hidden');
  submitBtn.disabled = true;
  submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Verificando...';

  try {
    const res = await apiFetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username,
        password,
        tabRol: state.loginTab
      })
    });

    const data = await res.json();
    if (!res.ok) {
      // Mensaje claro: "Usuario o contraseña inválida", "Usuario inválido" o "Contraseña inválida"
      const mensaje = data.error || data.mensaje || 'Usuario o contraseña inválida. Verifique sus datos.';
      errorMsg.textContent = mensaje;
      errorBox.classList.remove('hidden');
      return;
    }

    state.usuario = data.user;
    state.token = data.token;
    localStorage.setItem('sigr_token', data.token);

    iniciarControlJornada(Date.now());
    aplicarPermisosRol();
    mostrarAppShell();
    navegarA('dashboard');

  } catch (error) {
    if (navigator.onLine) {
      const errTexto = error.message && !error.message.includes('expirada')
        ? error.message
        : 'Usuario o contraseña inválida. Verifique sus datos e intente nuevamente.';
      errorMsg.textContent = errTexto;
      errorBox.classList.remove('hidden');
    }
  } finally {
    submitBtn.disabled = false;
    submitBtn.innerHTML = '<span>Ingresar al Sistema</span> <i class="fa-solid fa-arrow-right"></i>';
  }
}

async function ejecutarLogout() {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' });
  } catch (e) {
    console.warn('Logout:', e.message);
  }
  cerrarSesionLocal();
}

/**
 * Cierre de sesión y limpieza de campos de login
 */
function cerrarSesionLocal() {
  state.usuario = null;
  state.token = null;
  localStorage.removeItem('sigr_token');
  localStorage.removeItem('sigr_jornada_inicio');
  if (state.timerPingInterval) clearInterval(state.timerPingInterval);

  if (state.camaraActiva) {
    detenerEscanerCamara();
  }

  // LIMPIAR CAMPOS DEL LOGIN AL CERRAR SESIÓN
  const userInput = document.getElementById('login-username');
  const passInput = document.getElementById('login-password');
  const errorBox = document.getElementById('login-error');
  if (userInput) userInput.value = '';
  if (passInput) passInput.value = '';
  if (errorBox) errorBox.classList.add('hidden');

  document.getElementById('app-shell').classList.add('hidden');
  document.getElementById('view-login').classList.remove('hidden');
}

/**
 * Aplica permisos y garantiza la invisibilidad absoluta de Root ante Administrador
 */
function aplicarPermisosRol() {
  if (!state.usuario) return;

  const rol = state.usuario.rol;
  const labelRol = document.getElementById('label-user-role');
  const topbarUser = document.getElementById('topbar-username');
  const topbarCargo = document.getElementById('topbar-cargo');
  const topbarAvatar = document.getElementById('topbar-avatar');

  topbarUser.textContent = state.usuario.nombre;
  topbarCargo.textContent = state.usuario.cargo || 'Funcionario';

  if (state.usuario.foto_perfil) {
    topbarAvatar.src = state.usuario.foto_perfil;
  } else {
    topbarAvatar.src = '/img/default-avatar.svg';
  }

  if (rol === 'trabajador') {
    labelRol.textContent = 'Trabajador';
    labelRol.className = 'text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md inline-block mt-1 bg-orange-100 text-orange-700';
  } else if (rol === 'administrador') {
    labelRol.textContent = 'Administrador';
    labelRol.className = 'text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md inline-block mt-1 bg-purple-100 text-purple-700';
  } else if (rol === 'root') {
    labelRol.textContent = 'Root Dev';
    labelRol.className = 'text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md inline-block mt-1 bg-slate-900 text-purple-300';
  }

  // Elementos de Administrador y Root
  const adminElems = document.querySelectorAll('.admin-only');
  adminElems.forEach(el => {
    if (rol === 'administrador' || rol === 'root') {
      el.classList.remove('hidden');
    } else {
      el.classList.add('hidden');
    }
  });

  // Ajustar columnas en escritorio para Acciones Rápidas (5 tarjetas para admin/root, 4 para trabajador)
  const gridAcciones = document.getElementById('grid-acciones-rapidas');
  if (gridAcciones) {
    if (rol === 'administrador' || rol === 'root') {
      gridAcciones.classList.remove('lg:grid-cols-4');
      gridAcciones.classList.add('lg:grid-cols-5');
    } else {
      gridAcciones.classList.remove('lg:grid-cols-5');
      gridAcciones.classList.add('lg:grid-cols-4');
    }
  }

  // Invisibilidad de Root: Solo visible si el usuario activo tiene rol 'root'
  const rootElems = document.querySelectorAll('.root-only');
  rootElems.forEach(el => {
    if (rol === 'root') {
      el.classList.remove('hidden');
    } else {
      el.classList.add('hidden');
    }
  });

  // Asegurar explícitamente que los botones y paneles Root en Gestión & Control nunca se muestren a Administrador
  const btnAuditoriaRoot = document.getElementById('subtab-auditoria-root');
  const btnSesionesRoot = document.getElementById('subtab-sesiones-root');
  const panelAuditoriaRoot = document.getElementById('panel-auditoria-root');
  const panelSesionesRoot = document.getElementById('panel-sesiones-root');

  if (rol === 'root') {
    if (btnAuditoriaRoot) btnAuditoriaRoot.classList.remove('hidden');
    if (btnSesionesRoot) btnSesionesRoot.classList.remove('hidden');
  } else {
    if (btnAuditoriaRoot) btnAuditoriaRoot.classList.add('hidden');
    if (btnSesionesRoot) btnSesionesRoot.classList.add('hidden');
    if (panelAuditoriaRoot) panelAuditoriaRoot.classList.add('hidden');
    if (panelSesionesRoot) panelSesionesRoot.classList.add('hidden');
  }
}

function mostrarAppShell() {
  document.getElementById('view-login').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');
}

// ==============================================================================
// 5. NAVEGACIÓN Y ENRUTAMIENTO SPA
// ==============================================================================
function navegarA(vistaId) {
  if ((vistaId === 'desincorporar' || vistaId === 'usuarios' || vistaId === 'traslado') && state.usuario && state.usuario.rol === 'trabajador') {
    mostrarError('Acceso Denegado', 'Este módulo requiere privilegios de Administrador.');
    return;
  }

  state.vistaActual = vistaId;

  const vistas = ['view-dashboard', 'view-inventario', 'view-qr', 'view-desincorporar', 'view-usuarios', 'view-traslado'];
  vistas.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.add('hidden');
  });

  const vistaTarget = document.getElementById(`view-${vistaId}`);
  if (vistaTarget) vistaTarget.classList.remove('hidden');

  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.classList.remove('border-orange-600', 'text-orange-600');
    btn.classList.add('border-transparent', 'text-slate-500');
  });
  const navBtnActivo = document.getElementById(`nav-${vistaId}`);
  if (navBtnActivo) {
    navBtnActivo.classList.remove('border-transparent', 'text-slate-500');
    navBtnActivo.classList.add('border-orange-600', 'text-orange-600');
  }

  // Actualizar también el botón activo en la barra móvil (solo íconos)
  document.querySelectorAll('.mobile-nav-btn').forEach(btn => {
    // Si no es el botón circular elevado del QR
    if (!btn.classList.contains('rounded-full')) {
      btn.classList.remove('text-orange-600', 'text-purple-600');
      btn.classList.add('text-slate-400');
    }
  });
  const mobileBtnActivo = document.getElementById(`mobile-nav-${vistaId}`);
  if (mobileBtnActivo && !mobileBtnActivo.classList.contains('rounded-full')) {
    mobileBtnActivo.classList.remove('text-slate-400');
    mobileBtnActivo.classList.add('text-orange-600');
  }

  if (vistaId !== 'qr' && state.camaraActiva) {
    detenerEscanerCamara();
  }

  if (vistaId === 'dashboard') cargarDashboard();
  if (vistaId === 'qr') {
    if (state.subvistaEscaner === 'generador') {
      cargarEstadoQr();
      cargarListadoQr();
    }
  }
  if (vistaId === 'inventario') {
    cargarAreasEnFiltro();
    cargarResponsablesEnFiltro();
    cargarListaBienes();
  }
  if (vistaId === 'usuarios') seleccionarSubtabAdmin('trabajadores');
  // Al entrar a Traslado, cargar áreas y responsables en los selectores
  if (vistaId === 'traslado') {
    cargarAreasEnSelectorTraslado();
    poblarResponsablesTraslado();
  }
}

// ==============================================================================
// 6.0 FILTRO DE INVENTARIO DESDE TARJETAS DEL DASHBOARD (por estado)
// ==============================================================================
/**
 * Navega a la Base de Datos aplicando automáticamente un filtro de estado.
 * Usado por las tarjetas de Total Bienes / Operativos / Inoperativos del Dashboard.
 */
function filtrarInventarioPorEstado(estado) {
  // Configurar los filtros antes de navegar para que cargarListaBienes use el estado correcto
  state.filtroClasificacion = null;
  const selectEstado = document.getElementById('filtro-estado');
  if (selectEstado) selectEstado.value = estado || 'TODOS';
  const inputBusqueda = document.getElementById('filtro-busqueda');
  if (inputBusqueda) inputBusqueda.value = '';
  const selectArea = document.getElementById('filtro-area');
  if (selectArea) selectArea.value = 'TODAS';
  const selectResp = document.getElementById('filtro-responsable');
  if (selectResp) selectResp.value = 'TODOS';

  navegarA('inventario');
}

// ==============================================================================
// 6. DASHBOARD Y DESGLOSE DE CLASIFICACIÓN
// ==============================================================================
async function cargarDashboard() {
  try {
    const res = await apiFetch('/api/dashboard/resumen');
    if (!res.ok) return;
    const data = await res.json();

    document.getElementById('stat-total-activos').textContent = data.metricas.total_activos || 0;
    document.getElementById('stat-total-operativos').textContent = data.metricas.total_operativos || 0;
    document.getElementById('stat-total-inoperativos').textContent = data.metricas.total_inoperativos || 0;

    renderizarDesgloseClasificacion(data.categorias_general, data.subcategorias);
    renderizarAreasDosToques(data.areas);

    // Cargar catálogo de clasificación y áreas en memoria
    cargarCatalogoClasificacion();
    cargarListaAreas();

  } catch (error) {
    console.error('Error al cargar dashboard:', error);
  }
}

function renderizarDesgloseClasificacion(categoriasGenerales, subcategorias) {
  const contenedor = document.getElementById('contenedor-sudebip');
  if (!contenedor) return;
  contenedor.innerHTML = '';

  if (!categoriasGenerales || categoriasGenerales.length === 0) {
    contenedor.innerHTML = '<p class="text-xs text-slate-400 py-3 text-center">No hay datos de clasificación registrados.</p>';
    return;
  }

  categoriasGenerales.forEach(cat => {
    const div = document.createElement('div');
    div.className = 'border border-slate-200 rounded-xl overflow-hidden';

    const subs = subcategorias.filter(s => s.codigo_padre === cat.codigo_general || (cat.codigo_general === '20000-0000' && s.codigo.startsWith('20')));

    const header = document.createElement('div');
    header.className = 'p-3.5 bg-slate-50 hover:bg-orange-50/50 cursor-pointer flex items-center justify-between transition select-none';
    header.title = 'Un clic para desplegar subcategorías | Doble clic para filtrar el inventario por esta categoría';
    header.innerHTML = `
      <div class="flex items-center gap-3">
        <div class="w-8 h-8 rounded-lg bg-orange-100 text-orange-700 flex items-center justify-center font-bold text-xs">
          <i class="fa-solid fa-folder-tree"></i>
        </div>
        <div>
          <h4 class="text-xs font-bold text-slate-800">${cat.categoria_nombre}</h4>
          <span class="text-[10px] text-slate-400 font-mono">${cat.codigo_general}</span>
        </div>
      </div>
      <div class="flex items-center gap-2">
        <span class="px-2 py-0.5 bg-emerald-100 text-emerald-700 font-bold text-[10px] rounded">${cat.operativos} OP</span>
        <span class="px-2 py-0.5 bg-amber-100 text-amber-700 font-bold text-[10px] rounded">${cat.inoperativos} INOP</span>
        <span class="font-black text-xs text-slate-900 ml-1">${cat.total_bienes}</span>
        <i class="fa-solid fa-chevron-down text-slate-400 text-xs ml-1 transition-transform" id="chevron-cat-${cat.codigo_general}"></i>
      </div>
    `;

    const panelSubs = document.createElement('div');
    panelSubs.id = `panel-cat-${cat.codigo_general}`;
    panelSubs.className = 'hidden bg-white p-3 border-t border-slate-100 space-y-2 text-xs';

    if (subs.length > 0) {
      subs.forEach(s => {
        const subDiv = document.createElement('div');
        subDiv.className = 'flex items-center justify-between py-1.5 px-2.5 rounded-lg hover:bg-orange-50 border border-slate-100 cursor-pointer transition';
        subDiv.title = `Haga clic para filtrar inventario por ${s.descripcion}`;
        subDiv.innerHTML = `
          <div>
            <p class="font-semibold text-slate-700 hover:text-orange-600">${s.descripcion}</p>
            <span class="text-[10px] text-slate-400 font-mono">${s.codigo}</span>
          </div>
          <div class="flex items-center gap-2 font-mono text-[11px]">
            <span class="text-emerald-600 font-bold">${s.operativos} op</span>
            <span class="text-slate-300">/</span>
            <span class="text-amber-600 font-bold">${s.inoperativos} inop</span>
            <span class="bg-slate-100 px-2 py-0.5 rounded font-bold text-slate-800 ml-1">${s.total_bienes}</span>
          </div>
        `;
        // Clic en subcategoría abre el inventario filtrado por ella
        subDiv.addEventListener('click', (e) => {
          e.stopPropagation();
          filtrarBienesPorClasificacion(s.codigo);
        });
        panelSubs.appendChild(subDiv);
      });
    } else {
      panelSubs.innerHTML = '<p class="text-[11px] text-slate-400 py-1">Sin subcategorías registradas.</p>';
    }

    // Un clic expande o contrae
    header.addEventListener('click', () => {
      const isHidden = panelSubs.classList.contains('hidden');
      panelSubs.classList.toggle('hidden');
      const chevron = document.getElementById(`chevron-cat-${cat.codigo_general}`);
      if (chevron) {
        chevron.style.transform = isHidden ? 'rotate(180deg)' : 'rotate(0deg)';
      }
    });

    // Doble clic filtra la categoría general completa
    header.addEventListener('dblclick', (e) => {
      e.preventDefault();
      filtrarBienesPorClasificacion(cat.codigo_general);
    });

    div.appendChild(header);
    div.appendChild(panelSubs);
    contenedor.appendChild(div);
  });
}

function renderizarAreasDosToques(areas) {
  const grid = document.getElementById('grid-areas');
  if (!grid) return;
  grid.innerHTML = '';

  if (!areas || areas.length === 0) {
    grid.innerHTML = '<p class="text-xs text-slate-400 col-span-3 py-3 text-center">No hay áreas configuradas.</p>';
    return;
  }

  areas.forEach(a => {
    const card = document.createElement('div');
    card.id = `area-card-${a.area.replace(/\s+/g, '_')}`;
    card.className = 'card-hover bg-slate-50 hover:bg-orange-50/40 border border-slate-200 hover:border-orange-300 rounded-2xl p-4 cursor-pointer transition select-none';
    card.title = `Haga clic para ver los bienes de ${a.area}`;

    card.innerHTML = `
      <div class="flex items-center justify-between mb-2">
        <div class="flex items-center gap-2">
          <div class="w-8 h-8 rounded-xl bg-orange-100 text-orange-600 flex items-center justify-center font-bold text-xs">
            <i class="fa-solid fa-location-dot"></i>
          </div>
          <h4 class="text-xs font-bold text-slate-900">${a.area}</h4>
        </div>
        <span class="text-xs font-black text-slate-900 bg-white px-2.5 py-1 rounded-lg border border-slate-200 shadow-xs">
          ${a.total_bienes}
        </span>
      </div>

      <div class="mt-3 pt-3 border-t border-slate-200 space-y-2 text-xs">
        <div class="flex justify-between items-center text-[11px]">
          <span class="text-emerald-700 font-bold flex items-center gap-1">
            <i class="fa-solid fa-circle-check"></i> ${a.operativos} OPERATIVOS
          </span>
          <span class="text-amber-700 font-bold flex items-center gap-1">
            <i class="fa-solid fa-triangle-exclamation"></i> ${a.inoperativos} INOPERATIVOS
          </span>
        </div>
        <div class="text-[10px] text-orange-600 font-bold flex items-center gap-1 pt-1">
          <span>Ver bienes de ${a.area}</span>
          <i class="fa-solid fa-arrow-right"></i>
        </div>
      </div>
    `;

    // Un solo clic abre directamente la base de datos filtrada por esa área
    card.addEventListener('click', () => {
      filtrarInventarioPorArea(a.area);
    });

    grid.appendChild(card);
  });
}

function filtrarInventarioPorArea(areaNombre) {
  navegarA('inventario');
  const selectArea = document.getElementById('filtro-area');
  if (selectArea) {
    let exists = Array.from(selectArea.options).some(o => o.value === areaNombre);
    if (!exists) {
      const opt = document.createElement('option');
      opt.value = areaNombre;
      opt.textContent = areaNombre;
      selectArea.appendChild(opt);
    }
    selectArea.value = areaNombre;
  }
  // Limpiar otros filtros para enfocar exclusivamente en esa área
  const inputBusqueda = document.getElementById('filtro-busqueda');
  if (inputBusqueda) inputBusqueda.value = '';
  const selectEstado = document.getElementById('filtro-estado');
  if (selectEstado) selectEstado.value = 'TODOS';
  const selectResp = document.getElementById('filtro-responsable');
  if (selectResp) selectResp.value = 'TODOS';

  cargarListaBienes();
}

function filtrarBienesPorClasificacion(codigo, descripcion) {
  state.filtroClasificacion = codigo;
  const inputBusqueda = document.getElementById('filtro-busqueda');
  if (inputBusqueda) {
    inputBusqueda.value = codigo;
  }
  const selectArea = document.getElementById('filtro-area');
  if (selectArea) selectArea.value = 'TODAS';
  const selectEstado = document.getElementById('filtro-estado');
  if (selectEstado) selectEstado.value = 'TODOS';
  const selectResp = document.getElementById('filtro-responsable');
  if (selectResp) selectResp.value = 'TODOS';

  navegarA('inventario');
}

// ==============================================================================
// 7. MODAL ESTÉTICO: BUSCAR BIEN (2 OPCIONES CLARAS)
// ==============================================================================
function abrirModalBuscarBienEstetico() {
  const input = document.getElementById('modal-search-input');
  if (input) input.value = '';
  document.getElementById('modal-buscar-bien-estetico').classList.remove('hidden');
  setTimeout(() => { if (input) input.focus(); }, 100);
}

function cerrarModalBuscarBienEstetico() {
  document.getElementById('modal-buscar-bien-estetico').classList.add('hidden');
}

function irAEscanearDesdeBuscar() {
  cerrarModalBuscarBienEstetico();
  navegarA('qr');
  iniciarEscanerCamara();
}

async function ejecutarBusquedaEstetica() {
  const codigo = document.getElementById('modal-search-input').value.trim();
  if (!codigo) {
    mostrarError('Campo requerido', 'Por favor ingrese un Número de Bien Público o código de barras.');
    return;
  }
  cerrarModalBuscarBienEstetico();
  procesarCodigoEscaneado(codigo);
}

// ==============================================================================
// 8. BOTÓN "ASOCIAR CON OTRO BIEN" Y AUTORELLENO DE PERIFÉRICOS
// ==============================================================================

/**
 * Muestra u oculta el panel de vinculación con equipo principal al marcar el check de periférico en Alta de Nuevo Bien
 */
function togglePanelPerifericoNuevo(checked) {
  const panel = document.getElementById('panel-asociar-periferico-nuevo');
  const input = document.getElementById('nuevo-asociar-target-bien');
  if (!panel) return;

  if (checked) {
    panel.classList.remove('hidden');
    if (input) setTimeout(() => input.focus(), 100);
  } else {
    panel.classList.add('hidden');
  }
}

/**
 * Ejecuta la vinculación directamente desde el panel desplegable del check de periférico
 */
async function ejecutarAsociacionPerifericoInline() {
  const input = document.getElementById('nuevo-asociar-target-bien');
  const codigo = input ? input.value.trim() : '';
  if (!codigo) {
    mostrarError('Campo requerido', 'Ingrese el Número de Bien Público del equipo principal.');
    if (input) input.focus();
    return;
  }
  await asociarBienPrincipalPorCodigo(codigo, 'nuevo');
}

function abrirModalAsociarBien(contexto) {
  state.contextoAsociar = contexto; // 'nuevo' o 'edit'
  const input = document.getElementById('asociar-target-bien');
  if (input) input.value = '';
  document.getElementById('modal-asociar-bien').classList.remove('hidden');
  setTimeout(() => { if (input) input.focus(); }, 100);
}

function cerrarModalAsociarBien() {
  document.getElementById('modal-asociar-bien').classList.add('hidden');
}

async function ejecutarAsociacionBien() {
  const codigo = document.getElementById('asociar-target-bien').value.trim();
  if (!codigo) {
    mostrarError('Campo requerido', 'Ingrese el Número de Bien Público del equipo principal.');
    return;
  }

  cerrarModalAsociarBien();
  await asociarBienPrincipalPorCodigo(codigo, state.contextoAsociar);
}

/**
 * Busca el equipo principal por su código y autorrellena Número de Bien, Área, Custodio y Clasificación
 */
async function asociarBienPrincipalPorCodigo(codigo, contexto) {
  try {
    const res = await apiFetch(`/api/bienes/buscar?codigo=${encodeURIComponent(codigo)}`);
    const data = await res.json();

    if (!res.ok || !data.encontrado) {
      mostrarError('Bien no encontrado', `El bien '${codigo}' no existe en la base de datos. Puede continuar registrándolo manualmente con ese número.`);
      if (contexto === 'nuevo') {
        document.getElementById('nuevo-bien-publico').value = codigo;
        document.getElementById('nuevo-es-periferico').checked = true;
      }
      return;
    }

    const principal = data.bien;

    // Autorelleno inteligente en el formulario correspondiente
    if (contexto === 'nuevo') {
      document.getElementById('nuevo-bien-publico').value = principal.bien_publico;
      document.getElementById('nuevo-unidad-trabajo').value = principal.unidad_trabajo;
      poblarSelectResponsables('nuevo-responsable', 'nuevo', principal.responsable_uso || '');
      document.getElementById('nuevo-es-periferico').checked = true;

      if (principal.clasificacion_sudebip) {
        const prefijo = principal.clasificacion_sudebip.split('-')[0].substring(0, 2);
        const catGen = state.catalogoClasificacion.find(c => c.nivel === 'general' && c.codigo.startsWith(prefijo));
        if (catGen) {
          const selCat = document.getElementById('nuevo-categoria-general');
          const selSub = document.getElementById('nuevo-sudebip');
          if (selCat) selCat.value = catGen.codigo;
          if (selSub) estructurarOpcionesSubclasificacion(catGen.codigo, selSub, principal.clasificacion_sudebip);
        }
      }
    } else {
      document.getElementById('edit-bien-publico').value = principal.bien_publico;
      document.getElementById('edit-unidad-trabajo').value = principal.unidad_trabajo;
      document.getElementById('edit-responsable').value = principal.responsable_uso || '';
    }

    mostrarExito('Bien Asociado con Éxito', `Se han autorrellenado el Número de Bien (${principal.bien_publico}), Área (${principal.unidad_trabajo}) y Custodio.`);

  } catch (err) {
    mostrarError('Error de Asociación', err.message);
  }
}

// ==============================================================================
// 9. ÁREAS DINÁMICAS (+ AÑADIR NUEVA Y FORMATEO VISUAL CORTO)
// ==============================================================================
/**
 * Acorta visualmente en el filtro y selectores los nombres largos con guión
 * preservando el nombre completo original en la base de datos y filtros.
 * Ej: 'DIVISION DE GESTION... - UNIDAD DE FORMACION' -> '... - UNIDAD DE FORMACION'
 */
function formatearNombreArea(nombre) {
  if (!nombre) return '';
  const str = String(nombre).trim();
  if (str.includes(' - ')) {
    const partes = str.split(' - ');
    return `... - ${partes.slice(1).join(' - ').trim()}`;
  }
  return str;
}

async function cargarListaAreas() {
  try {
    const res = await apiFetch('/api/bienes/areas');
    if (!res.ok) return;
    state.areasRegistradas = await res.json();
    poblarSelectsAreas();
    if (state.subtabBaseDatos === 'areas') {
      renderizarTablaAreas();
    }
  } catch (e) {
    console.error('Error al cargar áreas:', e);
  }
}

function poblarSelectsAreas(areaSeleccionada) {
  const selects = ['nuevo-unidad-trabajo', 'edit-unidad-trabajo', 'filtro-area', 'traslado-area-destino'];
  selects.forEach(id => {
    const s = document.getElementById(id);
    if (!s) return;
    const esFiltro = id === 'filtro-area';
    const valorPrevio = s.value;

    s.innerHTML = esFiltro
      ? '<option value="TODAS">Área: Todas</option>'
      : '<option value="">-- Seleccionar Área --</option>';

    state.areasRegistradas.forEach(area => {
      const opt = document.createElement('option');
      opt.value = area; // Preserva el valor original íntegro
      opt.textContent = formatearNombreArea(area); // Acorta visualmente si tiene guion
      opt.title = area;
      if (area === (areaSeleccionada || valorPrevio)) opt.selected = true;
      s.appendChild(opt);
    });

    // Opción "+ Añadir nueva" para formularios
    if (!esFiltro) {
      const optNueva = document.createElement('option');
      optNueva.value = '__ADD_NEW__';
      optNueva.textContent = '+ Añadir nueva área...';
      optNueva.className = 'text-orange-600 font-bold';
      s.appendChild(optNueva);
    }
  });
}

function manejarCambioAreaSelect(selectElem, contexto) {
  if (selectElem.value === '__ADD_NEW__') {
    abrirModalCrearArea(contexto);
  }
}

function abrirModalCrearArea(contexto) {
  state.contextoArea = contexto || 'dashboard';
  document.getElementById('nueva-area-nombre').value = '';
  document.getElementById('nueva-area-desc').value = '';
  document.getElementById('modal-crear-area').classList.remove('hidden');
}

function cerrarModalCrearArea() {
  document.getElementById('modal-crear-area').classList.add('hidden');
}

async function guardarNuevaArea(e) {
  e.preventDefault();
  const nombre = document.getElementById('nueva-area-nombre').value.trim();
  const desc = document.getElementById('nueva-area-desc').value.trim();

  if (!nombre) return;

  try {
    const res = await apiFetch('/api/bienes/areas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nombre, descripcion: desc })
    });
    const data = await res.json();
    if (!res.ok) {
      mostrarError('Error al crear área', data.error);
      return;
    }

    cerrarModalCrearArea();
    await cargarListaAreas();
    poblarSelectsAreas(data.area);

    if (state.contextoArea === 'nuevo') {
      document.getElementById('nuevo-unidad-trabajo').value = data.area;
    } else if (state.contextoArea === 'edit') {
      document.getElementById('edit-unidad-trabajo').value = data.area;
    }

    mostrarExito('Área Registrada', `La unidad de trabajo '${data.area}' ha sido guardada en la base de datos.`);
    cargarDashboard();

  } catch (err) {
    mostrarError('Error', err.message);
  }
}

function cargarAreasEnFiltro() {
  cargarListaAreas();
}

// ==============================================================================
// 11. INVENTARIO: FILTROS (RESPONSABLE), TABLA Y EDICIÓN CONSCIENTE
// ==============================================================================
let debounceTimer;
function debounceBuscarBienes() {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    state.filtroClasificacion = null;
    cargarListaBienes();
  }, 300);
}

async function cargarResponsablesEnFiltro() {
  const select = document.getElementById('filtro-responsable');

  try {
    const res = await apiFetch('/api/bienes/responsables');
    if (!res.ok) return;
    const responsables = await res.json();
    state.responsablesRegistrados = responsables;
    poblarSelectResponsables('nuevo-responsable', 'nuevo');

    if (select) {
      const valorPrevio = select.value;
      select.innerHTML = `
        <option value="TODOS">Responsable: Todos</option>
        <option value="SIN_RESPONSABLE">Sin responsable asignado</option>
      `;

      responsables.forEach(resp => {
        const opt = document.createElement('option');
        opt.value = resp;
        opt.textContent = resp;
        if (resp === valorPrevio) opt.selected = true;
        select.appendChild(opt);
      });
    }

    if (state.subtabBaseDatos === 'responsables') {
      renderizarTablaResponsables();
    }
  } catch (e) {
    console.error('Error al cargar responsables:', e);
  }
}

// ==============================================================================
// GESTIÓN DE PESTAÑAS EN BASE DE DATOS (BIENES, RESPONSABLES Y ÁREAS)
// ==============================================================================
function cambiarSubtabBaseDatos(tab) {
  state.subtabBaseDatos = tab;
  const tabs = ['bienes', 'responsables', 'areas'];
  tabs.forEach(t => {
    const btn = document.getElementById('btn-bd-tab-' + t);
    const seccion = document.getElementById('bd-seccion-' + t);
    if (btn) {
      if (t === tab) {
        btn.className = 'w-full min-w-0 py-2.5 px-2 sm:px-3 text-xs font-bold rounded-xl transition flex items-center justify-center gap-2 bg-white text-orange-600 shadow-xs';
      } else {
        btn.className = 'w-full min-w-0 py-2.5 px-2 sm:px-3 text-xs font-bold rounded-xl transition flex items-center justify-center gap-2 text-slate-600 hover:text-slate-900';
      }
    }
    if (seccion) {
      if (t === tab) seccion.classList.remove('hidden');
      else seccion.classList.add('hidden');
    }
  });

  if (tab === 'bienes') {
    cargarListaBienes();
  } else if (tab === 'responsables') {
    renderizarTablaResponsables();
  } else if (tab === 'areas') {
    renderizarTablaAreas();
  }
}

// ==============================================================================
// GESTIÓN DE RESPONSABLES / CUSTODIOS (DIRECTORIO, CORRECCIÓN Y UNIFICACIÓN)
// ==============================================================================
async function renderizarTablaResponsables() {
  const tbody = document.getElementById('tabla-responsables-body');
  if (!tbody) return;

  tbody.innerHTML = '<tr><td colspan="3" class="py-6 text-center text-slate-400"><i class="fa-solid fa-spinner fa-spin mr-2"></i>Cargando directorio de custodios...</td></tr>';

  try {
    const res = await apiFetch('/api/bienes/responsables');
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.mensaje || errData.error || `Error del servidor (${res.status})`);
    }
    const responsablesApi = await res.json();
    const listaApi = Array.isArray(responsablesApi) ? responsablesApi : [];

    let bienes = Array.isArray(state.bienesCache) ? state.bienesCache : [];
    if (bienes.length === 0) {
      try {
        const resB = await apiFetch('/api/bienes');
        if (resB.ok) {
          const bienesData = await resB.json();
          if (Array.isArray(bienesData)) {
            bienes = bienesData;
            state.bienesCache = bienesData;
          }
        }
      } catch (errBienes) {
        console.warn('Aviso al obtener bienes para conteo de custodios:', errBienes.message);
      }
    }

    const conteo = {};
    const setResponsables = new Set(listaApi.map(r => String(r || '').trim()).filter(Boolean));
    bienes.forEach(b => {
      const r = (b.responsable_uso || '').trim();
      if (r) {
        conteo[r] = (conteo[r] || 0) + 1;
        setResponsables.add(r);
      }
    });

    const responsables = Array.from(setResponsables).sort((a, b) => a.localeCompare(b));
    state.responsablesRegistrados = responsables;

    tbody.innerHTML = '';
    if (responsables.length === 0) {
      tbody.innerHTML = '<tr><td colspan="3" class="py-6 text-center text-slate-400">No hay custodios registrados.</td></tr>';
      return;
    }

    responsables.forEach(r => {
      const tr = document.createElement('tr');
      tr.className = 'hover:bg-orange-50/30 transition';
      const cant = conteo[r] || 0;
      const rSafe = r.replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const rAttr = r.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      tr.innerHTML = `
        <td class="py-3 px-4 font-bold text-slate-900">
          <i class="fa-solid fa-user-tie text-orange-600 mr-2"></i> ${rSafe}
        </td>
        <td class="py-3 px-4 text-center">
          <span class="px-2.5 py-1 rounded-full text-xs font-bold ${cant > 0 ? 'bg-orange-100 text-orange-700' : 'bg-slate-100 text-slate-500'}">
            ${cant}
          </span>
        </td>
        <td class="py-3 px-4 text-right">
          <button onclick="abrirModalEditarResponsable('${rAttr}')" class="p-1.5 text-slate-400 hover:text-orange-600 hover:bg-orange-50 rounded-lg transition" title="Editar / Unificar">
            <i class="fa-solid fa-pencil"></i> <span class="text-xs font-bold ml-1">Editar</span>
          </button>
        </td>
      `;
      tbody.appendChild(tr);
    });
  } catch (e) {
    console.error('Error al renderizar responsables:', e);
    const msg = (e && e.message) ? e.message : 'No se pudo cargar el directorio de custodios.';
    tbody.innerHTML = `
      <tr>
        <td colspan="3" class="py-6 px-4 text-center text-red-600 text-xs space-y-2">
          <p class="font-bold"><i class="fa-solid fa-circle-exclamation mr-1"></i> ${msg}</p>
          <button type="button" onclick="renderizarTablaResponsables()" class="py-1.5 px-3 bg-orange-50 hover:bg-orange-100 text-orange-700 font-bold rounded-xl border border-orange-200 transition">
            <i class="fa-solid fa-arrows-rotate mr-1"></i> Reintentar
          </button>
        </td>
      </tr>
    `;
  }
}

function filtrarTablaResponsables() {
  const query = (document.getElementById('filtro-tabla-responsables') ? document.getElementById('filtro-tabla-responsables').value : '').toLowerCase().trim();
  const filas = document.querySelectorAll('#tabla-responsables-body tr');
  filas.forEach(f => {
    const texto = f.textContent.toLowerCase();
    f.style.display = texto.includes(query) ? '' : 'none';
  });
}

function abrirModalCrearResponsable() {
  const modal = document.getElementById('modal-crear-responsable');
  if (modal) {
    document.getElementById('nuevo-resp-nombre').value = '';
    modal.classList.remove('hidden');
  }
}

function cerrarModalCrearResponsable() {
  const modal = document.getElementById('modal-crear-responsable');
  if (modal) modal.classList.add('hidden');
}

async function guardarNuevoResponsable(e) {
  e.preventDefault();
  const nombre = document.getElementById('nuevo-resp-nombre').value.trim();
  if (!nombre) return;

  if (state.responsablesRegistrados.some(r => r.toUpperCase() === nombre.toUpperCase())) {
    mostrarError('Custodio ya Registrado', `El responsable '${nombre}' ya existe en el directorio.`);
    return;
  }

  try {
    const res = await apiFetch('/api/bienes/responsables', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nombre })
    });
    const data = await res.json();
    if (!res.ok) {
      mostrarError('Error', data.error || 'No se pudo registrar el responsable.');
      return;
    }
    cerrarModalCrearResponsable();
    mostrarExito('Custodio Registrado', `Se ha añadido '${nombre}' al directorio.`);
    await cargarResponsablesEnFiltro();
    if (state.subtabBaseDatos === 'responsables') {
      await renderizarTablaResponsables();
    }
  } catch (err) {
    mostrarError('Error', err.message || 'No se pudo registrar el responsable.');
  }
}

function abrirModalEditarResponsable(nombre) {
  const modal = document.getElementById('modal-editar-responsable');
  if (!modal) return;
  document.getElementById('edit-resp-original').value = nombre || '';
  document.getElementById('edit-resp-actual-display').value = nombre || '';
  document.getElementById('edit-resp-nuevo').value = nombre || '';
  modal.classList.remove('hidden');
}

function cerrarModalEditarResponsable() {
  const modal = document.getElementById('modal-editar-responsable');
  if (modal) modal.classList.add('hidden');
}

async function guardarEdicionResponsable(e, forzarUnificacion = false) {
  if (e && e.preventDefault) e.preventDefault();
  const nombreActual = document.getElementById('edit-resp-original').value.trim();
  const nombreNuevo = document.getElementById('edit-resp-nuevo').value.trim();

  if (!nombreActual || !nombreNuevo) {
    mostrarError('Campos Requeridos', 'Ingrese el nuevo nombre para el custodio.');
    return;
  }

  try {
    const res = await apiFetch('/api/bienes/responsables/unificar', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nombreActual,
        nombreNuevo,
        confirmarUnificacion: forzarUnificacion
      })
    });

    const data = await res.json();
    if (!res.ok) {
      mostrarError('Error al Actualizar', data.error || data.mensaje);
      return;
    }

    if (data.requiereConfirmacion) {
      mostrarConfirmacion(
        'Custodio Coincidente Detectado',
        data.mensaje,
        async () => {
          await guardarEdicionResponsable(null, true);
        },
        'Sí, Unificar Bienes'
      );
      return;
    }

    cerrarModalEditarResponsable();
    mostrarExito('Custodio Actualizado', data.mensaje);
    await cargarResponsablesEnFiltro();
    await cargarListaBienes();
    if (state.subtabBaseDatos === 'responsables') {
      await renderizarTablaResponsables();
    }
  } catch (err) {
    mostrarError('Error de Conexión', err.message);
  }
}

// ==============================================================================
// GESTIÓN DE ÁREAS (DIRECTORIO, RENOMBRAMIENTO Y ELIMINACIÓN)
// ==============================================================================
async function renderizarTablaAreas() {
  const tbody = document.getElementById('tabla-areas-body');
  const cardsMovil = document.getElementById('lista-areas-cards-movil');
  if (!tbody && !cardsMovil) return;

  if (tbody) tbody.innerHTML = '<tr><td colspan="4" class="py-6 text-center text-slate-400"><i class="fa-solid fa-spinner fa-spin mr-2"></i>Cargando áreas...</td></tr>';
  if (cardsMovil) cardsMovil.innerHTML = '<p class="py-6 text-center text-xs text-slate-400"><i class="fa-solid fa-spinner fa-spin mr-2"></i>Cargando áreas...</p>';

  try {
    const res = await apiFetch('/api/bienes/areas');
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || errData.mensaje || `Error (${res.status})`);
    }
    const areas = await res.json();
    state.areasRegistradas = areas;

    let bienes = Array.isArray(state.bienesCache) ? state.bienesCache : [];
    if (bienes.length === 0) {
      try {
        const resB = await apiFetch('/api/bienes');
        if (resB.ok) {
          const bienesData = await resB.json();
          if (Array.isArray(bienesData)) {
            bienes = bienesData;
            state.bienesCache = bienesData;
          }
        }
      } catch (errB) {
        console.warn('Aviso al obtener bienes para conteo de áreas:', errB.message);
      }
    }

    const conteo = {};
    bienes.forEach(b => {
      const a = (b.unidad_trabajo || '').trim().toUpperCase();
      if (a) conteo[a] = (conteo[a] || 0) + 1;
    });

    if (tbody) tbody.innerHTML = '';
    if (cardsMovil) cardsMovil.innerHTML = '';

    if (!areas || areas.length === 0) {
      if (tbody) tbody.innerHTML = '<tr><td colspan="4" class="py-6 text-center text-slate-400">No hay áreas registradas.</td></tr>';
      if (cardsMovil) cardsMovil.innerHTML = '<p class="py-6 text-center text-xs text-slate-400">No hay áreas registradas.</p>';
      return;
    }

    areas.forEach(area => {
      const cant = conteo[area] || 0;
      const formatoCorto = formatearNombreArea(area);
      const areaSafe = String(area).replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const areaAttr = String(area).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

      if (tbody) {
        const tr = document.createElement('tr');
        tr.className = 'hover:bg-orange-50/30 transition';
        tr.innerHTML = `
          <td class="py-3 px-4 font-bold text-slate-900">
            <i class="fa-solid fa-location-dot text-orange-600 mr-2"></i> ${areaSafe}
          </td>
          <td class="py-3 px-4 text-xs font-semibold text-slate-600">
            ${formatoCorto}
          </td>
          <td class="py-3 px-4 text-center">
            <span class="px-2.5 py-1 rounded-full text-xs font-bold ${cant > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'}">
              ${cant}
            </span>
          </td>
          <td class="py-3 px-4 text-right whitespace-nowrap">
            <button onclick="abrirModalEditarArea('${areaAttr}')" class="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition mr-1" title="Editar / Renombrar">
              <i class="fa-solid fa-pencil"></i> <span class="text-xs font-bold ml-1">Editar</span>
            </button>
            <button onclick="eliminarAreaDesdeTabla('${areaAttr}')" class="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition" title="Eliminar área vacía">
              <i class="fa-solid fa-trash-can"></i>
            </button>
          </td>
        `;
        tbody.appendChild(tr);
      }

      if (cardsMovil) {
        const card = document.createElement('div');
        card.className = 'rounded-2xl border border-slate-200 bg-slate-50/60 p-3 space-y-2.5';
        card.innerHTML = `
          <div class="flex items-start justify-between gap-2">
            <div class="flex items-start gap-2 min-w-0 flex-1">
              <i class="fa-solid fa-location-dot text-orange-600 mt-0.5 shrink-0 text-sm"></i>
              <div class="min-w-0 flex-1">
                <p class="font-bold text-slate-900 text-xs leading-snug break-words">${areaSafe}</p>
                <p class="text-[11px] text-slate-500 mt-0.5">${formatoCorto}</p>
              </div>
            </div>
            <span class="shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${cant > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200/70 text-slate-600'}">
              ${cant} ${cant === 1 ? 'bien' : 'bienes'}
            </span>
          </div>
          <div class="flex items-center gap-2 pt-2 border-t border-slate-200/70">
            <button type="button" onclick="abrirModalEditarArea('${areaAttr}')" class="flex-1 py-1.5 px-3 bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5">
              <i class="fa-solid fa-pencil"></i> Editar
            </button>
            <button type="button" onclick="eliminarAreaDesdeTabla('${areaAttr}')" class="flex-1 py-1.5 px-3 bg-white hover:bg-red-50 text-red-600 border border-red-200 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5">
              <i class="fa-solid fa-trash-can"></i> Eliminar
            </button>
          </div>
        `;
        cardsMovil.appendChild(card);
      }
    });
  } catch (e) {
    console.error('Error al renderizar áreas:', e);
    const msg = (e && e.message) ? e.message : 'No se pudo cargar el catálogo de áreas.';
    if (tbody) tbody.innerHTML = `<tr><td colspan="4" class="py-6 text-center text-red-500 text-xs">${msg}</td></tr>`;
    if (cardsMovil) cardsMovil.innerHTML = `<p class="py-6 text-center text-red-500 text-xs">${msg}</p>`;
  }
}

function filtrarTablaAreas() {
  const query = (document.getElementById('filtro-tabla-areas') ? document.getElementById('filtro-tabla-areas').value : '').toLowerCase().trim();
  const filas = document.querySelectorAll('#tabla-areas-body tr');
  filas.forEach(f => {
    const texto = f.textContent.toLowerCase();
    f.style.display = texto.includes(query) ? '' : 'none';
  });
  const cards = document.querySelectorAll('#lista-areas-cards-movil > div');
  cards.forEach(c => {
    const texto = c.textContent.toLowerCase();
    c.style.display = texto.includes(query) ? '' : 'none';
  });
}

function abrirModalEditarArea(nombre) {
  const modal = document.getElementById('modal-editar-area');
  if (!modal) return;
  document.getElementById('edit-area-original').value = nombre || '';
  document.getElementById('edit-area-actual-display').value = nombre || '';
  document.getElementById('edit-area-nuevo').value = nombre || '';
  modal.classList.remove('hidden');
}

function cerrarModalEditarArea() {
  const modal = document.getElementById('modal-editar-area');
  if (modal) modal.classList.add('hidden');
}

async function guardarEdicionArea(e) {
  if (e && e.preventDefault) e.preventDefault();
  const nombreActual = document.getElementById('edit-area-original').value.trim();
  const nombreNuevo = document.getElementById('edit-area-nuevo').value.trim().toUpperCase();

  if (!nombreActual || !nombreNuevo) {
    mostrarError('Campos Requeridos', 'Ingrese el nuevo nombre para el área.');
    return;
  }

  try {
    const res = await apiFetch(`/api/bienes/areas/${encodeURIComponent(nombreActual)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nombreNuevo })
    });

    const data = await res.json();
    if (!res.ok) {
      mostrarError('Error al Renombrar', data.error || data.mensaje);
      return;
    }

    cerrarModalEditarArea();
    mostrarExito('Área Actualizada', data.mensaje);
    await cargarListaAreas();
    await cargarListaBienes();
    if (state.subtabBaseDatos === 'areas') {
      await renderizarTablaAreas();
    }
  } catch (err) {
    mostrarError('Error de Conexión', err.message);
  }
}

async function eliminarAreaDesdeTabla(nombre) {
  mostrarConfirmacion(
    'Eliminar Área',
    `¿Está seguro de que desea eliminar el área '${nombre}'?\n\nSolo se podrá eliminar si no tiene bienes activos asignados.`,
    async () => {
      try {
        const res = await apiFetch(`/api/bienes/areas/${encodeURIComponent(nombre)}`, {
          method: 'DELETE'
        });
        const data = await res.json();
        if (!res.ok) {
          mostrarError('No se puede eliminar', data.error || data.mensaje);
          return;
        }
        mostrarExito('Área Eliminada', data.mensaje);
        await cargarListaAreas();
        if (state.subtabBaseDatos === 'areas') {
          await renderizarTablaAreas();
        }
      } catch (err) {
        mostrarError('Error de Conexión', err.message);
      }
    },
    'Sí, Eliminar'
  );
}

// ==============================================================================
// EDICIÓN EN FILA DIRECTA (ESTILO EXCEL)
// ==============================================================================
function activarEdicionFila(id) {
  const b = state.bienesCache.find(x => x.id === id);
  if (!b) return;

  if (b.estado === 'DESINCORPORADO') {
    mostrarError('Acción no permitida', 'Un bien desincorporado no puede editarse.');
    return;
  }

  const tr = document.getElementById('fila-bien-' + id);
  if (!tr) return;

  if (!state.filasEnEdicion) state.filasEnEdicion = {};
  state.filasEnEdicion[id] = tr.innerHTML;

  const categorias = (state.catalogoClasificacion || []).filter(c => c.nivel === 'general');
  const catActualCodigo = (b.clasificacion_sudebip || '').split('-')[0].substring(0, 2);
  const catEncontrada = categorias.find(c => c.codigo.startsWith(catActualCodigo));
  const catGeneralVal = catEncontrada ? catEncontrada.codigo : (categorias[0] ? categorias[0].codigo : '');

  tr.className = 'bg-blue-50/60 border-2 border-blue-400 transition';
  tr.innerHTML = `
    <!-- 1. Bien Público / Código -->
    <td class="py-2.5 px-3 font-mono font-bold text-slate-900 align-top">
      <div>${b.bien_publico}</div>
      <div class="text-[10px] text-slate-400">${b.codigo_qr || 'Sin código'}</div>
    </td>

    <!-- 2. Descripción -->
    <td class="py-2.5 px-3 align-top max-w-[230px]">
      <textarea id="inline-desc-${id}" rows="2" class="w-full text-xs p-1.5 bg-white border border-blue-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium">${b.descripcion || ''}</textarea>
    </td>

    <!-- 3. Clasificación (Categoría General y Subclasificación) -->
    <td class="py-2.5 px-3 align-top w-[185px] max-w-[185px]">
      <div class="space-y-1 w-full min-w-0">
        <select id="inline-cat-${id}" onchange="manejarCambioCatInline(${id}, this.value)" class="w-full text-[10px] p-1 bg-white border border-slate-200 rounded font-semibold text-slate-800">
          <option value="">-- Cat. General --</option>
          ${categorias.map(c => `<option value="${c.codigo}" ${c.codigo === catGeneralVal ? 'selected' : ''}>${c.codigo} - ${c.descripcion}</option>`).join('')}
        </select>
        <select id="inline-subcat-${id}" class="w-full text-[10px] p-1 bg-white border border-slate-200 rounded font-semibold text-slate-700">
        </select>
      </div>
    </td>

    <!-- 4. Marca / Modelo / Serial -->
    <td class="py-2.5 px-3 align-top">
      <div class="space-y-1">
        <input type="text" id="inline-marca-${id}" value="${b.marca || ''}" placeholder="Marca" class="w-full text-xs p-1 bg-white border border-slate-200 rounded font-bold text-slate-800">
        <input type="text" id="inline-modelo-${id}" value="${b.modelo || ''}" placeholder="Modelo" class="w-full text-xs p-1 bg-white border border-slate-200 rounded text-slate-700">
        <input type="text" id="inline-serial-${id}" value="${b.serial || ''}" placeholder="Serial" class="w-full text-[11px] font-mono p-1 bg-white border border-slate-200 rounded text-slate-500">
      </div>
    </td>

    <!-- 5. Área / Custodio -->
    <td class="py-2.5 px-3 align-top min-w-[160px]">
      <div class="space-y-1">
        <select id="inline-area-${id}" class="w-full text-xs p-1 bg-white border border-slate-200 rounded font-bold uppercase truncate">
          ${(state.areasRegistradas || []).map(a => `<option value="${a}" ${a.trim().toUpperCase() === (b.unidad_trabajo || '').trim().toUpperCase() ? 'selected' : ''}>${formatearNombreArea(a)}</option>`).join('')}
        </select>
        <input type="text" id="inline-resp-${id}" list="dl-responsables-compartido" value="${b.responsable_uso || ''}" placeholder="Custodio de uso" class="w-full text-xs p-1 bg-white border border-slate-200 rounded text-slate-700">
      </div>
    </td>

    <!-- 6. Estado -->
    <td class="py-2.5 px-3 text-center align-top">
      <select id="inline-estado-${id}" class="text-[10px] font-bold p-1 bg-white border border-slate-200 rounded">
        <option value="OPERATIVO" ${b.estado === 'OPERATIVO' ? 'selected' : ''}>OPERATIVO</option>
        <option value="INOPERATIVO" ${b.estado === 'INOPERATIVO' ? 'selected' : ''}>INOPERATIVO</option>
      </select>
    </td>

    <!-- 7. Acciones (Guardar / Cancelar) -->
    <td class="py-2.5 px-3 text-right whitespace-nowrap align-middle">
      <div class="flex items-center justify-end gap-1">
        <button onclick="guardarEdicionFila(${id})" class="p-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-xs transition" title="Guardar cambios">
          <i class="fa-solid fa-check"></i>
        </button>
        <button onclick="cancelarEdicionFila(${id})" class="p-2 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl shadow-xs transition" title="Cancelar">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>
    </td>
  `;

  const selCat = document.getElementById('inline-cat-' + id);
  const selSub = document.getElementById('inline-subcat-' + id);
  if (selSub) {
    estructurarOpcionesSubclasificacion(catGeneralVal, selSub, b.clasificacion_sudebip);
  }
  if (selCat) inicializarSelectConBuscador(selCat, { placeholder: '-- Cat. General --' });
  if (selSub) inicializarSelectConBuscador(selSub, { placeholder: '-- Subclasificación --' });
}

function manejarCambioCatInline(id, catCodigo) {
  const selSub = document.getElementById('inline-subcat-' + id);
  if (selSub) {
    estructurarOpcionesSubclasificacion(catCodigo, selSub, '');
  }
}

async function guardarEdicionFila(id) {
  const desc = document.getElementById('inline-desc-' + id);
  const subcat = document.getElementById('inline-subcat-' + id);
  const marca = document.getElementById('inline-marca-' + id);
  const modelo = document.getElementById('inline-modelo-' + id);
  const serial = document.getElementById('inline-serial-' + id);
  const area = document.getElementById('inline-area-' + id);
  const resp = document.getElementById('inline-resp-' + id);
  const estado = document.getElementById('inline-estado-' + id);

  if (!desc || !marca || !modelo || !serial) return;

  const datosActualizados = {
    descripcion: desc.value.trim(),
    clasificacion_sudebip: subcat && subcat.value ? subcat.value : undefined,
    marca: marca.value.trim(),
    modelo: modelo.value.trim(),
    serial: serial.value.trim(),
    unidad_trabajo: area ? area.value.trim() : undefined,
    responsable_uso: resp ? resp.value.trim() : undefined,
    estado: estado ? estado.value : undefined
  };

  try {
    const res = await apiFetch(`/api/bienes/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(datosActualizados)
    });

    const data = await res.json();
    if (!res.ok) {
      mostrarError('Error al Actualizar', data.error || data.mensaje);
      return;
    }

    delete state.filasEnEdicion[id];
    mostrarExito('Bien Modificado', 'Los datos del bien han sido actualizados en la fila exitosamente.');
    await cargarListaBienes();
    await cargarDashboard();
  } catch (err) {
    mostrarError('Error de Conexión', err.message);
  }
}

function cancelarEdicionFila(id) {
  if (state.filasEnEdicion && state.filasEnEdicion[id]) {
    const tr = document.getElementById('fila-bien-' + id);
    if (tr) {
      tr.className = 'hover:bg-orange-50/30 transition';
      tr.innerHTML = state.filasEnEdicion[id];
    }
    delete state.filasEnEdicion[id];
  } else {
    cargarListaBienes();
  }
}

function toggleFiltroInconsistencias() {
  state.filtroAlertasActivo = !state.filtroAlertasActivo;
  const btn = document.getElementById('btn-filtro-alertas');
  if (state.filtroAlertasActivo) {
    btn.className = 'px-3 py-2 bg-amber-500 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap shadow-sm';
  } else {
    btn.className = 'px-3 py-2 bg-slate-100 hover:bg-orange-50 text-slate-700 hover:text-orange-600 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap';
  }
  cargarListaBienes();
}

async function cargarListaBienes() {
  const tbody = document.getElementById('tabla-bienes-body');
  const contador = document.getElementById('contador-bienes');
  const busqueda = document.getElementById('filtro-busqueda') ? document.getElementById('filtro-busqueda').value.trim() : '';
  const estado = document.getElementById('filtro-estado') ? document.getElementById('filtro-estado').value : 'TODOS';
  const area = document.getElementById('filtro-area') ? document.getElementById('filtro-area').value : 'TODAS';
  const responsable = document.getElementById('filtro-responsable') ? document.getElementById('filtro-responsable').value : 'TODOS';

  tbody.innerHTML = '<tr><td colspan="7" class="py-8 text-center text-slate-400"><i class="fa-solid fa-spinner fa-spin mr-2"></i>Cargando inventario...</td></tr>';

  try {
    let url = `/api/bienes?busqueda=${encodeURIComponent(busqueda)}&estado=${encodeURIComponent(estado)}&unidad_trabajo=${encodeURIComponent(area)}&responsable=${encodeURIComponent(responsable)}`;
    if (state.filtroAlertasActivo) {
      url += '&solo_inconsistencias=true';
    }
    if (state.filtroClasificacion) {
      url += `&clasificacion=${encodeURIComponent(state.filtroClasificacion)}`;
    }

    const res = await apiFetch(url);
    if (!res.ok) return;
    const bienes = await res.json();
    state.bienesCache = bienes;

    contador.textContent = `Mostrando ${bienes.length} bienes muebles`;
    tbody.innerHTML = '';
    const cardsMovil = document.getElementById('lista-bienes-cards-movil');
    if (cardsMovil) cardsMovil.innerHTML = '';

    if (bienes.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="py-8 text-center text-slate-400">No se encontraron bienes con los criterios seleccionados.</td></tr>';
      if (cardsMovil) {
        cardsMovil.innerHTML = '<div class="p-6 text-center text-slate-400 text-xs bg-white rounded-2xl border border-slate-200">No se encontraron bienes con los criterios seleccionados.</div>';
      }
      return;
    }

    bienes.forEach(b => {
      // Estado badge común
      const badgeEstado = b.estado === 'OPERATIVO'
        ? '<span class="px-2 py-0.5 rounded-md font-bold text-[10px] bg-emerald-100 text-emerald-800">OPERATIVO</span>'
        : '<span class="px-2 py-0.5 rounded-md font-bold text-[10px] bg-amber-100 text-amber-800">INOPERATIVO</span>';

      let badgeAlerta = '';
      if (b.inconsistencias && b.inconsistencias !== '' && b.inconsistencias !== '[]') {
        let detalleAlerta = 'Inconsistencia detectada en carga Excel';
        try {
          const parsed = JSON.parse(b.inconsistencias);
          if (Array.isArray(parsed) && parsed.length > 0) {
            detalleAlerta = parsed.map(item => `• ${item}`).join('\n');
          } else if (typeof parsed === 'string' && parsed.trim()) {
            detalleAlerta = parsed.trim();
          }
        } catch {
          if (typeof b.inconsistencias === 'string' && b.inconsistencias.trim()) {
            detalleAlerta = b.inconsistencias.trim();
          }
        }
        badgeAlerta = `<button type="button" onclick="verFichaBien(${b.id})" class="text-amber-500 hover:text-amber-600 ml-1.5 cursor-pointer align-middle" title="${escapeHtml(detalleAlerta)}" aria-label="${escapeHtml(detalleAlerta)}"><i class="fa-solid fa-triangle-exclamation"></i></button>`;
      }

      const badgePeriferico = b.es_periferico
        ? '<span class="text-[9px] px-1.5 py-0.5 bg-purple-100 text-purple-700 font-semibold rounded ml-1">Periférico</span>'
        : '';

      // 1. Fila para tabla Desktop
      const tr = document.createElement('tr');
      tr.id = 'fila-bien-' + b.id;
      tr.className = 'hover:bg-orange-50/30 transition';
      tr.innerHTML = `
        <td class="py-3 px-4 font-mono font-bold text-slate-900">
          ${b.bien_publico} ${badgeAlerta}
          <div class="text-[10px] text-slate-400 font-normal">${b.codigo_qr || 'Sin código'}</div>
        </td>
        <td class="py-3 px-4 font-medium text-slate-800 max-w-xs truncate" title="${b.descripcion}">
          ${b.descripcion} ${badgePeriferico}
        </td>
        <td class="py-3 px-4 text-slate-500 font-mono text-[11px]">
          ${b.clasificacion_sudebip}
        </td>
        <td class="py-3 px-4 text-slate-600">
          <div><strong class="text-slate-800">${b.marca}</strong> ${b.modelo}</div>
          <div class="text-[10px] text-slate-400 font-mono">SN: ${b.serial}</div>
        </td>
        <td class="py-3 px-4 text-slate-700">
          <div class="font-bold uppercase text-[11px] text-slate-800">${b.unidad_trabajo}</div>
          <div class="text-[10px] text-slate-500">${b.responsable_uso || '<em class="text-slate-400">Sin asignar</em>'}</div>
        </td>
        <td class="py-3 px-4 text-center">
          ${badgeEstado}
        </td>
        <td class="py-3 px-4 text-right whitespace-nowrap">
          <button onclick="activarEdicionFila(${b.id})" class="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition mr-1" title="Edición rápida en fila (estilo Excel)">
            <i class="fa-solid fa-pencil"></i>
          </button>
          <button onclick="verFichaBien(${b.id})" class="p-1.5 text-slate-400 hover:text-orange-600 hover:bg-orange-50 rounded-lg transition" title="Ver ficha completa">
            <i class="fa-solid fa-arrow-up-right-from-square"></i>
          </button>
        </td>
      `;
      tbody.appendChild(tr);

      // 2. Tarjeta limpia y vertical para Móvil (sin scroll horizontal)
      if (cardsMovil) {
        const card = document.createElement('div');
        card.id = 'card-bien-' + b.id;
        card.className = 'bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs space-y-2.5 transition hover:border-orange-300';
        card.innerHTML = `
          <!-- Cabecera de la tarjeta: Bien público, estado y alertas -->
          <div class="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
            <div class="flex items-center gap-1.5 min-w-0">
              <span class="font-mono font-bold text-xs text-slate-900 truncate">${b.bien_publico}</span>
              ${badgeAlerta}
              ${badgePeriferico}
            </div>
            <div>${badgeEstado}</div>
          </div>

          <!-- Descripción principal -->
          <div>
            <p class="text-xs font-bold text-slate-800 line-clamp-2">${b.descripcion}</p>
            <div class="flex items-center gap-2 mt-0.5 text-[10px] text-slate-400 font-mono">
              <span><i class="fa-solid fa-barcode mr-1"></i>${b.codigo_qr || 'Sin código'}</span>
              <span>•</span>
              <span class="truncate">${b.clasificacion_sudebip || 'Sin clasificación'}</span>
            </div>
          </div>

          <!-- Detalles en cuadrícula móvil -->
          <div class="grid grid-cols-2 gap-2 text-[11px] bg-slate-50 p-2.5 rounded-xl border border-slate-100">
            <div>
              <span class="text-[9px] uppercase font-bold text-slate-400 block">Marca / Modelo:</span>
              <p class="font-semibold text-slate-700 truncate">${b.marca || '-'} ${b.modelo || ''}</p>
              <p class="text-[9px] font-mono text-slate-400 truncate">SN: ${b.serial || '-'}</p>
            </div>
            <div>
              <span class="text-[9px] uppercase font-bold text-slate-400 block">Ubicación / Responsable:</span>
              <p class="font-bold text-slate-800 uppercase truncate">${b.unidad_trabajo || '-'}</p>
              <p class="text-[10px] text-slate-500 truncate">${b.responsable_uso || 'Sin asignar'}</p>
            </div>
          </div>

          <!-- Botón de acción en Móvil: Ver Ficha completa (se elimina Edición Rápida en móvil según instrucción) -->
          <div class="pt-1">
            <button onclick="verFichaBien(${b.id})" class="w-full py-2.5 px-3 bg-orange-50 hover:bg-orange-100 text-orange-700 font-bold text-xs rounded-xl border border-orange-200 transition flex items-center justify-center gap-2 shadow-xs">
              <i class="fa-solid fa-arrow-up-right-from-square"></i> Ver Ficha del Bien
            </button>
          </div>
        `;
        cardsMovil.appendChild(card);
      }
    });

  } catch (error) {
    console.error('Error al listar bienes:', error);
  }
}

let _dropdownBuscadorActivo = null;

function normalizarTextoBuscadorSelect(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function cerrarDropdownBuscadorActivo() {
  if (_dropdownBuscadorActivo) {
    _dropdownBuscadorActivo.cleanup();
    _dropdownBuscadorActivo = null;
  }
}

function sincronizarBuscadorSelect(selectEl) {
  if (!selectEl || !selectEl._buscadorBtn) return;
  const btn = selectEl._buscadorBtn;
  const labelEl = btn.querySelector('[data-buscador-label]');
  const selectedOpt = selectEl.options[selectEl.selectedIndex];
  const texto = selectedOpt ? selectedOpt.textContent : (selectEl.dataset.buscadorPlaceholder || '-- Seleccione --');
  if (labelEl) {
    labelEl.textContent = texto;
    labelEl.title = texto;
  }
  btn.disabled = !!selectEl.disabled;
  if (selectEl.disabled) {
    btn.classList.add('opacity-60', 'cursor-not-allowed');
  } else {
    btn.classList.remove('opacity-60', 'cursor-not-allowed');
  }
}

/**
 * Convierte cualquier <select> en un selector desplegable con barra buscadora integrada,
 * manteniendo sincronizado el <select> original (valor, disabled, eventos change).
 */
function inicializarSelectConBuscador(selectEl, opciones = {}) {
  if (!selectEl) return;
  if (opciones.placeholder) {
    selectEl.dataset.buscadorPlaceholder = opciones.placeholder;
  }
  if (selectEl.dataset.buscadorInit === '1') {
    sincronizarBuscadorSelect(selectEl);
    return;
  }
  selectEl.dataset.buscadorInit = '1';

  // Ocultar visualmente sin usar display:none para no romper validación HTML5 'required'
  selectEl.style.position = 'absolute';
  selectEl.style.width = '1px';
  selectEl.style.height = '1px';
  selectEl.style.opacity = '0';
  selectEl.style.pointerEvents = 'none';
  selectEl.tabIndex = -1;

  const btn = document.createElement('button');
  btn.type = 'button';
  const baseClasses = (selectEl.className || '')
    .replace(/\bhidden\b/g, '')
    .trim();
  btn.className = `${baseClasses} max-w-full min-w-0 overflow-hidden flex items-center justify-between gap-1.5 text-left cursor-pointer`;
  btn.innerHTML = `
    <span data-buscador-label class="truncate flex-1 min-w-0 block"></span>
    <i class="fa-solid fa-chevron-down text-[9px] text-slate-400 shrink-0"></i>
  `;

  selectEl.parentNode.insertBefore(btn, selectEl.nextSibling);
  selectEl._buscadorBtn = btn;

  const observer = new MutationObserver(() => sincronizarBuscadorSelect(selectEl));
  observer.observe(selectEl, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['disabled']
  });

  sincronizarBuscadorSelect(selectEl);

  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (selectEl.disabled) return;

    if (_dropdownBuscadorActivo && _dropdownBuscadorActivo.selectEl === selectEl) {
      cerrarDropdownBuscadorActivo();
      return;
    }

    cerrarDropdownBuscadorActivo();

    const rect = btn.getBoundingClientRect();
    const panelWidth = Math.min(Math.max(rect.width, 320), Math.min(460, window.innerWidth - 16));
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - panelWidth - 8));
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < 260 && rect.top > spaceBelow;

    const panel = document.createElement('div');
    panel.className = 'fixed z-[9999] bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden flex flex-col';
    panel.style.width = `${panelWidth}px`;
    panel.style.left = `${left}px`;
    if (openUp) {
      panel.style.bottom = `${window.innerHeight - rect.top + 4}px`;
    } else {
      panel.style.top = `${rect.bottom + 4}px`;
    }

    panel.innerHTML = `
      <div class="p-2 border-b border-slate-100 bg-slate-50 flex items-center gap-2">
        <i class="fa-solid fa-magnifying-glass text-xs text-slate-400"></i>
        <input type="text" data-buscador-input placeholder="Buscar código o nombre..."
          class="w-full text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-orange-500 text-slate-800">
      </div>
      <div data-buscador-lista class="max-h-64 overflow-y-auto divide-y divide-slate-50 py-1 text-xs"></div>
    `;

    document.body.appendChild(panel);

    const searchInput = panel.querySelector('[data-buscador-input]');
    const listaEl = panel.querySelector('[data-buscador-lista]');

    const grupos = [];
    Array.from(selectEl.children).forEach(child => {
      if (child.tagName === 'OPTGROUP') {
        const items = Array.from(child.children)
          .filter(o => o.tagName === 'OPTION')
          .map(o => ({ value: o.value, text: o.textContent, norm: normalizarTextoBuscadorSelect(o.textContent) }));
        grupos.push({ label: child.label, items });
      } else if (child.tagName === 'OPTION') {
        grupos.push({
          label: null,
          items: [{ value: child.value, text: child.textContent, norm: normalizarTextoBuscadorSelect(child.textContent) }]
        });
      }
    });

    const seleccionarValor = (val) => {
      selectEl.value = val;
      sincronizarBuscadorSelect(selectEl);
      cerrarDropdownBuscadorActivo();
      selectEl.dispatchEvent(new Event('change', { bubbles: true }));
    };

    const renderLista = (filtroRaw) => {
      const q = normalizarTextoBuscadorSelect(filtroRaw);
      const terminos = q ? q.split(/\s+/).filter(Boolean) : [];
      listaEl.innerHTML = '';
      let totalVisibles = 0;

      grupos.forEach(g => {
        const matches = g.items.filter(item => {
          if (terminos.length === 0) return true;
          return terminos.every(t => item.norm.includes(t));
        });
        if (matches.length === 0) return;

        if (g.label) {
          const hdr = document.createElement('div');
          hdr.className = 'px-3 py-1 text-[10px] font-bold uppercase tracking-wide text-slate-400 bg-slate-50/80 sticky top-0';
          hdr.textContent = g.label;
          listaEl.appendChild(hdr);
        }

        matches.forEach(item => {
          totalVisibles++;
          const isSelected = selectEl.value === item.value;
          const optBtn = document.createElement('button');
          optBtn.type = 'button';
          optBtn.dataset.buscadorOption = item.value;
          optBtn.className = `w-full text-left px-3 py-1.5 transition flex items-center justify-between gap-2 ${
            isSelected
              ? 'bg-orange-50 text-orange-700 font-bold'
              : 'text-slate-700 hover:bg-slate-100'
          }`;
          optBtn.innerHTML = `<span class="leading-snug">${escapeHtml(item.text)}</span>${isSelected ? '<i class="fa-solid fa-check text-[10px] text-orange-600 shrink-0"></i>' : ''}`;
          optBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            seleccionarValor(item.value);
          });
          listaEl.appendChild(optBtn);
        });
      });

      if (totalVisibles === 0) {
        listaEl.innerHTML = '<div class="px-3 py-4 text-center text-xs text-slate-400">Sin coincidencias</div>';
      }
    };

    renderLista('');
    setTimeout(() => searchInput.focus(), 10);

    searchInput.addEventListener('input', () => renderLista(searchInput.value));
    searchInput.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        cerrarDropdownBuscadorActivo();
        btn.focus();
      } else if (ev.key === 'Enter') {
        ev.preventDefault();
        const primera = listaEl.querySelector('[data-buscador-option]');
        if (primera) {
          seleccionarValor(primera.dataset.buscadorOption);
        }
      }
    });

    const onOutsideClick = (ev) => {
      if (!panel.contains(ev.target) && !btn.contains(ev.target)) {
        cerrarDropdownBuscadorActivo();
      }
    };
    const onResizeOrScroll = (ev) => {
      if (ev && ev.target && panel.contains(ev.target)) return;
      cerrarDropdownBuscadorActivo();
    };

    document.addEventListener('mousedown', onOutsideClick, true);
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);

    _dropdownBuscadorActivo = {
      selectEl,
      cleanup: () => {
        document.removeEventListener('mousedown', onOutsideClick, true);
        window.removeEventListener('resize', onResizeOrScroll);
        window.removeEventListener('scroll', onResizeOrScroll, true);
        if (panel.parentNode) panel.parentNode.removeChild(panel);
      }
    };
  });
}

async function cargarCatalogoClasificacion() {
  try {
    const res = await apiFetch('/api/catalogo/sudebip');
    if (!res.ok) return;
    const catalogo = await res.json();
    state.catalogoClasificacion = catalogo;

    // Separar categorías generales y subcategorías
    const categorias = catalogo.filter(c => c.nivel === 'general');
    const subcategorias = catalogo.filter(c => c.nivel === 'subcategoria');

    // ---- SELECTOR NUEVO BIEN ----
    // Paso 1: Categoría general
    const selCatNuevo = document.getElementById('nuevo-categoria-general');
    if (selCatNuevo) {
      selCatNuevo.innerHTML = '<option value="">-- Categoría General --</option>';
      categorias.forEach(c => {
        const opt = document.createElement('option');
        opt.value = c.codigo;
        opt.textContent = `${c.codigo} — ${c.descripcion}`;
        selCatNuevo.appendChild(opt);
      });
    }
    // Paso 2: Subcategoría empieza vacío/deshabilitado (se llena al elegir categoría)
    const selSubNuevo = document.getElementById('nuevo-sudebip');
    if (selSubNuevo) {
      selSubNuevo.innerHTML = '<option value="">-- Seleccione categoría primero --</option>';
      selSubNuevo.disabled = true;
    }

    // ---- SELECTOR EDITAR BIEN ----
    const selCatEdit = document.getElementById('edit-categoria-general');
    if (selCatEdit) {
      selCatEdit.innerHTML = '<option value="">-- Categoría General --</option>';
      categorias.forEach(c => {
        const opt = document.createElement('option');
        opt.value = c.codigo;
        opt.textContent = `${c.codigo} — ${c.descripcion}`;
        selCatEdit.appendChild(opt);
      });
    }

    // Inicializar selectores de categoría/subcategoría con barra buscadora integrada
    inicializarSelectConBuscador(selCatNuevo, { placeholder: '-- Categoría General --' });
    inicializarSelectConBuscador(selSubNuevo, { placeholder: '-- Seleccione categoría primero --' });
    inicializarSelectConBuscador(selCatEdit, { placeholder: '-- Categoría General --' });
    inicializarSelectConBuscador(document.getElementById('edit-sudebip'), { placeholder: '-- Subclasificación --' });

    // Cargar responsables en el datalist compartido
    cargarResponsablesEnDatalist();

  } catch (e) {
    console.error('Error al cargar catálogo de clasificación:', e);
  }
}

/**
 * Estructura las subclasificaciones por capas y niveles para cualquier categoría general:
 * Categoría General (Nivel 1) -> Grupo / Subcategoría (Nivel 2 con <optgroup>) -> Detalle (Nivel 3 con <option>)
 * Garantiza que la UI sea legible y guarde exclusivamente el código limpio en la BD.
 */
function estructurarOpcionesSubclasificacion(catCodigo, selSub, valorPreseleccionado = '') {
  if (!selSub) return;

  if (!catCodigo) {
    selSub.innerHTML = '<option value="">-- Seleccione categoría primero --</option>';
    selSub.disabled = true;
    return;
  }

  const prefijo = catCodigo.split('-')[0].substring(0, 2);

  // Filtrar todas las subclasificaciones que pertenecen a esta categoría general
  const subcategorias = state.catalogoClasificacion.filter(c =>
    c.nivel === 'subcategoria' && (c.codigo_padre === catCodigo || c.codigo.startsWith(prefijo))
  );

  if (subcategorias.length === 0) {
    selSub.innerHTML = '<option value="">-- Sin subclasificaciones disponibles --</option>';
    selSub.disabled = true;
    return;
  }

  selSub.innerHTML = '<option value="">-- Seleccione Subclasificación --</option>';

  // Grupos intermedios (Nivel 2): terminan en -0000 o tienen como padre directo a la categoría general
  const gruposNivel2 = subcategorias.filter(c =>
    c.codigo.endsWith('-0000') && c.codigo !== catCodigo
  );

  const agregados = new Set();

  if (gruposNivel2.length > 0) {
    gruposNivel2.forEach(grupo => {
      // Items que descienden de este grupo (Nivel 3: Detalle)
      const prefijoGrupo = grupo.codigo.substring(0, 4);
      const itemsHijos = subcategorias.filter(c =>
        c.codigo !== grupo.codigo &&
        (c.codigo_padre === grupo.codigo || (c.codigo.startsWith(prefijoGrupo) && !c.codigo.endsWith('-0000')))
      );

      const optgroup = document.createElement('optgroup');
      optgroup.label = `${grupo.codigo} — ${grupo.descripcion}`;

      // Opción general del grupo
      const optGen = document.createElement('option');
      optGen.value = grupo.codigo;
      optGen.textContent = `${grupo.codigo} — [General] ${grupo.descripcion}`;
      if (grupo.codigo === valorPreseleccionado) optGen.selected = true;
      optgroup.appendChild(optGen);
      agregados.add(grupo.codigo);

      // Opciones de detalle
      itemsHijos.forEach(hijo => {
        const opt = document.createElement('option');
        opt.value = hijo.codigo;
        opt.textContent = `${hijo.codigo} — ${hijo.descripcion}`;
        if (hijo.codigo === valorPreseleccionado) opt.selected = true;
        optgroup.appendChild(opt);
        agregados.add(hijo.codigo);
      });

      selSub.appendChild(optgroup);
    });
  }

  // Si hay subcategorías que no quedaron dentro de ningún grupo nivel 2
  const restantes = subcategorias.filter(c => !agregados.has(c.codigo));
  if (restantes.length > 0) {
    const optgroupResto = document.createElement('optgroup');
    optgroupResto.label = 'Otras Subclasificaciones Específicas';
    restantes.forEach(r => {
      const opt = document.createElement('option');
      opt.value = r.codigo;
      opt.textContent = `${r.codigo} — ${r.descripcion}`;
      if (r.codigo === valorPreseleccionado) opt.selected = true;
      optgroupResto.appendChild(opt);
    });
    selSub.appendChild(optgroupResto);
  }

  selSub.disabled = false;
  if (valorPreseleccionado) {
    selSub.value = valorPreseleccionado;
  }
  sincronizarBuscadorSelect(selSub);
}

/** Actualiza subcategorías del formulario Nuevo Bien al cambiar categoría general */
function actualizarSubcategoriasNuevo() {
  const catCodigo = document.getElementById('nuevo-categoria-general').value;
  const selSub = document.getElementById('nuevo-sudebip');
  estructurarOpcionesSubclasificacion(catCodigo, selSub);
}

/** Actualiza subcategorías del formulario Editar Bien al cambiar categoría general */
function actualizarSubcategoriasEdit() {
  const catCodigo = document.getElementById('edit-categoria-general').value;
  const selSub = document.getElementById('edit-sudebip');
  estructurarOpcionesSubclasificacion(catCodigo, selSub);
}

/**
 * Cuando se abre el modal de Editar Bien, precarga los selectores de clasificación
 * con los valores actuales del bien (categoría padre + subcategoría).
 */
function precargarClasificacionEdit(codigoSubcategoria) {
  if (!codigoSubcategoria) return;
  const prefijo = codigoSubcategoria.split('-')[0].substring(0, 2);
  const catGeneral = state.catalogoClasificacion.find(c => c.nivel === 'general' && c.codigo.startsWith(prefijo));
  const selCat = document.getElementById('edit-categoria-general');
  if (selCat && catGeneral) {
    selCat.value = catGeneral.codigo;
    sincronizarBuscadorSelect(selCat);
  }
  const selSub = document.getElementById('edit-sudebip');
  if (selSub && catGeneral) {
    estructurarOpcionesSubclasificacion(catGeneral.codigo, selSub, codigoSubcategoria);
  }
}

/** Carga los responsables existentes y puebla el selector del formulario Nuevo Bien */
async function cargarResponsablesEnDatalist() {
  try {
    const res = await apiFetch('/api/bienes/responsables');
    if (!res.ok) return;
    const lista = await res.json();
    state.responsablesRegistrados = Array.isArray(lista) ? lista.filter(r => r && r.trim()) : [];
    poblarSelectResponsables('nuevo-responsable', 'nuevo');
  } catch (e) {
    console.warn('No se pudieron cargar responsables para sugerencias:', e);
  }
}

/**
 * Puebla un <select> de responsables (Nuevo o Editar) con el catálogo y la opción "+ Añadir nuevo responsable..."
 */
function poblarSelectResponsables(selectId, prefix, valorSeleccionado = '') {
  const select = document.getElementById(selectId);
  const nuevoBox = document.getElementById(`${prefix}-responsable-nuevo-box`);
  const nuevoInput = document.getElementById(`${prefix}-responsable-nuevo-input`);
  if (nuevoBox) nuevoBox.classList.add('hidden');
  if (nuevoInput) nuevoInput.value = '';
  if (!select) return;

  const lista = Array.isArray(state.responsablesRegistrados) ? [...state.responsablesRegistrados] : [];
  if (valorSeleccionado && !lista.includes(valorSeleccionado)) {
    lista.push(valorSeleccionado);
    lista.sort((a, b) => a.localeCompare(b));
  }

  select.innerHTML = '<option value="">-- Seleccionar Responsable --</option>';
  lista.forEach(resp => {
    const opt = document.createElement('option');
    opt.value = resp;
    opt.textContent = resp;
    select.appendChild(opt);
  });

  const optNuevo = document.createElement('option');
  optNuevo.value = '__NUEVO__';
  optNuevo.textContent = '+ Añadir nuevo responsable...';
  select.appendChild(optNuevo);

  select.value = valorSeleccionado || '';
}

function manejarCambioResponsableSelect(selectEl, prefix) {
  const nuevoBox = document.getElementById(`${prefix}-responsable-nuevo-box`);
  const nuevoInput = document.getElementById(`${prefix}-responsable-nuevo-input`);
  if (!selectEl || !nuevoBox) return;

  if (selectEl.value === '__NUEVO__') {
    nuevoBox.classList.remove('hidden');
    if (nuevoInput) {
      nuevoInput.value = '';
      nuevoInput.focus();
    }
  } else {
    nuevoBox.classList.add('hidden');
    if (nuevoInput) nuevoInput.value = '';
  }
}

function cancelarNuevoResponsableSelect(prefix) {
  const select = document.getElementById(`${prefix}-responsable`);
  const nuevoBox = document.getElementById(`${prefix}-responsable-nuevo-box`);
  const nuevoInput = document.getElementById(`${prefix}-responsable-nuevo-input`);
  if (nuevoBox) nuevoBox.classList.add('hidden');
  if (nuevoInput) nuevoInput.value = '';
  if (select) select.value = '';
}

/**
 * Ficha detallada de un bien
 */
async function verFichaBien(id) {
  try {
    const res = await apiFetch(`/api/bienes/${id}`);
    if (!res.ok) return;
    const data = await res.json();
    state.bienSeleccionado = data.bien;

    const b = data.bien;
    document.getElementById('edit-bien-id').value = b.id || '';
    document.getElementById('edit-bien-publico').value = b.bien_publico || '';
    document.getElementById('edit-codigo-qr').value = b.codigo_qr || '';
    document.getElementById('edit-descripcion').value = b.descripcion || '';
    // Precargar clasificación en dos niveles (categoría general + subcategoría)
    precargarClasificacionEdit(b.clasificacion_sudebip);
    document.getElementById('edit-marca').value = b.marca || 'NO POSEE';
    document.getElementById('edit-modelo').value = b.modelo || 'NO POSEE';
    document.getElementById('edit-serial').value = b.serial || 'NO POSEE';
    document.getElementById('edit-color').value = b.color || '';
    document.getElementById('edit-costo').value = b.costo || 0.0;
    document.getElementById('edit-estado').value = b.estado || 'OPERATIVO';
    document.getElementById('edit-unidad-trabajo').value = b.unidad_trabajo || '';
    await cargarResponsablesEnFiltro();
    poblarSelectResponsablesEdit(b.responsable_uso || '');
    document.getElementById('edit-observaciones').value = b.observaciones || '';

    const badgeEstado = document.getElementById('detalle-badge-estado');
    badgeEstado.textContent = b.estado;
    badgeEstado.className = b.estado === 'OPERATIVO'
      ? 'px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-100 text-emerald-700'
      : 'px-2.5 py-1 rounded-lg text-xs font-bold bg-amber-100 text-amber-700';

    const alertBox = document.getElementById('detalle-inconsistencias-box');
    const alertLista = document.getElementById('detalle-inconsistencias-lista');
    alertLista.innerHTML = '';
    if (b.inconsistencias && b.inconsistencias !== '' && b.inconsistencias !== '[]') {
      try {
        const inconsistencias = JSON.parse(b.inconsistencias);
        inconsistencias.forEach(inc => {
          const li = document.createElement('li');
          li.textContent = inc;
          alertLista.appendChild(li);
        });
        alertBox.classList.remove('hidden');
      } catch (e) {
        alertBox.classList.add('hidden');
      }
    } else {
      alertBox.classList.add('hidden');
    }

    const secAsociados = document.getElementById('seccion-asociados');
    const listaAsociados = document.getElementById('lista-asociados');
    listaAsociados.innerHTML = '';

    if (data.asociados && data.asociados.length > 0) {
      secAsociados.classList.remove('hidden');
      data.asociados.forEach(asoc => {
        listaAsociados.innerHTML += `
          <div class="flex items-center justify-between p-2 rounded-xl bg-white border border-slate-200">
            <div>
              <p class="font-bold text-slate-800 text-xs">${asoc.descripcion || 'Sin descripción'}</p>
              <span class="text-[10px] text-slate-400 font-mono">SN: ${asoc.serial || 'NO POSEE'} | Cód: ${asoc.codigo_qr || 'Sin código'}</span>
            </div>
            <button onclick="verFichaBien(${asoc.id})" class="text-orange-600 font-bold text-xs hover:underline">
              Ver
            </button>
          </div>
        `;
      });
    } else {
      secAsociados.classList.add('hidden');
    }

    cancelarEdicionConsciente();
    document.getElementById('modal-detalle-bien').classList.remove('hidden');

  } catch (error) {
    console.error('Error al obtener bien:', error);
  }
}

/**
 * Activa la edición consciente y muestra el cintillo visual destacado
 */
function activarModoEdicionConsciente() {
  const campos = [
    'edit-descripcion', 'edit-categoria-general', 'edit-sudebip', 'edit-marca', 'edit-modelo',
    'edit-serial', 'edit-color', 'edit-costo', 'edit-estado',
    'edit-unidad-trabajo', 'edit-responsable', 'edit-observaciones', 'edit-codigo-qr'
  ];

  campos.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.disabled = false;
  });

  // Mostrar cintillo visual y botones
  const cintillo = document.getElementById('cintillo-modo-edicion');
  if (cintillo) cintillo.classList.remove('hidden');
  document.getElementById('botones-edicion-consciente').classList.remove('hidden');
}

function cancelarEdicionConsciente() {
  const campos = [
    'edit-bien-publico', 'edit-descripcion', 'edit-categoria-general', 'edit-sudebip', 'edit-marca', 'edit-modelo',
    'edit-serial', 'edit-color', 'edit-costo', 'edit-estado',
    'edit-unidad-trabajo', 'edit-responsable', 'edit-observaciones', 'edit-codigo-qr'
  ];

  campos.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.disabled = true;
  });

  const cintillo = document.getElementById('cintillo-modo-edicion');
  if (cintillo) cintillo.classList.add('hidden');
  document.getElementById('botones-edicion-consciente').classList.add('hidden');
  const nuevoRespBox = document.getElementById('edit-responsable-nuevo-box');
  if (nuevoRespBox) nuevoRespBox.classList.add('hidden');
}

function poblarSelectResponsablesEdit(valorSeleccionado = '') {
  const select = document.getElementById('edit-responsable');
  const nuevoBox = document.getElementById('edit-responsable-nuevo-box');
  const nuevoInput = document.getElementById('edit-responsable-nuevo-input');
  if (nuevoBox) nuevoBox.classList.add('hidden');
  if (nuevoInput) nuevoInput.value = '';
  if (!select) return;

  const lista = Array.isArray(state.responsablesRegistrados) ? [...state.responsablesRegistrados] : [];
  if (valorSeleccionado && !lista.includes(valorSeleccionado)) {
    lista.push(valorSeleccionado);
    lista.sort((a, b) => a.localeCompare(b));
  }

  select.innerHTML = '<option value="">-- Sin responsable asignado --</option>';
  lista.forEach(resp => {
    const opt = document.createElement('option');
    opt.value = resp;
    opt.textContent = resp;
    select.appendChild(opt);
  });

  const optNuevo = document.createElement('option');
  optNuevo.value = '__NUEVO__';
  optNuevo.textContent = '+ Añadir nuevo responsable...';
  select.appendChild(optNuevo);

  select.value = valorSeleccionado || '';
}

function manejarCambioResponsableEdit(selectEl) {
  const nuevoBox = document.getElementById('edit-responsable-nuevo-box');
  const nuevoInput = document.getElementById('edit-responsable-nuevo-input');
  if (!selectEl || !nuevoBox) return;

  if (selectEl.value === '__NUEVO__') {
    nuevoBox.classList.remove('hidden');
    if (nuevoInput) {
      nuevoInput.value = '';
      nuevoInput.focus();
    }
  } else {
    nuevoBox.classList.add('hidden');
    if (nuevoInput) nuevoInput.value = '';
  }
}

function cancelarNuevoResponsableEdit() {
  const select = document.getElementById('edit-responsable');
  const nuevoBox = document.getElementById('edit-responsable-nuevo-box');
  const nuevoInput = document.getElementById('edit-responsable-nuevo-input');
  if (nuevoBox) nuevoBox.classList.add('hidden');
  if (nuevoInput) nuevoInput.value = '';
  if (select) select.value = '';
}

function cerrarModalDetalle() {
  document.getElementById('modal-detalle-bien').classList.add('hidden');
  cancelarEdicionConsciente();
}

async function guardarEdicionConsciente(e) {
  e.preventDefault();
  const id = document.getElementById('edit-bien-id').value;

  const selectResp = document.getElementById('edit-responsable');
  const nuevoRespInput = document.getElementById('edit-responsable-nuevo-input');
  let responsableFinal = selectResp ? selectResp.value.trim() : '';
  let esNuevoResponsable = false;

  if (responsableFinal === '__NUEVO__') {
    responsableFinal = nuevoRespInput ? nuevoRespInput.value.trim() : '';
    if (!responsableFinal) {
      mostrarError('Responsable Requerido', 'Escriba el nombre del nuevo responsable o seleccione uno de la lista.');
      if (nuevoRespInput) nuevoRespInput.focus();
      return;
    }
    esNuevoResponsable = true;
  }

  if (esNuevoResponsable) {
    try {
      await apiFetch('/api/bienes/responsables', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre: responsableFinal })
      });
    } catch (errResp) {
      console.warn('Aviso al registrar responsable en catálogo:', errResp.message);
    }
  }

  const payload = {
    descripcion: document.getElementById('edit-descripcion').value.trim(),
    // Leer el código de la SUBCATEGORÍA (segundo selector), no la categoría general
    clasificacion_sudebip: document.getElementById('edit-sudebip').value.trim(),
    marca: document.getElementById('edit-marca').value.trim(),
    modelo: document.getElementById('edit-modelo').value.trim(),
    serial: document.getElementById('edit-serial').value.trim(),
    color: document.getElementById('edit-color').value.trim(),
    costo: parseFloat(document.getElementById('edit-costo').value) || 0.0,
    estado: document.getElementById('edit-estado').value,
    unidad_trabajo: document.getElementById('edit-unidad-trabajo').value.trim(),
    responsable_uso: responsableFinal,
    observaciones: document.getElementById('edit-observaciones').value.trim(),
    codigo_qr: document.getElementById('edit-codigo-qr').value.trim() || null
  };

  try {
    const res = await apiFetch(`/api/bienes/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const data = await res.json();
    if (!res.ok) {
      mostrarError('Error al guardar', data.mensaje || data.error);
      return;
    }

    mostrarExito('Guardado con Éxito', 'Las modificaciones se han aplicado y registrado en el historial.');
    cerrarModalDetalle();
    await cargarResponsablesEnFiltro();
    cargarListaBienes();
    cargarDashboard();

  } catch (error) {
    mostrarError('Error', error.message);
  }
}

// ==============================================================================
// 12. ALTA DE NUEVO BIEN
// ==============================================================================
async function abrirModalNuevoBien() {
  document.getElementById('form-nuevo-bien').reset();
  const panelPerif = document.getElementById('panel-asociar-periferico-nuevo');
  if (panelPerif) panelPerif.classList.add('hidden');
  poblarSelectsAreas();
  poblarSelectResponsables('nuevo-responsable', 'nuevo');
  document.getElementById('modal-nuevo-bien').classList.remove('hidden');
  if (!Array.isArray(state.responsablesRegistrados) || state.responsablesRegistrados.length === 0) {
    await cargarResponsablesEnDatalist();
  }
}

function cerrarModalNuevoBien() {
  document.getElementById('modal-nuevo-bien').classList.add('hidden');
}

async function guardarNuevoBien(e) {
  e.preventDefault();

  const payload = {
    bien_publico: document.getElementById('nuevo-bien-publico').value.trim(),
    codigo_qr: document.getElementById('nuevo-codigo-qr').value.trim() || null,
    descripcion: document.getElementById('nuevo-descripcion').value.trim(),
    clasificacion_sudebip: document.getElementById('nuevo-sudebip').value,
    marca: document.getElementById('nuevo-marca').value.trim(),
    modelo: document.getElementById('nuevo-modelo').value.trim(),
    serial: document.getElementById('nuevo-serial').value.trim(),
    color: document.getElementById('nuevo-color').value.trim(),
    costo: parseFloat(document.getElementById('nuevo-costo').value) || 0.0,
    estado: document.getElementById('nuevo-estado').value,
    unidad_trabajo: document.getElementById('nuevo-unidad-trabajo').value.trim() || 'DEPOSITO',
    responsable_uso: (() => {
      const selResp = document.getElementById('nuevo-responsable');
      if (selResp && selResp.value === '__NUEVO__') {
        const inp = document.getElementById('nuevo-responsable-nuevo-input');
        return inp ? inp.value.trim() : '';
      }
      return selResp ? selResp.value.trim() : '';
    })(),
    es_periferico: document.getElementById('nuevo-es-periferico').checked ? 1 : 0
  };

  try {
    const res = await apiFetch('/api/bienes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const data = await res.json();
    if (!res.ok) {
      mostrarError('Error al registrar bien', data.mensaje || data.error);
      return;
    }

    mostrarExito('Bien Registrado', 'El bien mueble ha sido incorporado exitosamente al inventario.');
    cerrarModalNuevoBien();
    cargarListaBienes();
    cargarDashboard();

  } catch (error) {
    mostrarError('Error de Registro', error.message);
  }
}

// ==============================================================================
// 13. LECTOR RÁPIDO DUAL (CÓDIGOS DE BARRAS 1D Y CÓDIGOS QR 2D)
// Soporta QR Code, Code 128, Code 39, Code 93, Codabar, EAN-13, EAN-8, UPC-A, UPC-E e ITF
// mediante BarcodeDetector nativo de alto rendimiento y respaldo universal con Html5Qrcode.
// ==============================================================================
const FORMATOS_BARRAS_NATIVOS = [
  'qr_code',
  'code_128', 'code_39', 'code_93', 'codabar',
  'ean_13', 'ean_8', 'upc_a', 'upc_e', 'itf'
];

state.escanerControlador = null;
state.modalBarrasControlador = null;
state.ocrContexto = 'buscar'; // 'buscar' | 'desincorporar' | 'traslado'
state.qrPendienteAsignar = null; // Código QR escaneado pendiente por vincular

/**
 * Limpia y normaliza el código (de barras o QR) leído por cámara o foto:
 * - Elimina espacios internos/externos y normaliza a mayúsculas.
 * - Detecta códigos QR correlativos (ej: qr001, QR-001 -> QR001).
 * - Si la etiqueta antepone el prefijo "BN" a un número de bien puro (ej: BN480929 -> 480929),
 *   extrae el número limpio, preservando códigos compuestos oficiales como BN-2024-00101.
 */
function limpiarCodigoBarras(raw) {
  let codigo = String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
  // Normalizar códigos QR como QR001, QR-001
  if (/^QR[\-_]?(\d+)$/i.test(codigo)) {
    const match = codigo.match(/^QR[\-_]?(\d+)$/i);
    const num = parseInt(match[1], 10);
    return `QR${String(num).padStart(3, '0')}`;
  }
  if (/^BN[\-_]?\d{4,10}$/.test(codigo)) {
    codigo = codigo.replace(/^BN[\-_]?/, '');
  }
  return codigo;
}

/**
 * Obtiene la lista de formatos compatibles con Html5Qrcode (QR Code y códigos 1D).
 */
function obtenerFormatosBarrasHtml5() {
  if (typeof Html5QrcodeSupportedFormats === 'undefined') return undefined;
  const f = Html5QrcodeSupportedFormats;
  return [
    f.QR_CODE,
    f.CODE_128, f.CODE_39, f.CODE_93, f.CODABAR,
    f.EAN_13, f.EAN_8, f.UPC_A, f.UPC_E, f.ITF
  ].filter(v => v !== undefined);
}

/**
 * Inicia un lector ágil de códigos de barras dentro del contenedor indicado.
 * - Verifica contexto seguro (HTTPS o localhost) requerido por los navegadores móviles.
 * - Solicita enfoque continuo (focusMode: 'continuous') y buena resolución (1280x720).
 * - Prioriza BarcodeDetector nativo y usa Html5Qrcode 1D como respaldo compatible.
 */
async function iniciarMotorBarrasEnElemento(contenedorId, onDetectado, onError) {
  const contenedor = document.getElementById(contenedorId);
  if (!contenedor) return null;

  if (window.isSecureContext === false) {
    const errCtx = new Error('La cámara requiere entorno seguro (HTTPS o localhost). Inicie el servidor con HTTPS o ingrese el número manualmente.');
    if (typeof onError === 'function') onError(errCtx);
    return null;
  }

  // 1. Intentar con API nativa BarcodeDetector (máxima velocidad en Android/Chrome/Edge)
  if ('BarcodeDetector' in window && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    try {
      const soportados = await BarcodeDetector.getSupportedFormats();
      const formatosValidos = FORMATOS_BARRAS_NATIVOS.filter(fmt => soportados.includes(fmt));

      if (formatosValidos.length > 0) {
        const detector = new BarcodeDetector({ formats: formatosValidos });
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: 'environment',
            width: { ideal: 1280 },
            height: { ideal: 720 },
            focusMode: 'continuous'
          }
        });

        // Aplicar enfoque continuo explícito si la cámara del dispositivo lo soporta
        try {
          const track = stream.getVideoTracks()[0];
          const caps = track && typeof track.getCapabilities === 'function' ? track.getCapabilities() : {};
          if (caps.focusMode && caps.focusMode.includes('continuous')) {
            await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] });
          }
        } catch (eFocus) { /* ignorar si el hardware no soporta constraints avanzados */ }

        contenedor.innerHTML = '';
        const video = document.createElement('video');
        video.setAttribute('autoplay', '');
        video.setAttribute('playsinline', '');
        video.muted = true;
        video.className = 'w-full h-full object-cover';
        video.srcObject = stream;
        contenedor.appendChild(video);
        await video.play();

        let activo = true;
        let timer = null;

        const cicloDeteccion = async () => {
          if (!activo) return;
          try {
            if (video.readyState >= 2) {
              const codigos = await detector.detect(video);
              if (codigos && codigos.length > 0 && codigos[0].rawValue) {
                const valor = limpiarCodigoBarras(codigos[0].rawValue);
                if (valor) {
                  activo = false;
                  stream.getTracks().forEach(t => t.stop());
                  onDetectado(valor);
                  return;
                }
              }
            }
          } catch (e) { /* continuar escaneo */ }
          if (activo) timer = setTimeout(cicloDeteccion, 60);
        };

        timer = setTimeout(cicloDeteccion, 100);

        return {
          stop: async () => {
            activo = false;
            if (timer) clearTimeout(timer);
            stream.getTracks().forEach(t => t.stop());
            contenedor.innerHTML = '';
          }
        };
      }
    } catch (errNativo) {
      console.warn('[ESCANER] Respaldo por cámara compatible:', errNativo.message);
    }
  }

  // 2. Respaldo universal compatible con Html5Qrcode configurado solo para códigos de barras 1D
  if (typeof Html5Qrcode !== 'undefined') {
    const formatos = obtenerFormatosBarrasHtml5();
    const lector = new Html5Qrcode(contenedorId, {
      formatsToSupport: formatos,
      verbose: false
    });

    await lector.start(
      { facingMode: 'environment' },
      {
        fps: 15,
        qrbox: { width: 290, height: 130 },
        videoConstraints: {
          facingMode: 'environment',
          width: { ideal: 1280 },
          height: { ideal: 720 },
          focusMode: 'continuous'
        }
      },
      (codigoDecodificado) => {
        const valor = limpiarCodigoBarras(codigoDecodificado);
        if (valor) {
          lector.stop().catch(() => {});
          onDetectado(valor);
        }
      },
      () => {}
    );

    return {
      stop: async () => {
        try { await lector.stop(); } catch (e) {}
      }
    };
  }

  if (typeof onError === 'function') {
    onError(new Error('No hay soporte de cámara disponible en este navegador.'));
  }
  return null;
}

/**
 * Alterna la cámara en la vista principal del Escáner.
 */
function toggleEscanerCamara() {
  if (state.camaraActiva) {
    detenerEscanerCamara();
  } else {
    iniciarEscanerCamara();
  }
}

/**
 * Enciende el lector de códigos de barras en la vista principal (#qr-reader).
 */
async function iniciarEscanerCamara() {
  const readerDiv = document.getElementById('qr-reader');
  const laser = document.getElementById('qr-laser');
  const labelCamara = document.getElementById('label-camara');
  if (!readerDiv) return;

  if (laser) laser.classList.remove('hidden');

  try {
    state.escanerControlador = await iniciarMotorBarrasEnElemento(
      'qr-reader',
      async (codigo) => {
        await detenerEscanerCamara();
        procesarCodigoEscaneado(codigo);
      },
      (err) => { throw err; }
    );
    state.camaraActiva = true;
    if (labelCamara) labelCamara.textContent = 'Detener Cámara';
  } catch (err) {
    if (laser) laser.classList.add('hidden');
    state.camaraActiva = false;
    mostrarError('Cámara No Disponible', 'Verifique los permisos de cámara en el navegador o use la búsqueda manual.');
  }
}

/**
 * Detiene la cámara activa del escáner principal.
 */
async function detenerEscanerCamara() {
  if (state.escanerControlador) {
    await state.escanerControlador.stop();
    state.escanerControlador = null;
  }
  state.camaraActiva = false;
  const laser = document.getElementById('qr-laser');
  const label = document.getElementById('label-camara');
  if (laser) laser.classList.add('hidden');
  if (label) label.textContent = 'Iniciar Cámara';
}

/**
 * Ejecuta la consulta usando el número ingresado manualmente en la vista Escáner.
 */
function buscarCodigoManual() {
  const codigo = document.getElementById('input-codigo-manual').value.trim();
  if (!codigo) {
    mostrarError('Campo Requerido', 'Ingrese el número o código del bien.');
    return;
  }
  procesarCodigoEscaneado(codigo);
}

/**
 * Procesa el código obtenido desde el escáner de barras o entrada manual
 * y ejecuta la búsqueda, ficha, desincorporación o traslado según el contexto.
 */
async function procesarCodigoEscaneado(codigo) {
  if (state.escaneoDesincorporacion) {
    state.escaneoDesincorporacion = false;
    navegarA('desincorporar');
    const inputDesinc = document.getElementById('input-desinc-buscar');
    if (inputDesinc) inputDesinc.value = codigo;
    buscarBienParaDesincorporar();
    return;
  }

  if (state.modoLote) {
    state.modoLote = false;
    navegarA('traslado');
    agregarBienALote(codigo);
    return;
  }

  try {
    const res = await apiFetch(`/api/bienes/buscar?codigo=${encodeURIComponent(codigo)}`);
    const data = await res.json();

    if (!res.ok || !data.encontrado) {
      // 1. Detectar si es un código QR genérico disponible (sin asignar aún)
      if (data && data.es_qr_disponible) {
        abrirModalAsignarQrEscaneado(data.codigo_qr || codigo, 'buscar');
        return;
      }

      mostrarConfirmacion(
        'Código No Registrado',
        `El código '${codigo}' no pertenece a ningún bien activo.\n\n¿Desea registrar un nuevo bien con este código?`,
        () => {
          abrirModalNuevoBien();
          const inputBien = document.getElementById('nuevo-bien-publico');
          if (inputBien) inputBien.value = codigo;
        }
      );
      return;
    }

    verFichaBien(data.bien.id);
  } catch (error) {
    console.error('[ESCANER] Error al procesar código:', error);
  }
}

// ==============================================================================
// 13.1 MODAL RÁPIDO DE ESCANEO DE CÓDIGOS DE BARRAS (CON RESPALDO MANUAL)
// ==============================================================================

/**
 * Abre el modal de escaneo de códigos de barras para el contexto solicitado
 * ('buscar', 'desincorporar' o 'traslado') e inicia la cámara en vivo.
 */
async function iniciarOcrParaContexto(contexto) {
  state.ocrContexto = contexto || 'buscar';
  const modal = document.getElementById('modal-ocr-etiqueta');
  if (modal) modal.classList.remove('hidden');

  const inputConfirmar = document.getElementById('ocr-input-confirmar');
  const fileCam = document.getElementById('ocr-file-camera');
  const fileGal = document.getElementById('ocr-file-gallery');
  const loadingBox = document.getElementById('ocr-loading-box');

  if (inputConfirmar) inputConfirmar.value = '';
  if (fileCam) fileCam.value = '';
  if (fileGal) fileGal.value = '';
  if (loadingBox) loadingBox.classList.add('hidden');

  await detenerCamaraModalBarras();
  try {
    state.modalBarrasControlador = await iniciarMotorBarrasEnElemento(
      'ocr-live-reader',
      async (codigo) => {
        await detenerCamaraModalBarras();
        if (inputConfirmar) inputConfirmar.value = codigo;
        confirmarNumeroOcr();
      },
      (err) => {
        const reader = document.getElementById('ocr-live-reader');
        if (reader) {
          reader.innerHTML = `<span class="px-4 text-center text-slate-300">${err && err.message ? err.message : 'Cámara no disponible. Use "Desde Foto" o ingrese el número abajo.'}</span>`;
        }
      }
    );
  } catch (err) {
    const reader = document.getElementById('ocr-live-reader');
    if (reader) {
      reader.innerHTML = '<span class="px-4 text-center text-slate-300">Active permisos de cámara o ingrese el número manualmente abajo.</span>';
    }
  }
}

/**
 * Alias para desincorporación desde botón compacto.
 */
function iniciarCapturaOcrDesincorporacion() {
  iniciarOcrParaContexto('desincorporar');
}

/**
 * Detiene la cámara del modal rápido de códigos de barras.
 */
async function detenerCamaraModalBarras() {
  if (state.modalBarrasControlador) {
    await state.modalBarrasControlador.stop();
    state.modalBarrasControlador = null;
  }
}

/**
 * Cierra el modal de escaneo y libera la cámara.
 */
function cerrarModalOcr() {
  const modal = document.getElementById('modal-ocr-etiqueta');
  if (modal) modal.classList.add('hidden');
  detenerCamaraModalBarras();
}

/**
 * Decodifica un código de barras desde una imagen tomada con cámara o galería.
 */
async function manejarArchivoOcr(input) {
  if (!input.files || input.files.length === 0) return;
  const file = input.files[0];
  const loadingBox = document.getElementById('ocr-loading-box');
  const loadingTexto = document.getElementById('ocr-loading-texto');
  const inputConfirmar = document.getElementById('ocr-input-confirmar');

  if (loadingBox) loadingBox.classList.remove('hidden');
  if (loadingTexto) loadingTexto.textContent = 'Leyendo código de barras...';

  let codigoDetectado = '';

  // 1. Intentar decodificación rápida nativa con BarcodeDetector sobre la imagen
  if ('BarcodeDetector' in window) {
    try {
      const soportados = await BarcodeDetector.getSupportedFormats();
      const formatosValidos = FORMATOS_BARRAS_NATIVOS.filter(fmt => soportados.includes(fmt));
      if (formatosValidos.length > 0) {
        const detector = new BarcodeDetector({ formats: formatosValidos });
        const bitmap = await createImageBitmap(file);
        const res = await detector.detect(bitmap);
        if (res && res.length > 0 && res[0].rawValue) {
          codigoDetectado = limpiarCodigoBarras(res[0].rawValue);
        }
      }
    } catch (e) { /* continuar con respaldo */ }
  }

  // 2. Respaldo con Html5Qrcode.scanFile si BarcodeDetector no detectó o no está disponible
  if (!codigoDetectado && typeof Html5Qrcode !== 'undefined') {
    try {
      const tmpId = 'ocr-live-reader';
      await detenerCamaraModalBarras();
      const lectorArchivo = new Html5Qrcode(tmpId, {
        formatsToSupport: obtenerFormatosBarrasHtml5(),
        verbose: false
      });
      const res = await lectorArchivo.scanFile(file, false);
      if (res) codigoDetectado = limpiarCodigoBarras(res);
    } catch (e) { /* no se detectó código de barras en la foto */ }
  }

  if (loadingBox) loadingBox.classList.add('hidden');

  if (codigoDetectado) {
    if (inputConfirmar) inputConfirmar.value = codigoDetectado;
    confirmarNumeroOcr();
  } else {
    mostrarNotificacionFlotante('No se detectó un código de barras nítido. Escriba el número manualmente.', 'warning');
    if (inputConfirmar) inputConfirmar.focus();
  }
}

/**
 * Confirma el número escaneado o ingresado manualmente y ejecuta la acción correspondiente.
 */
function confirmarNumeroOcr() {
  const inputConfirmar = document.getElementById('ocr-input-confirmar');
  const codigo = inputConfirmar ? inputConfirmar.value.trim() : '';

  if (!codigo) {
    mostrarError('Número Requerido', 'Por favor, escanee el código de barras o ingrese el número del bien.');
    return;
  }

  cerrarModalOcr();

  if (state.ocrContexto === 'desincorporar') {
    navegarA('desincorporar');
    const inputDesinc = document.getElementById('input-desinc-buscar');
    if (inputDesinc) inputDesinc.value = codigo;
    buscarBienParaDesincorporar();
  } else if (state.ocrContexto === 'traslado') {
    navegarA('traslado');
    agregarBienALote(codigo);
  } else if (state.ocrContexto === 'asociar_nuevo') {
    const inputTarget = document.getElementById('nuevo-asociar-target-bien');
    if (inputTarget) inputTarget.value = codigo;
    ejecutarAsociacionPerifericoInline();
  } else {
    procesarCodigoEscaneado(codigo);
  }
}

// ==============================================================================
// 13.2 GENERADOR E IMPRESIÓN DE CÓDIGOS QR GENÉRICOS (2.5x2.5 cm) Y VINCULACIÓN
// ==============================================================================
state.subvistaEscaner = 'camara'; // 'camara' | 'generador'
state.qrEstadoCache = null;
state.bienVerificadoParaQr = null;

/**
 * Cambia la sub-pestaña activa dentro del módulo Escáner ('camara' o 'generador')
 */
function cambiarSubvistaEscaner(subvista) {
  state.subvistaEscaner = subvista;
  const subCamara = document.getElementById('subview-escaner-camara');
  const subGenerador = document.getElementById('subview-escaner-generador');
  const tabCamara = document.getElementById('tab-sub-escaner-camara');
  const tabGenerador = document.getElementById('tab-sub-escaner-generador');

  if (subvista === 'camara') {
    if (subCamara) subCamara.classList.remove('hidden');
    if (subGenerador) subGenerador.classList.add('hidden');

    if (tabCamara) {
      tabCamara.className = 'flex-1 sm:flex-none min-w-0 py-1.5 sm:py-2 px-2 sm:px-3.5 text-[11px] sm:text-xs font-bold rounded-xl transition flex items-center justify-center gap-1.5 bg-orange-600 text-white shadow-xs';
    }
    if (tabGenerador) {
      tabGenerador.className = 'flex-1 sm:flex-none min-w-0 py-1.5 sm:py-2 px-2 sm:px-3.5 text-[11px] sm:text-xs font-bold rounded-xl transition flex items-center justify-center gap-1.5 text-slate-600 hover:text-slate-900';
    }
  } else {
    // Si la cámara estaba encendida, detenerla para liberar recursos
    if (state.camaraActiva) {
      detenerEscanerCamara();
    }
    if (subCamara) subCamara.classList.add('hidden');
    if (subGenerador) subGenerador.classList.remove('hidden');

    if (tabCamara) {
      tabCamara.className = 'flex-1 sm:flex-none min-w-0 py-1.5 sm:py-2 px-2 sm:px-3.5 text-[11px] sm:text-xs font-bold rounded-xl transition flex items-center justify-center gap-1.5 text-slate-600 hover:text-slate-900';
    }
    if (tabGenerador) {
      tabGenerador.className = 'flex-1 sm:flex-none min-w-0 py-1.5 sm:py-2 px-2 sm:px-3.5 text-[11px] sm:text-xs font-bold rounded-xl transition flex items-center justify-center gap-1.5 bg-orange-600 text-white shadow-xs';
    }

    cargarEstadoQr();
    cargarListadoQr();
  }
}

/**
 * Consulta las estadísticas de QRs y el próximo código correlativo
 */
async function cargarEstadoQr() {
  try {
    const res = await apiFetch('/api/qr/estado');
    if (!res.ok) return;
    const data = await res.json();
    state.qrEstadoCache = data;

    const elDisp = document.getElementById('stat-qr-disponibles');
    const elAsig = document.getElementById('stat-qr-asignados');
    const elTot = document.getElementById('stat-qr-total');
    const elProx = document.getElementById('label-qr-proximo');

    if (elDisp) elDisp.textContent = data.disponibles || 0;
    if (elAsig) elAsig.textContent = data.asignados || 0;
    if (elTot) elTot.textContent = data.total || 0;
    if (elProx) elProx.textContent = data.siguiente_codigo || 'QR001';

    actualizarRangoQrGeneracion();
  } catch (error) {
    console.error('[QR] Error al cargar estado:', error);
  }
}

/**
 * Ajusta la cantidad de QRs mediante las flechitas o botones - y +
 */
function ajustarContadorQr(delta) {
  const input = document.getElementById('input-cantidad-qr');
  if (!input) return;
  let val = parseInt(input.value, 10) || 10;
  val = Math.max(1, Math.min(500, val + delta));
  input.value = val;
  actualizarRangoQrGeneracion();
}

/**
 * Fija un valor preestablecido en el contador (10, 20, 30, 50)
 */
function fijarCantidadQr(cantidad) {
  const input = document.getElementById('input-cantidad-qr');
  if (!input) return;
  input.value = Math.max(1, Math.min(500, cantidad));
  actualizarRangoQrGeneracion();
}

/**
 * Calcula y actualiza en tiempo real el texto del rango correlativo a generar
 */
function actualizarRangoQrGeneracion() {
  const input = document.getElementById('input-cantidad-qr');
  const labelRango = document.getElementById('label-qr-rango');
  const labelProx = document.getElementById('label-qr-proximo');
  if (!input || !labelRango) return;

  const cantidad = Math.max(1, Math.min(500, parseInt(input.value, 10) || 10));
  const inicioNum = state.qrEstadoCache ? state.qrEstadoCache.siguiente_numero : 1;
  const finNum = inicioNum + cantidad - 1;

  const codigoInicio = `QR${String(inicioNum).padStart(3, '0')}`;
  const codigoFin = `QR${String(finNum).padStart(3, '0')}`;

  if (labelProx) labelProx.textContent = codigoInicio;
  labelRango.textContent = `${codigoInicio} al ${codigoFin} (${cantidad} etiquetas)`;
}

/**
 * Genera el lote de códigos QR en el servidor y abre inmediatamente la vista
 * imprimible de etiquetas PDF a escala oficial de 2.5 x 2.5 cm
 */
async function generarEImprimirQr() {
  const input = document.getElementById('input-cantidad-qr');
  const btn = document.getElementById('btn-generar-imprimir-qr');
  const cantidad = Math.max(1, Math.min(500, parseInt(input ? input.value : '10', 10) || 10));

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Generando etiquetas...';
  }

  try {
    const res = await apiFetch('/api/qr/generar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cantidad, prefijo: 'QR' })
    });
    const data = await res.json();

    if (!res.ok || !data.success) {
      mostrarError('Error al Generar', data.mensaje || data.error || 'No se pudo generar el lote de códigos QR.');
      return;
    }

    mostrarNotificacionFlotante(`Lote de ${cantidad} códigos QR (${data.rango.desde} al ${data.rango.hasta}) generado con éxito.`, 'success');

    // Actualizar estado y tabla
    await cargarEstadoQr();
    await cargarListadoQr();

    // Abrir ventana de impresión / PDF con medidas exactas de 2.5 x 2.5 cm
    abrirVentanaImpresionQr(`desde=${encodeURIComponent(data.rango.desde)}&hasta=${encodeURIComponent(data.rango.hasta)}`);
  } catch (error) {
    mostrarError('Error al Generar Etiquetas', error.message || 'Ocurrió un error inesperado al generar las etiquetas.');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-print text-sm"></i> <span>Generar e Imprimir Etiquetas (PDF 2.5x2.5 cm)</span>';
    }
  }
}

/**
 * Genera y registra el lote de códigos QR solo en la base de datos sin disparar impresión
 */
async function generarLoteQrSoloBd() {
  const input = document.getElementById('input-cantidad-qr');
  const btn = document.getElementById('btn-generar-solo-bd');
  const cantidad = Math.max(1, Math.min(500, parseInt(input ? input.value : '10', 10) || 10));

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Registrando...';
  }

  try {
    const res = await apiFetch('/api/qr/generar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cantidad, prefijo: 'QR' })
    });
    const data = await res.json();

    if (!res.ok || !data.success) {
      mostrarError('Error al Registrar', data.mensaje || data.error || 'No se pudo registrar el lote de códigos QR.');
      return;
    }

    mostrarNotificacionFlotante(`Se registraron ${cantidad} códigos QR (${data.rango.desde} al ${data.rango.hasta}) como disponibles.`, 'success');
    await cargarEstadoQr();
    await cargarListadoQr();
  } catch (error) {
    mostrarError('Error al Registrar Códigos', error.message || 'Ocurrió un error inesperado.');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-database text-slate-500"></i> <span>Solo Registrar en BD</span>';
    }
  }
}

// ==============================================================================
// 13.2.1 GESTIÓN DE REIMPRESIÓN Y CATÁLOGO DE CÓDIGOS QR
// ==============================================================================
state.qrSeleccionadosParaReimprimir = new Set();
state.qrItemsCache = [];
let temporizadorDebounceConsultaQr = null;

/**
 * Formatea un número entero a código QR institucional (ej: 1 -> QR001, 3 -> QR003)
 */
function formatearNumeroAQr(num) {
  const n = parseInt(num, 10);
  if (isNaN(n) || n < 1) return '';
  return `QR${String(n).padStart(3, '0')}`;
}

/**
 * Consulta en tiempo real los datos del código QR o rango tipeado en Desde / Hasta
 */
function consultarQrReimpresionDebounced() {
  clearTimeout(temporizadorDebounceConsultaQr);
  temporizadorDebounceConsultaQr = setTimeout(consultarQrParaReimpresionInput, 300);
}

async function consultarQrParaReimpresionInput() {
  const inputDesde = document.getElementById('input-reimprimir-desde');
  const inputHasta = document.getElementById('input-reimprimir-hasta');
  const box = document.getElementById('box-info-reimpresion');
  if (!inputDesde || !box) return;

  const rawDesde = inputDesde.value.trim();
  const rawHasta = inputHasta ? inputHasta.value.trim() : '';

  if (!rawDesde) {
    box.classList.add('hidden');
    box.innerHTML = '';
    return;
  }

  const numDesde = parseInt(rawDesde, 10);
  const codDesde = formatearNumeroAQr(numDesde);
  if (!codDesde) {
    box.classList.add('hidden');
    box.innerHTML = '';
    return;
  }

  // Si Hasta tiene un número válido, mostrar vista previa de rango
  if (rawHasta !== '') {
    const numHasta = parseInt(rawHasta, 10);
    const codHasta = formatearNumeroAQr(numHasta);
    if (!codHasta || numHasta < numDesde) {
      box.className = 'p-3.5 rounded-xl border border-amber-200 bg-amber-50/90 text-amber-900 text-xs block';
      box.innerHTML = `
        <div class="flex items-start gap-2.5">
          <i class="fa-solid fa-triangle-exclamation text-amber-600 text-sm mt-0.5 shrink-0"></i>
          <div>
            <p class="font-bold">Rango inválido</p>
            <p class="text-slate-600 mt-0.5">El número <strong>Hasta</strong> debe ser mayor o igual al número <strong>Desde</strong>.</p>
          </div>
        </div>
      `;
      return;
    }

    box.className = 'p-3.5 rounded-xl border border-blue-200 bg-blue-50/80 text-blue-900 text-xs block';
    box.innerHTML = `
      <div class="flex items-start gap-2.5">
        <i class="fa-solid fa-layer-group text-blue-600 text-sm mt-0.5 shrink-0"></i>
        <div>
          <p class="font-bold">Rango para reimpresión: ${codDesde} al ${codHasta}</p>
          <p class="text-slate-600 mt-0.5">Se generará una cuadrícula organizada de ${(numHasta - numDesde + 1)} etiqueta(s) tamaño 2.5x2.5 cm lista para imprimir o guardar como PDF.</p>
        </div>
      </div>
    `;
    return;
  }

  // Si Hasta está vacío: consultar código individual al servidor
  try {
    const res = await apiFetch(`/api/qr/consultar?codigo=${encodeURIComponent(codDesde)}`);
    if (!res.ok) {
      box.classList.add('hidden');
      return;
    }
    const data = await res.json();
    if (!data.success) {
      box.classList.add('hidden');
      return;
    }

    if (data.estado === 'ASIGNADO' && data.bien) {
      box.className = 'p-3.5 rounded-xl border border-blue-200 bg-blue-50/90 text-blue-950 text-xs block';
      box.innerHTML = `
        <div class="flex items-start gap-2.5">
          <i class="fa-solid fa-circle-check text-blue-600 text-base mt-0.5 shrink-0"></i>
          <div>
            <div class="flex items-center gap-2">
              <span class="font-mono font-black text-blue-700 bg-blue-100 px-2 py-0.5 rounded-md">${data.codigo}</span>
              <span class="font-bold text-slate-800">Vinculado al Bien Nº ${data.bien.bien_publico}</span>
            </div>
            <p class="text-slate-700 font-semibold mt-1">${data.bien.descripcion || 'Sin descripción'}</p>
            <p class="text-[11px] text-slate-500 mt-0.5"><i class="fa-solid fa-location-dot"></i> ${data.bien.unidad_trabajo || 'Área no especificada'} • Custodio: ${data.bien.responsable_uso || 'Sin asignar'}</p>
            <div class="mt-2 text-[11px] text-blue-800 bg-white/80 p-2 rounded-lg border border-blue-100">
              <i class="fa-solid fa-circle-info text-blue-600"></i>
              <strong>Comportamiento del escáner:</strong> Al reimprimir esta etiqueta física y escanearla, el sistema abrirá de forma automática la ficha de este bien.
            </div>
          </div>
        </div>
      `;
    } else {
      box.className = 'p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/90 text-emerald-950 text-xs block';
      box.innerHTML = `
        <div class="flex items-start gap-2.5">
          <i class="fa-solid fa-circle-info text-emerald-600 text-base mt-0.5 shrink-0"></i>
          <div>
            <div class="flex items-center gap-2">
              <span class="font-mono font-black text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-md">${data.codigo}</span>
              <span class="font-bold text-emerald-800">Código Disponible (Sin Asignar)</span>
            </div>
            <p class="text-slate-600 mt-1">${data.mensaje}</p>
            <div class="mt-2 text-[11px] text-emerald-800 bg-white/80 p-2 rounded-lg border border-emerald-100">
              <i class="fa-solid fa-link text-emerald-600"></i>
              <strong>Comportamiento del escáner:</strong> Al reimprimir esta etiqueta física y escanearla, la app detectará que está libre y le permitirá vincularla a cualquier bien mueble.
            </div>
          </div>
        </div>
      `;
    }
  } catch (err) {
    box.classList.add('hidden');
  }
}

/**
 * Ejecuta la reimpresión desde las casillas numéricas Desde y Hasta
 */
function ejecutarReimpresionQr() {
  const inputDesde = document.getElementById('input-reimprimir-desde');
  const inputHasta = document.getElementById('input-reimprimir-hasta');

  const rawDesde = inputDesde ? inputDesde.value.trim() : '';
  const rawHasta = inputHasta ? inputHasta.value.trim() : '';

  const numDesde = parseInt(rawDesde, 10);
  const codDesde = formatearNumeroAQr(numDesde);
  if (!codDesde) {
    mostrarError('Número Requerido', 'Ingrese un número válido en el campo "Desde" (ej: 1 para QR001).');
    if (inputDesde) inputDesde.focus();
    return;
  }

  // Si Hasta queda vacío, reimprimir únicamente el código correspondiente a Desde
  if (rawHasta === '') {
    abrirVentanaImpresionQr(`codigo=${encodeURIComponent(codDesde)}&reimpresion=1`);
    return;
  }

  const numHasta = parseInt(rawHasta, 10);
  const codHasta = formatearNumeroAQr(numHasta);
  if (!codHasta || numHasta < numDesde) {
    mostrarError('Rango Inválido', 'El número en "Hasta" debe ser mayor o igual al número en "Desde".');
    if (inputHasta) inputHasta.focus();
    return;
  }

  abrirVentanaImpresionQr(`desde=${encodeURIComponent(codDesde)}&hasta=${encodeURIComponent(codHasta)}&reimpresion=1`);
}

/**
 * Reimprime una etiqueta individual desde el listado
 */
function reimprimirQrIndividual(codigo) {
  if (!codigo) return;
  abrirVentanaImpresionQr(`codigo=${encodeURIComponent(codigo)}&reimpresion=1`);
}

/**
 * Abre la ventana o pestaña de impresión de etiquetas PDF (2.5x2.5 cm)
 */
function abrirVentanaImpresionQr(queryParams) {
  const token = state.token || localStorage.getItem('sigr_token') || '';
  const separador = queryParams.includes('?') ? '&' : '?';
  const urlFinal = `/api/qr/imprimir-hoja${separador}${queryParams}${token ? '&token=' + encodeURIComponent(token) : ''}`;
  window.open(urlFinal, '_blank');
}

/**
 * Carga el catálogo de códigos QR registrados en el sistema
 */
async function cargarListadoQr() {
  const tbody = document.getElementById('tabla-qr-items-body');
  const cardsMovil = document.getElementById('lista-qr-cards-movil');
  const select = document.getElementById('select-filtro-qr-estado');
  const inputBuscar = document.getElementById('filtro-buscar-qr-tabla');
  if (!tbody && !cardsMovil) return;

  const estado = select ? select.value : 'TODOS';
  const buscar = inputBuscar ? inputBuscar.value.trim() : '';

  if (tbody) tbody.innerHTML = '<tr><td colspan="5" class="py-4 text-center text-slate-400">Cargando códigos QR...</td></tr>';
  if (cardsMovil) cardsMovil.innerHTML = '<p class="py-4 text-center text-xs text-slate-400">Cargando códigos QR...</p>';

  try {
    const res = await apiFetch(`/api/qr/listar?estado=${encodeURIComponent(estado)}&buscar=${encodeURIComponent(buscar)}&limite=200`);
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || errData.mensaje || 'Error al cargar códigos QR.');
    }
    const data = await res.json();
    const items = data.items || [];
    state.qrItemsCache = items;

    renderizarFilasTablaQr(items);
  } catch (error) {
    console.error('[QR] Error al listar códigos:', error);
    if (tbody) tbody.innerHTML = '<tr><td colspan="5" class="py-4 text-center text-red-500">Error al cargar códigos QR.</td></tr>';
    if (cardsMovil) cardsMovil.innerHTML = '<p class="py-4 text-center text-xs text-red-500">Error al cargar códigos QR.</p>';
  }
}

/**
 * Renderiza las filas en la tabla del catálogo de QRs (desktop) y tarjetas (móvil)
 */
function renderizarFilasTablaQr(items) {
  const tbody = document.getElementById('tabla-qr-items-body');
  const cardsMovil = document.getElementById('lista-qr-cards-movil');
  const checkMaster = document.getElementById('check-qr-todos');
  if (!tbody && !cardsMovil) return;

  if (!items || items.length === 0) {
    if (tbody) tbody.innerHTML = '<tr><td colspan="5" class="py-6 text-center text-slate-400 italic">No se encontraron códigos QR con el criterio seleccionado.</td></tr>';
    if (cardsMovil) cardsMovil.innerHTML = '<p class="py-6 text-center text-xs text-slate-400 italic">No se encontraron códigos QR con el criterio seleccionado.</p>';
    actualizarBarraSeleccionQr();
    return;
  }

  if (tbody) tbody.innerHTML = '';
  if (cardsMovil) cardsMovil.innerHTML = '';

  items.forEach(item => {
    const esAsig = item.estado === 'ASIGNADO';
    const isChecked = state.qrSeleccionadosParaReimprimir.has(item.codigo);

    const badgeEstado = esAsig
      ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-700 shrink-0">Asignado</span>'
      : '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 shrink-0">Disponible</span>';

    const infoBien = esAsig && item.bien_publico
      ? `<div>
           <span class="font-bold text-slate-900">Bien Nº ${item.bien_publico}</span>
           ${item.bien_descripcion ? `<span class="block text-[11px] text-slate-600 truncate max-w-[220px]" title="${item.bien_descripcion}">${item.bien_descripcion}</span>` : ''}
           ${item.bien_unidad_trabajo ? `<span class="block text-[10px] text-slate-400 truncate max-w-[220px]"><i class="fa-solid fa-location-dot text-slate-300"></i> ${item.bien_unidad_trabajo}</span>` : ''}
         </div>`
      : '<span class="text-slate-400 italic">Disponible para asignar</span>';

    const btnVerOAsignar = esAsig && item.bien_id
      ? `<button onclick="verFichaBien(${item.bien_id})" class="p-1.5 text-slate-400 hover:text-orange-600 hover:bg-orange-50 rounded-lg transition" title="Ver Ficha del Bien"><i class="fa-solid fa-eye text-xs"></i></button>`
      : `<button onclick="abrirModalAsignarQrEscaneado('${item.codigo}', 'buscar')" class="py-1 px-2 text-[11px] text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg font-bold transition flex items-center gap-1" title="Asignar a un bien ahora"><i class="fa-solid fa-link"></i> Asignar</button>`;

    if (tbody) {
      const tr = document.createElement('tr');
      tr.className = `hover:bg-slate-50/80 transition ${isChecked ? 'bg-blue-50/50' : ''}`;
      tr.innerHTML = `
        <td class="py-2.5 px-3 text-center">
          <input type="checkbox" class="qr-row-check rounded text-blue-600 focus:ring-blue-500 cursor-pointer" data-codigo="${item.codigo}" ${isChecked ? 'checked' : ''} onchange="toggleSeleccionQrItem('${item.codigo}', this.checked)">
        </td>
        <td class="py-2.5 px-3 font-mono font-black text-slate-900">${item.codigo}</td>
        <td class="py-2.5 px-3">${badgeEstado}</td>
        <td class="py-2.5 px-3">${infoBien}</td>
        <td class="py-2.5 px-3 text-right">
          <div class="inline-flex items-center gap-1.5 justify-end">
            <button type="button" onclick="reimprimirQrIndividual('${item.codigo}')" class="py-1 px-2.5 bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold rounded-lg border border-blue-200 transition text-[11px] flex items-center gap-1 shadow-2xs" title="Reimprimir esta etiqueta (2.5x2.5 cm)">
              <i class="fa-solid fa-print"></i> Reimprimir
            </button>
            ${btnVerOAsignar}
            <button type="button" onclick="eliminarQrConDobleConfirmacion(['${item.codigo}'])" class="py-1 px-2.5 bg-red-50 hover:bg-red-100 text-red-700 font-bold rounded-lg border border-red-200 transition text-[11px] flex items-center gap-1 shadow-2xs" title="Eliminar este código QR">
              <i class="fa-solid fa-trash-can"></i> Borrar
            </button>
          </div>
        </td>
      `;
      tbody.appendChild(tr);
    }

    if (cardsMovil) {
      const card = document.createElement('div');
      card.className = `rounded-2xl border p-3 space-y-2 transition ${isChecked ? 'bg-blue-50/60 border-blue-200' : 'bg-slate-50/60 border-slate-200'}`;
      const infoBienMovil = esAsig && item.bien_publico
        ? `<div class="text-xs space-y-0.5 min-w-0">
             <p class="font-bold text-slate-900">Bien Nº ${item.bien_publico}</p>
             ${item.bien_descripcion ? `<p class="text-[11px] text-slate-600 leading-snug break-words">${item.bien_descripcion}</p>` : ''}
             ${item.bien_unidad_trabajo ? `<p class="text-[10px] text-slate-500"><i class="fa-solid fa-location-dot text-orange-500 mr-1"></i>${item.bien_unidad_trabajo}</p>` : ''}
           </div>`
        : '<p class="text-[11px] text-slate-500 italic">Disponible para asignar a un bien</p>';

      const btnVerOAsignarMovil = esAsig && item.bien_id
        ? `<button type="button" onclick="verFichaBien(${item.bien_id})" class="flex-1 py-1.5 px-2.5 bg-white hover:bg-orange-50 text-slate-700 hover:text-orange-600 border border-slate-200 rounded-xl text-[11px] font-bold transition flex items-center justify-center gap-1.5">
             <i class="fa-solid fa-eye"></i> Ver Ficha
           </button>`
        : `<button type="button" onclick="abrirModalAsignarQrEscaneado('${item.codigo}', 'buscar')" class="flex-1 py-1.5 px-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-[11px] font-bold transition flex items-center justify-center gap-1.5">
             <i class="fa-solid fa-link"></i> Asignar
           </button>`;

      card.innerHTML = `
        <div class="flex items-center justify-between gap-2">
          <label class="flex items-center gap-2 cursor-pointer min-w-0">
            <input type="checkbox" class="qr-row-check rounded text-blue-600 focus:ring-blue-500 cursor-pointer" data-codigo="${item.codigo}" ${isChecked ? 'checked' : ''} onchange="toggleSeleccionQrItem('${item.codigo}', this.checked)">
            <span class="font-mono font-black text-sm text-slate-900">${item.codigo}</span>
          </label>
          ${badgeEstado}
        </div>
        ${infoBienMovil}
        <div class="flex items-center gap-2 pt-2 border-t border-slate-200/70">
          <button type="button" onclick="reimprimirQrIndividual('${item.codigo}')" class="flex-1 py-1.5 px-2.5 bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold rounded-xl border border-blue-200 transition text-[11px] flex items-center justify-center gap-1.5">
            <i class="fa-solid fa-print"></i> Reimprimir
          </button>
          ${btnVerOAsignarMovil}
          <button type="button" onclick="eliminarQrConDobleConfirmacion(['${item.codigo}'])" class="py-1.5 px-2.5 bg-red-50 hover:bg-red-100 text-red-700 font-bold rounded-xl border border-red-200 transition text-[11px] flex items-center justify-center gap-1" title="Eliminar código QR">
            <i class="fa-solid fa-trash-can"></i>
          </button>
        </div>
      `;
      cardsMovil.appendChild(card);
    }
  });

  if (checkMaster) {
    const todosVisiblesSeleccionados = items.length > 0 && items.every(it => state.qrSeleccionadosParaReimprimir.has(it.codigo));
    checkMaster.checked = todosVisiblesSeleccionados;
  }
  actualizarBarraSeleccionQr();
}

/**
 * Filtro en tiempo real sobre el catálogo de QRs
 */
let temporizadorFiltroQr = null;
function filtrarTablaQrEnVivo() {
  clearTimeout(temporizadorFiltroQr);
  temporizadorFiltroQr = setTimeout(() => {
    cargarListadoQr();
  }, 250);
}

/**
 * Alterna la selección de un código individual
 */
function toggleSeleccionQrItem(codigo, checked) {
  if (checked) {
    state.qrSeleccionadosParaReimprimir.add(codigo);
  } else {
    state.qrSeleccionadosParaReimprimir.delete(codigo);
  }
  actualizarBarraSeleccionQr();
}

/**
 * Selecciona o deselecciona todos los códigos visibles en la tabla
 */
function toggleSeleccionarTodosQr(masterCheckbox) {
  const isChecked = masterCheckbox.checked;
  const items = state.qrItemsCache || [];
  items.forEach(it => {
    if (isChecked) {
      state.qrSeleccionadosParaReimprimir.add(it.codigo);
    } else {
      state.qrSeleccionadosParaReimprimir.delete(it.codigo);
    }
  });

  // Actualizar checkboxes visibles en DOM
  document.querySelectorAll('.qr-row-check').forEach(chk => {
    chk.checked = isChecked;
    const fila = chk.closest('tr');
    if (fila) {
      if (isChecked) fila.classList.add('bg-blue-50/50');
      else fila.classList.remove('bg-blue-50/50');
    }
  });

  actualizarBarraSeleccionQr();
}

/**
 * Deselecciona todos los QRs marcados
 */
function deseleccionarTodosQr() {
  state.qrSeleccionadosParaReimprimir.clear();
  const master = document.getElementById('check-qr-todos');
  if (master) master.checked = false;
  document.querySelectorAll('.qr-row-check').forEach(chk => {
    chk.checked = false;
    const fila = chk.closest('tr');
    if (fila) fila.classList.remove('bg-blue-50/50');
  });
  actualizarBarraSeleccionQr();
}

/**
 * Actualiza el contador y visibilidad de la barra flotante de selección
 */
function actualizarBarraSeleccionQr() {
  const barra = document.getElementById('barra-seleccion-qr');
  const countSpan = document.getElementById('count-qr-seleccionados');
  const total = state.qrSeleccionadosParaReimprimir.size;

  if (countSpan) countSpan.textContent = total;
  if (barra) {
    if (total > 0) barra.classList.remove('hidden');
    else barra.classList.add('hidden');
  }
}

/**
 * Abre la hoja de impresión con los códigos QR seleccionados mediante checkboxes
 */
function reimprimirSeleccionadosQr() {
  const codigos = Array.from(state.qrSeleccionadosParaReimprimir);
  if (codigos.length === 0) {
    mostrarError('Selección Vacía', 'Seleccione al menos una etiqueta QR mediante la casilla de verificación.');
    return;
  }
  abrirVentanaImpresionQr(`codigos=${encodeURIComponent(codigos.join(','))}&reimpresion=1`);
}

/**
 * Elimina los códigos QR seleccionados mediante checkboxes con doble confirmación
 */
function eliminarSeleccionadosQr() {
  const codigos = Array.from(state.qrSeleccionadosParaReimprimir);
  if (codigos.length === 0) {
    mostrarError('Selección Vacía', 'Seleccione al menos un código QR para borrar.');
    return;
  }
  eliminarQrConDobleConfirmacion(codigos);
}

/**
 * Ejecuta la eliminación de uno o varios códigos QR con doble confirmación explícita,
 * advirtiendo que si el QR ya está asignado a un bien, se perderá dicha vinculación.
 */
async function eliminarQrConDobleConfirmacion(codigos) {
  if (!Array.isArray(codigos) || codigos.length === 0) return;

  const listaItems = state.qrListadoActual || [];
  const asignados = codigos.filter((cod) => {
    const encontrado = listaItems.find((it) => it.codigo === cod);
    return encontrado && encontrado.estado === 'ASIGNADO';
  });

  const resumenCodigos = codigos.length === 1
    ? codigos[0]
    : `${codigos.length} códigos QR (${codigos.slice(0, 4).join(', ')}${codigos.length > 4 ? '...' : ''})`;

  // Primera confirmación: advertencia sobre pérdida de vinculación
  const avisoVinculacion = asignados.length > 0
    ? `⚠️ ATENCIÓN: ${asignados.length === 1 ? 'Este código QR ya está ASIGNADO' : `${asignados.length} de estos códigos ya están ASIGNADOS`} a un bien. Si lo borras, se perderá la vinculación con el bien (el bien permanecerá en el inventario, pero sin QR).`
    : '⚠️ ADVERTENCIA: Si alguno de estos códigos QR ya está asignado a un bien y se borra, se perderá la vinculación con dicho bien.';

  const paso1 = await mostrarConfirmacion(
    `¿Borrar ${resumenCodigos}?`,
    `${avisoVinculacion}\n\n¿Deseas continuar con la eliminación?`,
    null,
    'Sí, borrar',
    true
  );
  if (!paso1) return;

  try {
    const res = await apiFetch('/api/qr/eliminar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ codigos })
    });
    const data = await res.json();
    if (!res.ok) {
      mostrarError('No se pudo borrar', data.mensaje || data.error || 'Error al eliminar código(s) QR.');
      return;
    }

    codigos.forEach((c) => state.qrSeleccionadosParaReimprimir.delete(c));
    mostrarExito('QR Eliminado', data.mensaje || 'Código(s) QR eliminado(s) correctamente.');
    await cargarEstadoQr();
    await cargarListadoQr();
  } catch (err) {
    console.error('[QR] Error al eliminar:', err);
    mostrarError('Error de conexión', 'No se pudo completar la eliminación de los códigos QR.');
  }
}

// ==============================================================================
// 13.3 MODAL DE ASIGNACIÓN RÁPIDA DE CÓDIGO QR NO ASIGNADO
// ==============================================================================

/**
 * Abre el modal para vincular de inmediato un código QR disponible escaneado a un bien
 */
function abrirModalAsignarQrEscaneado(codigoQr, contextoDestino = 'buscar') {
  state.qrPendienteAsignar = codigoQr;
  state.contextoDestinoAsignacion = contextoDestino;
  state.bienVerificadoParaQr = null;

  const modal = document.getElementById('modal-asignar-qr-escaneado');
  const badge = document.getElementById('modal-asignar-qr-badge');
  const input = document.getElementById('modal-asignar-qr-input-bien');
  const preview = document.getElementById('modal-asignar-qr-preview');
  const btnConfirmar = document.getElementById('modal-asignar-qr-btn-confirmar');

  if (badge) badge.textContent = codigoQr;
  if (input) {
    input.value = '';
    setTimeout(() => input.focus(), 200);
  }
  if (preview) preview.classList.add('hidden');
  if (btnConfirmar) btnConfirmar.disabled = true;

  if (modal) modal.classList.remove('hidden');
}

/**
 * Cierra el modal de asignación de código QR
 */
function cerrarModalAsignarQrEscaneado() {
  const modal = document.getElementById('modal-asignar-qr-escaneado');
  if (modal) modal.classList.add('hidden');
  state.qrPendienteAsignar = null;
  state.bienVerificadoParaQr = null;
}

/**
 * Verifica y carga los datos del bien público ingresado para validar su existencia
 */
async function verificarBienParaAsignarQr() {
  const input = document.getElementById('modal-asignar-qr-input-bien');
  const preview = document.getElementById('modal-asignar-qr-preview');
  const btnConfirmar = document.getElementById('modal-asignar-qr-btn-confirmar');
  const codigo = input ? input.value.trim() : '';

  if (!codigo) {
    mostrarError('Campo Requerido', 'Ingrese el número de bien público a consultar.');
    return;
  }

  try {
    const res = await apiFetch(`/api/bienes/buscar?codigo=${encodeURIComponent(codigo)}`);
    const data = await res.json();

    if (!res.ok || !data.encontrado || !data.bien) {
      if (preview) preview.classList.add('hidden');
      if (btnConfirmar) btnConfirmar.disabled = true;
      mostrarError('Bien No Encontrado', `No se encontró ningún bien mueble activo con el número '${codigo}'.`);
      return;
    }

    const b = data.bien;
    state.bienVerificadoParaQr = b;

    // Poblar previsualización
    document.getElementById('modal-asignar-qr-prev-desc').textContent = b.descripcion || 'SIN DESCRIPCIÓN';
    document.getElementById('modal-asignar-qr-prev-estado').textContent = b.estado || 'OPERATIVO';
    document.getElementById('modal-asignar-qr-prev-numero').textContent = b.bien_publico || codigo;
    document.getElementById('modal-asignar-qr-prev-marca').textContent = b.marca || 'NO APLICA';
    document.getElementById('modal-asignar-qr-prev-modelo').textContent = b.modelo || 'NO APLICA';
    document.getElementById('modal-asignar-qr-prev-serial').textContent = b.serial || 'NO POSEE';
    document.getElementById('modal-asignar-qr-prev-area').textContent = b.unidad_trabajo || 'NO ASIGNADA';

    const avisoQr = document.getElementById('modal-asignar-qr-prev-aviso-qr');
    if (avisoQr) {
      if (b.codigo_qr) {
        avisoQr.innerHTML = `<span class="text-amber-600 font-bold"><i class="fa-solid fa-triangle-exclamation"></i> Este bien ya tiene asignado el QR [${b.codigo_qr}]. Al vincular, será reemplazado por [${state.qrPendienteAsignar}].</span>`;
      } else {
        avisoQr.innerHTML = '<span class="text-emerald-600 font-bold"><i class="fa-solid fa-circle-check"></i> Este bien no posee código QR asignado actualmente.</span>';
      }
    }

    if (preview) preview.classList.remove('hidden');
    if (btnConfirmar) btnConfirmar.disabled = false;
  } catch (error) {
    mostrarError('Error al Consultar', error.message);
  }
}

/**
 * Confirma la vinculación del código QR al bien verificado y ejecuta la acción del contexto
 */
async function confirmarAsignacionQr() {
  if (!state.qrPendienteAsignar || !state.bienVerificadoParaQr) {
    mostrarError('Acción Inválida', 'Debe verificar primero el bien al que asignará el código QR.');
    return;
  }

  const btnConfirmar = document.getElementById('modal-asignar-qr-btn-confirmar');
  if (btnConfirmar) {
    btnConfirmar.disabled = true;
    btnConfirmar.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Vinculando...';
  }

  try {
    const res = await apiFetch('/api/qr/vincular', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        codigo_qr: String(state.qrPendienteAsignar).trim(),
        bien_id: state.bienVerificadoParaQr.id || null,
        bien_publico: state.bienVerificadoParaQr.bien_publico || ''
      })
    });
    const data = await res.json();

    if (!res.ok || !data.success) {
      mostrarError('Error al Vincular', data.error || data.mensaje || 'No se pudo vincular el código QR.');
      if (btnConfirmar) {
        btnConfirmar.disabled = false;
        btnConfirmar.innerHTML = '<i class="fa-solid fa-link text-sm"></i> <span>Vincular Código QR a este Bien</span>';
      }
      return;
    }

    const codigoVinculado = state.qrPendienteAsignar;
    const bienVinculado = data.bien || state.bienVerificadoParaQr;
    const contexto = state.contextoDestinoAsignacion || 'buscar';

    cerrarModalAsignarQrEscaneado();
    mostrarNotificacionFlotante(`¡Código ${codigoVinculado} asignado exitosamente al bien Nº ${bienVinculado.bien_publico}!`, 'success');

    // Continuar según el contexto donde se originó el escaneo
    if (contexto === 'traslado') {
      navegarA('traslado');
      agregarBienALote(bienVinculado.bien_publico);
    } else if (contexto === 'desincorporar') {
      navegarA('desincorporar');
      const inputDesinc = document.getElementById('input-desinc-buscar');
      if (inputDesinc) inputDesinc.value = bienVinculado.bien_publico;
      buscarBienParaDesincorporar();
    } else {
      // Por defecto (en escáner o inventario), abrir de inmediato la ficha del bien
      verFichaBien(bienVinculado.id);
    }
  } catch (error) {
    mostrarError('Error al Vincular', error.message);
    if (btnConfirmar) {
      btnConfirmar.disabled = false;
      btnConfirmar.innerHTML = '<i class="fa-solid fa-link text-sm"></i> <span>Vincular Código QR a este Bien</span>';
    }
  }
}

// ==============================================================================
// 14. GESTIÓN DUAL DE PLANTILLAS INSTITUCIONALES (OPERATIVOS E INOPERATIVOS - CARACAS)
// ==============================================================================
let plantillasInstitucionalesData = {
  operativos: null,
  inoperativos: null
};
let tabPlantillaInstitucionalActiva = 'OPERATIVO';

async function abrirModalPlantillaInstitucional() {
  const modal = document.getElementById('modal-plantilla-institucional');
  modal.classList.remove('hidden');

  try {
    const res = await apiFetch('/api/excel/plantillas');
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      mostrarError('Error', errData.error || 'No se pudieron consultar las plantillas institucionales.');
      return;
    }
    plantillasInstitucionalesData = await res.json();
    cambiarTabPlantilla(tabPlantillaInstitucionalActiva || 'OPERATIVO');
  } catch (e) {
    console.error('[PLANTILLAS] Error al consultar plantillas:', e);
    mostrarError('Error', 'No se pudo conectar con el servidor para consultar las plantillas.');
  }
}

function cerrarModalPlantillaInstitucional() {
  document.getElementById('modal-plantilla-institucional').classList.add('hidden');
}

function cambiarTabPlantilla(tipo) {
  tabPlantillaInstitucionalActiva = 'OPERATIVO';
  const tabOper = document.getElementById('tab-plantilla-operativos');
  const tabInop = document.getElementById('tab-plantilla-inoperativos');
  const labelSubir = document.getElementById('label-subir-plantilla-tab');
  const btnSubmit = document.getElementById('btn-submit-plantilla-tab');

  if (tabOper) tabOper.className = 'flex-1 py-2 text-xs font-bold border-b-2 border-emerald-600 text-emerald-700 transition flex items-center justify-center gap-1.5';
  if (tabInop) tabInop.className = 'flex-1 py-2 text-xs font-bold border-b-2 border-transparent text-slate-500 hover:text-slate-800 transition flex items-center justify-center gap-1.5';
  if (labelSubir) labelSubir.textContent = 'Subir nueva plantilla oficial única (.xls / .xlsx):';
  if (btnSubmit) btnSubmit.className = 'w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-md transition flex items-center justify-center gap-1.5';

  renderPlantillaTabDetalle();
}

function renderPlantillaTabDetalle() {
  const nombreElem = document.getElementById('plantilla-activa-nombre');
  const badgeElem = document.getElementById('plantilla-activa-badge');
  const listaElem = document.getElementById('plantilla-columnas-lista');
  const fechaElem = document.getElementById('plantilla-activa-actualizado');

  const data = tabPlantillaInstitucionalActiva === 'OPERATIVO'
    ? plantillasInstitucionalesData.operativos
    : plantillasInstitucionalesData.inoperativos;

  if (!data) {
    nombreElem.textContent = 'No registrada';
    badgeElem.textContent = 'POR DEFECTO';
    badgeElem.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600';
    listaElem.innerHTML = '<p class="text-xs text-slate-400 p-2">Estructura base institucional Caracas activa (12 columnas).</p>';
    fechaElem.textContent = '';
    return;
  }

  nombreElem.textContent = data.nombre || `Plantilla Oficial Caracas (${tabPlantillaInstitucionalActiva})`;
  badgeElem.textContent = data.id ? 'PERSONALIZADA' : 'OFICIAL CARACAS';
  badgeElem.className = tabPlantillaInstitucionalActiva === 'OPERATIVO'
    ? 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700'
    : 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-700';

  listaElem.innerHTML = '';
  const encabezados = data.encabezados || [];
  encabezados.forEach((col, i) => {
    const span = document.createElement('span');
    span.className = 'px-2 py-0.5 bg-slate-50 border border-slate-200 rounded text-[10px] font-mono text-slate-700';
    span.textContent = `${i + 1}. ${col}`;
    listaElem.appendChild(span);
  });

  if (data.actualizado_en) {
    fechaElem.textContent = `Última actualización: ${data.actualizado_en}`;
  } else {
    fechaElem.textContent = 'Plantilla base del sistema';
  }
}

async function guardarPlantillaTabActual(e) {
  e.preventDefault();
  const fileInput = document.getElementById('input-archivo-plantilla-tab');
  if (!fileInput.files || fileInput.files.length === 0) return;

  const tipo = tabPlantillaInstitucionalActiva || 'OPERATIVO';
  const endpoint = tipo === 'OPERATIVO'
    ? '/api/excel/plantilla/operativos'
    : '/api/excel/plantilla/inoperativos';

  const formData = new FormData();
  formData.append('plantilla', fileInput.files[0]);

  try {
    const res = await apiFetch(endpoint, {
      method: 'POST',
      body: formData
    });

    const data = await res.json();
    if (!res.ok) {
      mostrarError('Error de Plantilla', data.error || 'No se pudo guardar la plantilla.');
      return;
    }

    mostrarExito(
      `Plantilla de ${tipo === 'OPERATIVO' ? 'Operativos' : 'Inoperativos'} Actualizada`,
      `Se registraron ${data.columnas.length} columnas oficiales con formato institucional Caracas.`
    );

    fileInput.value = '';
    abrirModalPlantillaInstitucional();
  } catch (error) {
    console.error('[PLANTILLA] Error al guardar plantilla:', error);
    mostrarError('Error al subir plantilla', error.message);
  }
}

// Modal rápido de subida directa desde el menú desplegable
function abrirModalSubirPlantillaDirecta(tipo) {
  const modal = document.getElementById('modal-subir-plantilla-directa');
  const tipoInput = document.getElementById('input-directa-tipo');
  const titulo = document.getElementById('modal-directa-titulo');
  const subtitulo = document.getElementById('modal-directa-subtitulo');
  const btnSubmit = document.getElementById('btn-submit-plantilla-directa');
  const fileInput = document.getElementById('input-archivo-plantilla-directa');

  fileInput.value = '';
  tipoInput.value = tipo;

  if (tipo === 'OPERATIVO') {
    titulo.innerHTML = '<i class="fa-solid fa-file-circle-check text-emerald-600"></i> Importar Plantilla de Operativos';
    subtitulo.textContent = 'Cargar formato institucional (.xls / .xlsx) para Bienes Operativos';
    btnSubmit.className = 'flex-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-md transition';
  } else {
    titulo.innerHTML = '<i class="fa-solid fa-file-circle-exclamation text-amber-600"></i> Importar Plantilla de Inoperativos';
    subtitulo.textContent = 'Cargar formato institucional (.xls / .xlsx) para Bienes Inoperativos';
    btnSubmit.className = 'flex-1 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-xl shadow-md transition';
  }

  modal.classList.remove('hidden');
}

function cerrarModalSubirPlantillaDirecta() {
  document.getElementById('modal-subir-plantilla-directa').classList.add('hidden');
}

async function ejecutarSubidaPlantillaDirecta(e) {
  e.preventDefault();
  const fileInput = document.getElementById('input-archivo-plantilla-directa');
  const tipo = document.getElementById('input-directa-tipo').value || 'OPERATIVO';

  if (!fileInput.files || fileInput.files.length === 0) {
    mostrarError('Archivo Requerido', 'Seleccione un archivo de plantilla (.xls o .xlsx).');
    return;
  }

  const endpoint = tipo === 'OPERATIVO'
    ? '/api/excel/plantilla/operativos'
    : '/api/excel/plantilla/inoperativos';

  const formData = new FormData();
  formData.append('plantilla', fileInput.files[0]);

  try {
    const res = await apiFetch(endpoint, {
      method: 'POST',
      body: formData
    });

    const data = await res.json();
    if (!res.ok) {
      mostrarError('Error en Plantilla', data.error || 'No se pudo guardar la plantilla.');
      return;
    }

    cerrarModalSubirPlantillaDirecta();
    mostrarExito(
      'Plantilla Registrada con Éxito',
      `Plantilla institucional de ${tipo === 'OPERATIVO' ? 'Operativos' : 'Inoperativos'} guardada con ${data.columnas.length} columnas oficiales.`
    );
  } catch (error) {
    console.error('[PLANTILLA] Error al subir plantilla directa:', error);
    mostrarError('Error al subir plantilla', error.message);
  }
}

// ==============================================================================
// 14.1 MAESTRO DE PLANTILLAS INSTITUCIONALES (CARACAS)
// ==============================================================================
let maestroTipoActivo = 'OPERATIVO';
let maestroAreasOrden = [];
let maestroAreasExcluidas = [];

/**
 * Abre el modal de configuración del Maestro de Plantillas
 */
async function abrirModalMaestroPlantillas() {
  const modal = document.getElementById('modal-maestro-plantillas');
  if (modal) modal.classList.remove('hidden');
  await cambiarTipoMaestroPlantilla('OPERATIVO');
}

/**
 * Cierra el modal del Maestro de Plantillas
 */
function cerrarModalMaestroPlantillas() {
  const modal = document.getElementById('modal-maestro-plantillas');
  if (modal) modal.classList.add('hidden');
}

/**
 * Cambia la pestaña entre Operativos e Inoperativos
 */
async function cambiarTipoMaestroPlantilla(tipo) {
  maestroTipoActivo = 'OPERATIVO';
  await cargarDatosMaestroPlantilla('OPERATIVO');
}

/**
 * Consulta la configuración de la plantilla y puebla el formulario y lista de áreas
 */
async function cargarDatosMaestroPlantilla(tipo) {
  try {
    const res = await apiFetch(`/api/excel/maestro-plantilla/${tipo}`);
    if (!res.ok) {
      mostrarError('Error', 'No se pudo cargar la información del maestro de plantilla.');
      return;
    }
    const data = await res.json();
    const meta = data.metadata || {};

    // Poblar campos del membrete central
    const elInst = document.getElementById('maestro-institucion');
    const elMin = document.getElementById('maestro-ministerio');
    const elDirGen = document.getElementById('maestro-dir-general');
    const elDirBien = document.getElementById('maestro-dir-bienes');
    const elCoord = document.getElementById('maestro-coordinacion');

    if (elInst) elInst.value = meta.institucion || 'REPÚBLICA BOLIVARIANA DE VENEZUELA';
    if (elMin) elMin.value = meta.ministerio || 'MINISTERIO DEL PODER POPULAR PARA EL ECOSOCIALISMO';
    if (elDirGen) elDirGen.value = meta.direccion_general || 'DIRECCIÓN GENERAL DE LA OFICINA DE GESTIÓN ADMINISTRATIVA';
    if (elDirBien) elDirBien.value = meta.direccion_bienes || 'DIRECCIÓN DE BIENES PÚBLICOS';
    if (elCoord) elCoord.value = meta.coordinacion || 'COORDINACIÓN DE ACTUALIZACIÓN DE BIENES MUEBLES E INMUEBLES';

    // Poblar bloque izquierdo y cuadrito lateral
    const elDep = document.getElementById('maestro-dependencia');
    const elEst = document.getElementById('maestro-estado');
    const elServ = document.getElementById('maestro-servicio');
    const elMun = document.getElementById('maestro-municipio');
    const elFec = document.getElementById('maestro-fecha');
    const elPapel = document.getElementById('maestro-tamano-papel');
    const elPie = document.getElementById('maestro-pie-legal');

    if (elDep) elDep.value = meta.dependencia || 'DIRECCIÓN DE BIENES PÚBLICOS';
    if (elEst) elEst.value = meta.estado_territorio || 'DISTRITO CAPITAL';
    if (elServ) elServ.value = meta.servicio_unidad_trabajo || 'ADMINISTRATIVO';
    if (elMun) elMun.value = meta.municipio || 'LIBERTADOR';
    if (elFec) elFec.value = meta.fecha_emision || '';
    if (elPapel) elPapel.value = meta.tamano_papel || 'CARTA';
    if (elPie) elPie.value = meta.pie_legal || 'NOTA: Se hace constar que los bienes muebles descritos en la presente relación se encuentran bajo resguardo y custodia en las áreas indicadas según la normativa vigente de Bienes Públicos.';

    // Logos
    const logoIzq = document.getElementById('maestro-logo-izq-preview');
    const logoDer = document.getElementById('maestro-logo-der-preview');
    if (logoIzq && meta.logo_izquierdo) logoIzq.src = `${meta.logo_izquierdo}?t=${Date.now()}`;
    if (logoDer && meta.logo_derecho) logoDer.src = `${meta.logo_derecho}?t=${Date.now()}`;

    // Listas de áreas incluidas y no incorporadas (excluidas) por plantilla
    const areasDisponibles = data.areasDisponibles || [];
    const ordenConfigurado = Array.isArray(meta.orden_areas) ? meta.orden_areas : [];
    const excluidasConfiguradas = Array.isArray(meta.areas_excluidas) ? meta.areas_excluidas : [];

    const setExcluidas = new Set(excluidasConfiguradas.map(a => String(a).trim().toUpperCase()));
    maestroAreasExcluidas = [...excluidasConfiguradas];

    if (ordenConfigurado.length === 0) {
      maestroAreasOrden = areasDisponibles.filter(a => !setExcluidas.has(String(a).trim().toUpperCase()));
    } else {
      const setIncluidas = new Set();
      maestroAreasOrden = [];
      ordenConfigurado.forEach(a => {
        const norm = String(a).trim().toUpperCase();
        if (!setExcluidas.has(norm) && !setIncluidas.has(norm)) {
          setIncluidas.add(norm);
          maestroAreasOrden.push(a);
        }
      });
      // Agregar áreas nuevas registradas en BD que aún no estén ni incluidas ni excluidas
      areasDisponibles.forEach(a => {
        const norm = String(a).trim().toUpperCase();
        if (!setIncluidas.has(norm) && !setExcluidas.has(norm)) {
          setIncluidas.add(norm);
          maestroAreasOrden.push(a);
        }
      });
    }

    renderizarListaAreasMaestro();

  } catch (error) {
    console.error('[MAESTRO] Error al cargar datos:', error);
    mostrarError('Error', error.message);
  }
}

/**
 * Renderiza la lista de áreas incluidas (con flechas subir/bajar y botón X para quitar)
 * y, debajo de la línea divisoria, el bloque de áreas no incorporadas.
 */
function renderizarListaAreasMaestro() {
  const cont = document.getElementById('maestro-lista-areas-orden');
  const contExcluidas = document.getElementById('maestro-lista-areas-excluidas');
  if (!cont) return;
  cont.innerHTML = '';

  if (maestroAreasOrden.length === 0) {
    cont.innerHTML = '<p class="text-[11px] text-slate-400 p-2 italic text-center">No hay áreas incluidas en esta plantilla. Incorpore al menos una desde la lista inferior.</p>';
  } else {
    maestroAreasOrden.forEach((area, idx) => {
      const item = document.createElement('div');
      item.className = 'flex items-center justify-between p-2 bg-slate-50 hover:bg-orange-50/50 rounded-xl border border-slate-200 text-xs font-bold text-slate-800 transition';
      item.innerHTML = `
        <span class="truncate pr-2 font-mono text-[11px]">${idx + 1}. ${formatearNombreArea(area)}</span>
        <div class="flex items-center gap-1 shrink-0">
          <button type="button" onclick="moverAreaMaestro(${idx}, -1)" class="w-6 h-6 flex items-center justify-center bg-white border border-slate-200 rounded-lg hover:bg-slate-100 text-slate-600 transition" title="Subir" ${idx === 0 ? 'disabled style="opacity:0.3"' : ''}>
            <i class="fa-solid fa-arrow-up text-[10px]"></i>
          </button>
          <button type="button" onclick="moverAreaMaestro(${idx}, 1)" class="w-6 h-6 flex items-center justify-center bg-white border border-slate-200 rounded-lg hover:bg-slate-100 text-slate-600 transition" title="Bajar" ${idx === maestroAreasOrden.length - 1 ? 'disabled style="opacity:0.3"' : ''}>
            <i class="fa-solid fa-arrow-down text-[10px]"></i>
          </button>
          <button type="button" onclick="quitarAreaMaestro(${idx})" class="w-6 h-6 flex items-center justify-center bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 text-red-600 font-black transition ml-1" title="Quitar área de la exportación">
            <i class="fa-solid fa-xmark text-[11px]"></i>
          </button>
        </div>
      `;
      cont.appendChild(item);
    });
  }

  // Renderizar bloque de áreas no incorporadas debajo de la línea divisoria
  if (contExcluidas) {
    contExcluidas.innerHTML = '';
    if (maestroAreasExcluidas.length === 0) {
      contExcluidas.innerHTML = '<p class="text-[11px] text-slate-400 p-2 italic text-center">Todas las áreas están incorporadas en la exportación.</p>';
    } else {
      maestroAreasExcluidas.forEach((area, idx) => {
        const itemEx = document.createElement('div');
        itemEx.className = 'flex items-center justify-between p-2 bg-white rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 transition';
        itemEx.innerHTML = `
          <span class="truncate pr-2 font-mono text-[11px] line-through decoration-slate-400">${formatearNombreArea(area)}</span>
          <button type="button" onclick="incorporarAreaMaestro(${idx})" class="py-1 px-2.5 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 rounded-lg text-[10px] font-bold transition flex items-center gap-1 shrink-0" title="Incorporar a la exportación">
            <i class="fa-solid fa-arrow-up"></i> Incorporar
          </button>
        `;
        contExcluidas.appendChild(itemEx);
      });
    }
  }
}

/**
 * Quita un área de la lista incluida y la mueve a Áreas No Incorporadas.
 */
function quitarAreaMaestro(index) {
  if (index < 0 || index >= maestroAreasOrden.length) return;
  const [removida] = maestroAreasOrden.splice(index, 1);
  if (removida && !maestroAreasExcluidas.some(a => String(a).toUpperCase() === String(removida).toUpperCase())) {
    maestroAreasExcluidas.push(removida);
  }
  renderizarListaAreasMaestro();
}

/**
 * Incorpora un área desde Áreas No Incorporadas hacia el listado incluido.
 */
function incorporarAreaMaestro(index) {
  if (index < 0 || index >= maestroAreasExcluidas.length) return;
  const [incorporada] = maestroAreasExcluidas.splice(index, 1);
  if (incorporada && !maestroAreasOrden.some(a => String(a).toUpperCase() === String(incorporada).toUpperCase())) {
    maestroAreasOrden.push(incorporada);
  }
  renderizarListaAreasMaestro();
}

/**
 * Mueve un área arriba o abajo en la lista
 */
function moverAreaMaestro(index, direccion) {
  const nuevoIdx = index + direccion;
  if (nuevoIdx < 0 || nuevoIdx >= maestroAreasOrden.length) return;
  const temp = maestroAreasOrden[index];
  maestroAreasOrden[index] = maestroAreasOrden[nuevoIdx];
  maestroAreasOrden[nuevoIdx] = temp;
  renderizarListaAreasMaestro();
}

/**
 * Restablece las áreas al orden natural de la BD incluyendo todas nuevamente
 */
async function restablecerOrdenAreasMaestro() {
  try {
    const res = await apiFetch(`/api/excel/maestro-plantilla/${maestroTipoActivo}`);
    if (res.ok) {
      const data = await res.json();
      maestroAreasOrden = [...(data.areasDisponibles || [])];
      maestroAreasExcluidas = [];
      renderizarListaAreasMaestro();
      mostrarNotificacionFlotante('Todas las áreas incorporadas en su orden por defecto.', 'info');
    }
  } catch (e) {}
}

/**
 * Subir logotipo bilateral para la plantilla oficial
 */
async function subirLogoMaestroPlantillaArchivo(posicion, input) {
  if (!input.files || input.files.length === 0) return;
  const file = input.files[0];
  const formData = new FormData();
  formData.append('logo', file);

  try {
    const res = await apiFetch(`/api/excel/maestro-plantilla/logo/${posicion}`, {
      method: 'POST',
      body: formData
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Error al subir logotipo institucional.');

    const imgId = posicion === 'derecho' ? 'maestro-logo-der-preview' : 'maestro-logo-izq-preview';
    const imgEl = document.getElementById(imgId);
    if (imgEl && data.url) {
      imgEl.src = data.url;
    }
    mostrarExito('Logotipo Guardado', `Logotipo ${posicion} actualizado con éxito.`);
  } catch (err) {
    mostrarError('Error al subir logo', err.message);
  }
}

/**
 * Guarda los cambios realizados en el formulario del Maestro de Plantilla
 */
async function guardarMaestroPlantilla() {
  const elInst = document.getElementById('maestro-institucion');
  const elMin = document.getElementById('maestro-ministerio');
  const elDirGen = document.getElementById('maestro-dir-general');
  const elDirBien = document.getElementById('maestro-dir-bienes');
  const elCoord = document.getElementById('maestro-coordinacion');
  const elDep = document.getElementById('maestro-dependencia');
  const elEst = document.getElementById('maestro-estado');
  const elServ = document.getElementById('maestro-servicio');
  const elMun = document.getElementById('maestro-municipio');
  const elFec = document.getElementById('maestro-fecha');
  const elPapel = document.getElementById('maestro-tamano-papel');
  const elPie = document.getElementById('maestro-pie-legal');

  const metadata = {
    institucion: elInst ? elInst.value.trim() : 'REPÚBLICA BOLIVARIANA DE VENEZUELA',
    ministerio: elMin ? elMin.value.trim() : 'MINISTERIO DEL PODER POPULAR PARA EL ECOSOCIALISMO',
    direccion_general: elDirGen ? elDirGen.value.trim() : 'DIRECCIÓN GENERAL DE LA OFICINA DE GESTIÓN ADMINISTRATIVA',
    direccion_bienes: elDirBien ? elDirBien.value.trim() : 'DIRECCIÓN DE BIENES PÚBLICOS',
    coordinacion: elCoord ? elCoord.value.trim() : 'COORDINACIÓN DE ACTUALIZACIÓN DE BIENES MUEBLES E INMUEBLES',
    dependencia: elDep ? elDep.value.trim() : 'DIRECCIÓN DE BIENES PÚBLICOS',
    estado_territorio: elEst ? elEst.value.trim() : 'DISTRITO CAPITAL',
    servicio_unidad_trabajo: elServ ? elServ.value.trim() : 'ADMINISTRATIVO',
    municipio: elMun ? elMun.value.trim() : 'LIBERTADOR',
    fecha_emision: elFec ? elFec.value.trim() : '',
    tamano_papel: elPapel ? elPapel.value : 'CARTA',
    pie_legal: elPie ? elPie.value.trim() : '',
    orden_areas: maestroAreasOrden,
    areas_excluidas: maestroAreasExcluidas
  };

  try {
    const res = await apiFetch(`/api/excel/maestro-plantilla/${maestroTipoActivo}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ metadata })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'No se pudieron guardar los cambios en la plantilla.');

    mostrarExito(
      'Maestro de Plantilla Actualizado',
      `Los datos oficiales de ${maestroTipoActivo === 'OPERATIVO' ? 'Bienes Operativos' : 'Bienes Inoperativos'} se guardaron correctamente.`
    );
    cerrarModalMaestroPlantillas();
  } catch (error) {
    console.error('[MAESTRO] Error al guardar plantilla:', error);
    mostrarError('Error al guardar maestro', error.message);
  }
}

// ==============================================================================
// 15. CONFIGURACIÓN DEL SISTEMA Y CARGA DE BASE DE DATOS (ADMINISTRADOR / ROOT)
// ==============================================================================

/**
 * Abre el modal central de Configuración del Sistema (Exclusivo Administrador y Root)
 */
function abrirModalConfiguracion() {
  const modal = document.getElementById('modal-configuracion');
  if (modal) modal.classList.remove('hidden');
  cargarResumenCatalogoConfig();
}

/**
 * Cierra el modal central de Configuración
 */
function cerrarModalConfiguracion() {
  const modal = document.getElementById('modal-configuracion');
  if (modal) modal.classList.add('hidden');
}

// ==============================================================================
// 14.3 GESTIÓN DINÁMICA DEL CATÁLOGO DE BIENES (PDF + MANUAL)
// ==============================================================================

async function cargarResumenCatalogoConfig() {
  try {
    const res = await apiFetch('/api/catalogo/resumen');
    if (!res.ok) return;
    const data = await res.json();

    const elGen = document.getElementById('cat-stat-generales');
    const elSub = document.getElementById('cat-stat-subcategorias');
    const elEsp = document.getElementById('cat-stat-especificas');
    const elUlt = document.getElementById('cat-stat-ultima-carga');

    if (elGen) elGen.textContent = data.generales ?? 0;
    if (elSub) elSub.textContent = data.subcategorias ?? 0;
    if (elEsp) elEsp.textContent = data.especificas ?? 0;

    if (elUlt) {
      if (data.ultima_carga && data.ultima_carga.nombre_archivo) {
        const fecha = data.ultima_carga.actualizado_en
          ? new Date(data.ultima_carga.actualizado_en).toLocaleString('es-VE')
          : '';
        elUlt.textContent = `Última carga: ${data.ultima_carga.nombre_archivo} (${data.ultima_carga.modo_importacion}) · ${fecha}`;
      } else {
        elUlt.textContent = `Catálogo activo: ${data.total ?? 0} clasificaciones registradas`;
      }
    }
  } catch (err) {
    console.warn('[CATALOGO] Error al cargar resumen:', err.message);
  }
}

function toggleVistaPreviaCatalogo() {
  const panel = document.getElementById('panel-catalogo-preview');
  if (!panel) return;
  panel.classList.toggle('hidden');
  if (!panel.classList.contains('hidden')) {
    filtrarVistaPreviaCatalogo();
  }
}

function filtrarVistaPreviaCatalogo() {
  const input = document.getElementById('input-buscar-catalogo-preview');
  const cont = document.getElementById('lista-catalogo-preview');
  if (!cont) return;

  const q = (input ? input.value : '').trim().toLowerCase();
  const lista = (state.catalogoClasificacion || []).filter((item) => {
    if (!q) return true;
    return (
      String(item.codigo || '').toLowerCase().includes(q) ||
      String(item.descripcion || '').toLowerCase().includes(q)
    );
  });

  if (lista.length === 0) {
    cont.innerHTML = '<p class="text-slate-400 text-center py-3">Sin resultados en el catálogo.</p>';
    return;
  }

  cont.innerHTML = lista.slice(0, 80).map((item) => {
    const esGen = item.nivel === 'general';
    const badge = esGen
      ? '<span class="px-1.5 py-0.5 rounded bg-orange-100 text-orange-700 text-[9px] font-bold">GENERAL</span>'
      : '<span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[9px] font-semibold">SUB</span>';
    return `
      <div class="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-slate-200/80">
        <div class="min-w-0 flex-1">
          <span class="font-mono font-bold text-slate-800 mr-1.5">${escapeHtml(item.codigo)}</span>
          <span class="text-slate-600 truncate">${escapeHtml(item.descripcion)}</span>
        </div>
        ${badge}
      </div>
    `;
  }).join('') + (lista.length > 80 ? `<p class="text-[10px] text-slate-400 text-center pt-1">Mostrando 80 de ${lista.length} coincidencias. Use el buscador para filtrar.</p>` : '');
}

let previewCatalogoPdfData = {
  archivo: '',
  items: [],
  diagnostico: null
};

function abrirModalCatalogoPdf() {
  const modal = document.getElementById('modal-catalogo-pdf');
  const form = document.getElementById('form-catalogo-pdf');
  const resBox = document.getElementById('resultado-catalogo-pdf');
  const errBox = document.getElementById('error-catalogo-pdf');
  if (form) form.reset();
  if (resBox) {
    resBox.classList.add('hidden');
    resBox.innerHTML = '';
  }
  if (errBox) {
    errBox.classList.add('hidden');
    errBox.innerHTML = '';
  }
  volverPaso1CatalogoPdf();
  if (modal) modal.classList.remove('hidden');
}

function cerrarModalCatalogoPdf() {
  const modal = document.getElementById('modal-catalogo-pdf');
  if (modal) modal.classList.add('hidden');
}

function volverPaso1CatalogoPdf() {
  const card = document.getElementById('modal-catalogo-pdf-card');
  const form = document.getElementById('form-catalogo-pdf');
  const paso2 = document.getElementById('paso2-catalogo-pdf');
  if (card) {
    card.classList.remove('max-w-5xl');
    card.classList.add('max-w-md');
  }
  if (form) form.classList.remove('hidden');
  if (paso2) paso2.classList.add('hidden');
}

function toggleLogDescartadasPdf() {
  const panel = document.getElementById('panel-log-descartadas-pdf');
  if (panel) panel.classList.toggle('hidden');
}

async function previsualizarCatalogoPdf(e) {
  e.preventDefault();
  const inputFile = document.getElementById('input-archivo-catalogo-pdf');
  const btn = document.getElementById('btn-previsualizar-catalogo-pdf');
  const errBox = document.getElementById('error-catalogo-pdf');

  if (!inputFile || !inputFile.files || !inputFile.files[0]) {
    mostrarError('Archivo requerido', 'Seleccione un archivo PDF para analizar.');
    return;
  }

  if (errBox) errBox.classList.add('hidden');
  const formData = new FormData();
  formData.append('archivo', inputFile.files[0]);

  const textoOriginal = btn ? btn.innerHTML : '';
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Analizando PDF...';
  }

  try {
    const res = await apiFetch('/api/catalogo/previsualizar-pdf', {
      method: 'POST',
      body: formData
    });
    const data = await res.json();

    if (!res.ok) {
      if (errBox) {
        errBox.innerHTML = `<strong>Error:</strong> ${escapeHtml(data.mensaje || data.error || 'No se pudo leer el PDF.')}`;
        errBox.classList.remove('hidden');
      }
      return;
    }

    previewCatalogoPdfData = {
      archivo: data.archivo || inputFile.files[0].name,
      items: Array.isArray(data.items) ? data.items : [],
      diagnostico: data.diagnostico || {}
    };

    mostrarPaso2PreviewCatalogoPdf();
  } catch (err) {
    console.error('[CATALOGO PDF PREVIEW]', err);
    mostrarError('Error de conexión', 'No se pudo analizar el archivo PDF.');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = textoOriginal;
    }
  }
}

function mostrarPaso2PreviewCatalogoPdf() {
  const card = document.getElementById('modal-catalogo-pdf-card');
  const form = document.getElementById('form-catalogo-pdf');
  const paso2 = document.getElementById('paso2-catalogo-pdf');
  const resBox = document.getElementById('resultado-catalogo-pdf');

  if (card) {
    card.classList.remove('max-w-md');
    card.classList.add('max-w-5xl');
  }
  if (form) form.classList.add('hidden');
  if (paso2) paso2.classList.remove('hidden');
  if (resBox) resBox.classList.add('hidden');

  const d = previewCatalogoPdfData.diagnostico || {};
  const elPag = document.getElementById('diag-pdf-paginas');
  const elReg = document.getElementById('diag-pdf-registros');
  const elDesc = document.getElementById('diag-pdf-descartadas');
  const elLog = document.getElementById('panel-log-descartadas-pdf');

  if (elPag) elPag.textContent = d.paginas_procesadas ?? 0;
  if (elReg) elReg.textContent = previewCatalogoPdfData.items.length;
  if (elDesc) elDesc.textContent = d.lineas_descartadas ?? 0;

  if (elLog) {
    const muestra = d.muestra_descartadas || [];
    elLog.innerHTML = muestra.length > 0
      ? muestra.map(line => `<div>• ${escapeHtml(line)}</div>`).join('')
      : '<div class="italic text-slate-400">No se descartaron líneas de encabezado/pie.</div>';
  }

  revalidarPreviewCatalogoPdf();
  renderTablaPreviewCatalogoPdf();
}

function revalidarPreviewCatalogoPdf() {
  const conteo = new Map();
  for (const item of previewCatalogoPdfData.items) {
    const cod = String(item.codigo || '').trim();
    conteo.set(cod, (conteo.get(cod) || 0) + 1);
  }

  let advTotal = 0;
  for (const item of previewCatalogoPdfData.items) {
    const cod = String(item.codigo || '').trim();
    const desc = String(item.descripcion || '').trim();
    if (!/^\d{4,5}-\d{4}$/.test(cod)) {
      item.advertencia = 'Código inválido (use XXXXX-XXXX)';
    } else if ((conteo.get(cod) || 0) > 1) {
      item.advertencia = 'Código duplicado';
    } else if (desc.length < 2) {
      item.advertencia = 'Sin descripción';
    } else {
      item.advertencia = null;
    }
    if (item.advertencia) advTotal++;
  }

  const elReg = document.getElementById('diag-pdf-registros');
  const elAdv = document.getElementById('diag-pdf-advertencias');
  const badgeAdv = document.getElementById('diag-pdf-badge-adv');
  if (elReg) elReg.textContent = previewCatalogoPdfData.items.length;
  if (elAdv) elAdv.textContent = advTotal;
  if (badgeAdv) {
    if (advTotal > 0) badgeAdv.classList.remove('hidden');
    else badgeAdv.classList.add('hidden');
  }
}

function renderTablaPreviewCatalogoPdf() {
  const tbody = document.getElementById('tbody-preview-catalogo-pdf');
  const contScroll = document.getElementById('contenedor-tabla-preview-pdf');
  if (!tbody) return;

  const scrollPrevio = contScroll ? contScroll.scrollTop : 0;
  const q = (document.getElementById('filtro-preview-pdf')?.value || '').trim().toLowerCase();
  const soloAdv = Boolean(document.getElementById('chk-solo-advertencias-pdf')?.checked);

  const filasHtml = [];
  previewCatalogoPdfData.items.forEach((item, idx) => {
    if (soloAdv && !item.advertencia) return;
    if (q) {
      const match =
        String(item.codigo || '').toLowerCase().includes(q) ||
        String(item.descripcion || '').toLowerCase().includes(q) ||
        String(item.categoria_general_nombre || '').toLowerCase().includes(q) ||
        String(item.subcategoria_nombre || '').toLowerCase().includes(q);
      if (!match) return;
    }

    const nivelBadge = item.nivel === 'general'
      ? '<span class="px-1.5 py-0.5 rounded bg-orange-100 text-orange-700 text-[10px] font-bold">General</span>'
      : (String(item.codigo || '').endsWith('-0000')
          ? '<span class="px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 text-[10px] font-bold">Subcategoría</span>'
          : '<span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold">Específica</span>');

    const jerarquiaTexto = item.nivel === 'general'
      ? '<span class="text-slate-400 italic">Nivel principal</span>'
      : `<div class="text-[10px] leading-tight">
           <div class="font-semibold text-slate-700 truncate max-w-[200px]" title="${escapeHtml(item.categoria_general_nombre || '')}">${escapeHtml(item.categoria_general_codigo || '')} ${escapeHtml(item.categoria_general_nombre || '')}</div>
           ${item.subcategoria_nombre && item.subcategoria_codigo !== item.codigo
             ? `<div class="text-slate-500 truncate max-w-[200px]" title="${escapeHtml(item.subcategoria_nombre)}">↳ ${escapeHtml(item.subcategoria_codigo || '')} ${escapeHtml(item.subcategoria_nombre)}</div>`
             : ''}
         </div>`;

    let estadoHtml = '<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[10px] font-bold"><i class="fa-solid fa-check"></i> OK</span>';
    if (item.advertencia === 'Código duplicado') {
      estadoHtml = `<button type="button" onclick="abrirModalResolverDuplicado(${idx})" class="w-full text-left px-2 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 text-[10px] font-bold transition cursor-pointer flex items-center gap-1" title="Clic para comparar con el otro registro duplicado y resolverlo">
        <i class="fa-solid fa-triangle-exclamation text-amber-700"></i>
        <span class="underline decoration-dotted">Código duplicado</span>
      </button>`;
    } else if (item.advertencia) {
      estadoHtml = `<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold block" title="${escapeHtml(item.advertencia)}"><i class="fa-solid fa-triangle-exclamation"></i> ${escapeHtml(item.advertencia)}</span>`;
    }

    filasHtml.push(`
      <tr data-preview-row="${idx}" class="${item.advertencia ? 'bg-amber-50/40' : 'hover:bg-slate-50'} transition-colors">
        <td class="py-1.5 px-2.5 text-slate-400 font-mono text-[10px]">${idx + 1}</td>
        <td class="py-1.5 px-2.5">${nivelBadge}</td>
        <td class="py-1.5 px-2.5">${jerarquiaTexto}</td>
        <td class="py-1.5 px-2.5">
          <input type="text" value="${escapeHtml(item.codigo)}" onchange="editarCeldaPreviewPdf(${idx}, 'codigo', this.value)" class="w-28 px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg font-mono text-xs font-bold focus:ring-2 focus:ring-blue-500">
        </td>
        <td class="py-1.5 px-2.5">
          <input type="text" value="${escapeHtml(item.descripcion)}" onchange="editarCeldaPreviewPdf(${idx}, 'descripcion', this.value)" class="w-full min-w-[200px] px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:ring-2 focus:ring-blue-500">
        </td>
        <td class="py-1.5 px-2.5">${estadoHtml}</td>
        <td class="py-1.5 px-2.5 text-center">
          <button type="button" onclick="eliminarFilaPreviewPdf(${idx})" class="p-1 text-slate-400 hover:text-red-600 rounded transition" title="Quitar fila">
            <i class="fa-solid fa-trash-can text-xs"></i>
          </button>
        </td>
      </tr>
    `);
  });

  tbody.innerHTML = filasHtml.length > 0
    ? filasHtml.join('')
    : '<tr><td colspan="7" class="py-6 text-center text-slate-400">No hay registros que coincidan con el filtro.</td></tr>';

  if (contScroll) contScroll.scrollTop = scrollPrevio;
}

function abrirModalResolverDuplicado(idxActual) {
  const itemActual = previewCatalogoPdfData.items[idxActual];
  if (!itemActual) return;

  const codigo = String(itemActual.codigo || '').trim();
  const relacionados = previewCatalogoPdfData.items
    .map((it, i) => ({ item: it, idx: i }))
    .filter(entry => String(entry.item.codigo || '').trim() === codigo);

  if (relacionados.length <= 1) {
    revalidarPreviewCatalogoPdf();
    renderTablaPreviewCatalogoPdf();
    return;
  }

  const elCod = document.getElementById('dup-modal-codigo');
  const elDiag = document.getElementById('dup-modal-diagnostico');
  const cont = document.getElementById('dup-modal-contenido');
  if (elCod) elCod.textContent = codigo;

  // Clasificar si es doble lectura (una vacía o descripciones iguales) vs duplicación real
  const descsNoVacias = relacionados.map(r => String(r.item.descripcion || '').trim()).filter(Boolean);
  const tieneVacia = relacionados.some(r => String(r.item.descripcion || '').trim().length < 2);
  const unicas = new Set(descsNoVacias.map(d => d.toUpperCase()));
  const tipoDiag = (tieneVacia || unicas.size <= 1)
    ? 'Posible doble lectura en el PDF (una fila vacía o descripción idéntica).'
    : 'Duplicación con descripciones distintas: revisa cuál descripción deseas conservar.';
  if (elDiag) elDiag.textContent = `${relacionados.length} registros comparten el código ${codigo}. ${tipoDiag}`;

  if (cont) {
    cont.innerHTML = `<div class="grid grid-cols-1 md:grid-cols-2 gap-3">${relacionados.map(({ item, idx }) => {
      const esActual = idx === idxActual;
      const descTxt = String(item.descripcion || '').trim();
      const nivelTxt = item.nivel === 'general'
        ? 'Categoría General'
        : (String(item.codigo || '').endsWith('-0000') ? 'Subcategoría' : 'Específica / Ítem');
      const jerarquia = item.nivel === 'general'
        ? 'Nivel principal'
        : `${item.categoria_general_codigo || ''} ${item.categoria_general_nombre || ''}${item.subcategoria_nombre && item.subcategoria_codigo !== item.codigo ? ' → ' + item.subcategoria_nombre : ''}`;

      return `
        <div class="rounded-2xl border p-3.5 space-y-2.5 flex flex-col justify-between ${esActual ? 'border-blue-300 bg-blue-50/40' : 'border-amber-200 bg-amber-50/30'}">
          <div class="space-y-1.5">
            <div class="flex items-center justify-between gap-2">
              <span class="px-2 py-0.5 rounded-lg text-[10px] font-bold ${esActual ? 'bg-blue-600 text-white' : 'bg-amber-200 text-amber-900'}">
                ${esActual ? `Registro Actual (Fila #${idx + 1})` : `Otro Registro (Fila #${idx + 1})`}
              </span>
              ${item.pagina ? `<span class="text-[10px] font-semibold text-slate-400">Pág. ${item.pagina}</span>` : ''}
            </div>
            <div class="text-[11px] text-slate-600">
              <span class="font-bold text-slate-800">${escapeHtml(nivelTxt)}</span> · <span class="text-slate-500">${escapeHtml(jerarquia)}</span>
            </div>
            <div class="bg-white rounded-xl border border-slate-200 p-2.5 text-xs">
              <span class="block text-[10px] uppercase font-bold text-slate-400 mb-0.5">Descripción</span>
              ${descTxt
                ? `<p class="font-semibold text-slate-800 break-words">${escapeHtml(descTxt)}</p>`
                : '<p class="italic text-red-600 font-semibold">(Descripción vacía)</p>'}
            </div>
          </div>

          <div class="flex flex-wrap gap-1.5 pt-2 border-t border-slate-200/70">
            ${!esActual ? `
              <button type="button" onclick="irAFilaPreviewPdf(${idx})" class="py-1.5 px-2.5 bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 rounded-xl text-[11px] font-bold transition flex items-center gap-1">
                <i class="fa-solid fa-location-crosshairs"></i> Ir a la otra fila
              </button>` : ''}
            <button type="button" onclick="conservarSoloEsteDuplicado(${idx})" class="flex-1 py-1.5 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[11px] font-bold transition flex items-center justify-center gap-1">
              <i class="fa-solid fa-check"></i> Conservar solo este
            </button>
            <button type="button" onclick="eliminarDuplicadoDesdeModal(${idx}, ${idxActual})" class="py-1.5 px-2.5 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 rounded-xl text-[11px] font-bold transition flex items-center gap-1" title="Eliminar esta fila">
              <i class="fa-solid fa-trash-can"></i> Eliminar
            </button>
          </div>
        </div>
      `;
    }).join('')}</div>`;
  }

  document.getElementById('modal-resolver-duplicado-pdf')?.classList.remove('hidden');
}

function cerrarModalResolverDuplicado() {
  document.getElementById('modal-resolver-duplicado-pdf')?.classList.add('hidden');
}

function irAFilaPreviewPdf(idxDestino) {
  cerrarModalResolverDuplicado();
  let filaEl = document.querySelector(`tr[data-preview-row="${idxDestino}"]`);
  // Si la fila está oculta por el filtro de texto, limpiar solo el filtro si hace falta
  if (!filaEl) {
    const filtro = document.getElementById('filtro-preview-pdf');
    if (filtro && filtro.value) {
      filtro.value = '';
      renderTablaPreviewCatalogoPdf();
      filaEl = document.querySelector(`tr[data-preview-row="${idxDestino}"]`);
    }
  }
  if (filaEl) {
    filaEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    filaEl.classList.add('ring-2', 'ring-blue-500', 'bg-blue-100/70');
    setTimeout(() => {
      filaEl.classList.remove('ring-2', 'ring-blue-500', 'bg-blue-100/70');
    }, 2200);
  }
}

function conservarSoloEsteDuplicado(idxConservar) {
  const elegido = previewCatalogoPdfData.items[idxConservar];
  if (!elegido) return;
  const codigo = String(elegido.codigo || '').trim();

  previewCatalogoPdfData.items = previewCatalogoPdfData.items.filter(
    (it, i) => i === idxConservar || String(it.codigo || '').trim() !== codigo
  );
  cerrarModalResolverDuplicado();
  revalidarPreviewCatalogoPdf();
  renderTablaPreviewCatalogoPdf();
  mostrarNotificacionFlotante(`Código ${codigo} resuelto: se conservó la fila seleccionada.`, 'success');
}

function eliminarDuplicadoDesdeModal(idxEliminar, idxActualAnterior) {
  const eliminado = previewCatalogoPdfData.items[idxEliminar];
  if (!eliminado) return;
  const codigo = String(eliminado.codigo || '').trim();

  previewCatalogoPdfData.items.splice(idxEliminar, 1);
  revalidarPreviewCatalogoPdf();
  renderTablaPreviewCatalogoPdf();

  const restantes = previewCatalogoPdfData.items
    .map((it, i) => ({ it, i }))
    .filter(e => String(e.it.codigo || '').trim() === codigo);

  if (restantes.length <= 1) {
    cerrarModalResolverDuplicado();
    mostrarNotificacionFlotante(`Duplicado de ${codigo} resuelto.`, 'success');
  } else {
    const nuevoIdxActual = restantes[0].i;
    abrirModalResolverDuplicado(nuevoIdxActual);
  }
}

function editarCeldaPreviewPdf(idx, campo, valor) {
  if (!previewCatalogoPdfData.items[idx]) return;
  previewCatalogoPdfData.items[idx][campo] = String(valor || '').trim();
  revalidarPreviewCatalogoPdf();
  renderTablaPreviewCatalogoPdf();
}

function eliminarFilaPreviewPdf(idx) {
  previewCatalogoPdfData.items.splice(idx, 1);
  revalidarPreviewCatalogoPdf();
  renderTablaPreviewCatalogoPdf();
}

async function confirmarImportacionCatalogoPdf() {
  if (!previewCatalogoPdfData.items || previewCatalogoPdfData.items.length === 0) {
    mostrarError('Sin registros', 'No hay registros en la vista previa para guardar.');
    return;
  }

  revalidarPreviewCatalogoPdf();
  const conError = previewCatalogoPdfData.items.filter(i => Boolean(i.advertencia));
  if (conError.length > 0) {
    renderTablaPreviewCatalogoPdf();
    mostrarError(
      'Advertencias pendientes',
      `Hay ${conError.length} fila(s) con códigos duplicados, inválidos o sin descripción. Corrígelas o elimínalas antes de confirmar.`
    );
    return;
  }

  const modoRadio = document.querySelector('input[name="modo-catalogo-pdf"]:checked');
  const modo = modoRadio ? modoRadio.value : 'actualizar';

  if (modo === 'reemplazar') {
    const confirmado = await mostrarConfirmacion(
      '¿Reemplazar todo el catálogo?',
      `Se eliminará el catálogo actual de la base de datos y se guardarán únicamente los ${previewCatalogoPdfData.items.length} registros de esta vista previa. ¿Deseas continuar?`,
      null,
      'Sí, reemplazar catálogo',
      true
    );
    if (!confirmado) return;
  }

  const btn = document.getElementById('btn-confirmar-catalogo-pdf');
  const resBox = document.getElementById('resultado-catalogo-pdf');
  const textoOriginal = btn ? btn.innerHTML : '';
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Guardando...';
  }

  try {
    const res = await apiFetch('/api/catalogo/confirmar-pdf', {
      method: 'POST',
      body: JSON.stringify({
        archivo: previewCatalogoPdfData.archivo,
        modo,
        items: previewCatalogoPdfData.items.map(i => ({ codigo: i.codigo, descripcion: i.descripcion }))
      })
    });
    const data = await res.json();

    if (!res.ok) {
      if (resBox) {
        resBox.className = 'p-3 rounded-2xl border border-red-200 bg-red-50 text-red-700 text-xs shrink-0';
        resBox.innerHTML = `<strong>Error:</strong> ${escapeHtml(data.mensaje || data.error || 'No se pudo guardar.')}`;
        resBox.classList.remove('hidden');
      }
      return;
    }

    const r = data.resumen || {};
    if (resBox) {
      resBox.className = 'p-3 rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs space-y-1 shrink-0';
      resBox.innerHTML = `
        <p class="font-bold"><i class="fa-solid fa-circle-check mr-1"></i> ${escapeHtml(data.mensaje)}</p>
        <p class="text-[11px]">Procesados: <strong>${r.total_extraidos || 0}</strong> · Añadidos: <strong>${r.anadidos || 0}</strong> · Actualizados: <strong>${r.actualizados || 0}</strong> · Conservados: <strong>${r.conservados || 0}</strong></p>
      `;
      resBox.classList.remove('hidden');
    }

    await cargarCatalogoClasificacion();
    await cargarResumenCatalogoConfig();
    mostrarNotificacionFlotante('Catálogo guardado correctamente en la base de datos.', 'success');
  } catch (err) {
    console.error('[CATALOGO CONFIRMAR]', err);
    mostrarError('Error de conexión', 'No se pudo guardar el catálogo.');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = textoOriginal;
    }
  }
}

function abrirModalCatalogoManual() {
  const modal = document.getElementById('modal-catalogo-manual');
  const form = document.getElementById('form-catalogo-manual');
  const selGen = document.getElementById('manual-cat-general');
  if (form) form.reset();

  if (selGen) {
    const generales = (state.catalogoClasificacion || []).filter(c => c.nivel === 'general');
    selGen.innerHTML = '<option value="">-- Seleccione Categoría General --</option>';
    generales.forEach((g) => {
      const opt = document.createElement('option');
      opt.value = g.codigo;
      opt.textContent = `${g.codigo} — ${g.descripcion}`;
      selGen.appendChild(opt);
    });
  }

  toggleNivelManualCatalogo();
  actualizarSubcategoriasPadreManual();
  if (modal) modal.classList.remove('hidden');
}

function cerrarModalCatalogoManual() {
  const modal = document.getElementById('modal-catalogo-manual');
  if (modal) modal.classList.add('hidden');
}

function toggleNivelManualCatalogo() {
  const nivel = document.getElementById('manual-cat-nivel')?.value || 'subcategoria';
  const grupoPadres = document.getElementById('grupo-manual-padres');
  if (grupoPadres) {
    if (nivel === 'general') grupoPadres.classList.add('hidden');
    else grupoPadres.classList.remove('hidden');
  }
}

function actualizarSubcategoriasPadreManual() {
  const catCodigo = document.getElementById('manual-cat-general')?.value || '';
  const selSub = document.getElementById('manual-cat-subcategoria');
  if (!selSub) return;

  selSub.innerHTML = '<option value="">-- Directo bajo la Categoría General --</option>';
  if (!catCodigo) return;

  const pref2 = catCodigo.split('-')[0].substring(0, 2);
  const grupos = (state.catalogoClasificacion || []).filter(c =>
    c.nivel === 'subcategoria' &&
    c.codigo.endsWith('-0000') &&
    (c.codigo_padre === catCodigo || c.codigo.startsWith(pref2))
  );

  grupos.forEach((gr) => {
    const opt = document.createElement('option');
    opt.value = gr.codigo;
    opt.textContent = `${gr.codigo} — ${gr.descripcion}`;
    selSub.appendChild(opt);
  });
}

async function guardarItemManualCatalogo(e) {
  e.preventDefault();
  const nivel = document.getElementById('manual-cat-nivel')?.value || 'subcategoria';
  const codigo_general = document.getElementById('manual-cat-general')?.value || '';
  const codigo_subcategoria = document.getElementById('manual-cat-subcategoria')?.value || '';
  const codigo = document.getElementById('manual-cat-codigo')?.value.trim() || '';
  const descripcion = document.getElementById('manual-cat-descripcion')?.value.trim() || '';
  const btn = document.getElementById('btn-submit-catalogo-manual');

  if (nivel === 'subcategoria' && !codigo_general) {
    mostrarError('Campo obligatorio', 'Seleccione una Categoría General existente.');
    return;
  }
  if (descripcion.length < 2) {
    mostrarError('Campo obligatorio', 'Ingrese un nombre o descripción válida.');
    return;
  }

  const textoOriginal = btn ? btn.innerHTML : '';
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Guardando...';
  }

  try {
    const res = await apiFetch('/api/catalogo/manual', {
      method: 'POST',
      body: JSON.stringify({ nivel, codigo_general, codigo_subcategoria, codigo, descripcion })
    });
    const data = await res.json();

    if (!res.ok) {
      mostrarError('No se pudo guardar', data.mensaje || data.error || 'Error al registrar en el catálogo.');
      return;
    }

    cerrarModalCatalogoManual();
    await cargarCatalogoClasificacion();
    await cargarResumenCatalogoConfig();
    mostrarExito('Agregado al Catálogo', data.mensaje || 'Clasificación guardada y disponible de inmediato.');
  } catch (err) {
    console.error('[CATALOGO MANUAL]', err);
    mostrarError('Error de conexión', 'No se pudo guardar la clasificación.');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = textoOriginal;
    }
  }
}

/**
 * Abre el modal de carga e importación de Base de Datos
 */
async function abrirModalImportarExcel() {
  const input = document.getElementById('input-excel-file');
  if (input) input.value = '';
  const radioActualizar = document.querySelector('input[name="modo-importacion-excel"][value="actualizar"]');
  if (radioActualizar) radioActualizar.checked = true;
  const modal = document.getElementById('modal-importar-excel');
  if (modal) modal.classList.remove('hidden');
}

/**
 * Cierra el modal de carga e importación de Base de Datos
 */
function cerrarModalImportarExcel() {
  const modal = document.getElementById('modal-importar-excel');
  if (modal) modal.classList.add('hidden');
}

/**
 * Procesa la carga de base de datos leyendo el modo seleccionado (Actualizar o Reemplazar)
 */
async function procesarCargaExcelConModo() {
  const fileInput = document.getElementById('input-excel-file');
  if (!fileInput.files || fileInput.files.length === 0) {
    mostrarError('Archivo Requerido', 'Seleccione un archivo Excel institucional (.xlsx o .xls).');
    return;
  }
  const radioModo = document.querySelector('input[name="modo-importacion-excel"]:checked');
  const modo = radioModo ? radioModo.value : 'actualizar';
  await ejecutarImportacionExcel(modo);
}

/**
 * Ejecuta el envío del archivo y modo de sincronización al backend
 * Asegura la persistencia en base de datos y la actualización visual inmediata en inventario
 */
async function ejecutarImportacionExcel(modo) {
  const fileInput = document.getElementById('input-excel-file');
  if (!fileInput.files || fileInput.files.length === 0) return;

  const btn = document.getElementById('btn-procesar-carga-excel');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i> Procesando...';
  }

  const formData = new FormData();
  formData.append('archivo', fileInput.files[0]);
  formData.append('modo', modo);

  try {
    const res = await apiFetch('/api/excel/importar', {
      method: 'POST',
      body: formData
    });

    const data = await res.json();
    if (!res.ok) {
      mostrarError('Error en Importación', data.error || 'No se pudo procesar el archivo Excel.');
      return;
    }

    cerrarModalImportarExcel();
    mostrarExito(
      'Base de Datos Cargada con Éxito',
      `Sincronización completada (${modo === 'reemplazar' ? 'Reemplazo' : 'Actualización'}). Bienes procesados: ${data.resumen.totalProcesadas} | Nuevos: ${data.resumen.insertados} | Actualizados: ${data.resumen.actualizados}. Los datos han quedado persistidos en la base de datos y el inventario ha sido actualizado.`
    );

    // Navegar y recargar automáticamente la vista de Base de Datos para asegurar visibilidad inmediata
    navegarA('inventario');
    cargarListaBienes();
    cargarDashboard();

  } catch (error) {
    mostrarError('Fallo de Importación', error.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-cloud-arrow-up mr-1"></i> Cargar Datos';
    }
  }
}

// ==============================================================================
// 16. MÓDULO DE DESINCORPORACIÓN (ADMINISTRADOR)
// ==============================================================================
/**
 * Inicia el escáner de cámara QR directamente para el módulo de desincorporación
 */
function iniciarEscaneoDesincorporacion() {
  state.escaneoDesincorporacion = true;
  navegarA('qr');
  iniciarEscanerCamara();
}

async function buscarBienParaDesincorporar() {
  const codigo = document.getElementById('input-desinc-buscar').value.trim();
  if (!codigo) {
    mostrarError('Campo Requerido', 'Ingrese un número de bien público o código de barras.');
    return;
  }

  const resBox = document.getElementById('desinc-resultado-box');
  const listaItems = document.getElementById('desinc-items-lista');
  listaItems.innerHTML = '<p class="text-xs text-slate-400 py-2">Consultando...</p>';

  try {
    const res = await apiFetch(`/api/desincorporar/buscar?codigo=${encodeURIComponent(codigo)}`);
    const data = await res.json();

    if (!res.ok) {
      if (data && data.es_qr_disponible) {
        abrirModalAsignarQrEscaneado(data.codigo_qr || codigo, 'desincorporar');
        resBox.classList.add('hidden');
        return;
      }
      mostrarError('No encontrado', data.error || 'No se encontraron bienes activos.');
      resBox.classList.add('hidden');
      return;
    }

    listaItems.innerHTML = '';
    resBox.classList.remove('hidden');

    data.items.forEach(item => {
      const div = document.createElement('div');
      div.className = 'flex items-center justify-between p-3 bg-white rounded-xl border border-slate-200';
      div.innerHTML = `
        <div class="flex items-center gap-3">
          <input type="checkbox" value="${item.id}" checked class="chk-desinc-item w-4 h-4 text-red-600 rounded">
          <div>
            <p class="font-bold text-slate-800 text-xs">${item.descripcion}</p>
            <span class="text-[10px] text-slate-400 font-mono">Bien: ${item.bien_publico} | Serial: ${item.serial} | Área: ${item.unidad_trabajo}</span>
          </div>
        </div>
        <span class="text-[10px] font-bold px-2 py-0.5 rounded ${item.estado === 'OPERATIVO' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}">
          ${item.estado}
        </span>
      `;
      listaItems.appendChild(div);
    });

  } catch (error) {
    mostrarError('Error', error.message);
  }
}

function confirmarEjecucionDesincorporar() {
  const checkboxes = document.querySelectorAll('.chk-desinc-item:checked');
  const itemIds = Array.from(checkboxes).map(c => parseInt(c.value));
  const justificacion = document.getElementById('desinc-justificacion').value.trim();

  if (itemIds.length === 0) {
    mostrarError('Selección Requerida', 'Debe marcar al menos un ítem para desincorporar.');
    return;
  }

  if (!justificacion || justificacion.length < 5) {
    mostrarError('Justificación Requerida', 'Debe ingresar un motivo o justificación técnica detallada.');
    return;
  }

  mostrarConfirmacion(
    'Confirmar Desincorporación',
    `¿Está seguro de desincorporar formalmente ${itemIds.length} bien(es)? Saldrán del inventario activo y quedarán en el histórico de bajas.`,
    async () => {
      try {
        const res = await apiFetch('/api/desincorporar/ejecutar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            item_ids: itemIds,
            motivo_justificacion: justificacion
          })
        });

        const data = await res.json();
        if (!res.ok) {
          mostrarError('Error', data.mensaje || data.error);
          return;
        }

        mostrarExito('Desincorporación Exitosa', data.mensaje);
        document.getElementById('input-desinc-buscar').value = '';
        document.getElementById('desinc-justificacion').value = '';
        document.getElementById('desinc-resultado-box').classList.add('hidden');
        cargarDashboard();

      } catch (error) {
        mostrarError('Error en Desincorporación', error.message);
      }
    }
  );
}

async function abrirInformeDesincorporaciones() {
  try {
    const res = await apiFetch('/api/desincorporar/informe');
    if (!res.ok) return;
    const items = await res.json();

    const tbody = document.getElementById('tabla-informe-desinc-body');
    const listaMovil = document.getElementById('lista-informe-desinc-movil');
    if (tbody) tbody.innerHTML = '';
    if (listaMovil) listaMovil.innerHTML = '';

    if (items.length === 0) {
      if (tbody) {
        tbody.innerHTML = '<tr><td colspan="8" class="py-6 text-center text-slate-400">No hay bienes desincorporados registrados.</td></tr>';
      }
      if (listaMovil) {
        listaMovil.innerHTML = '<div class="py-6 text-center text-xs text-slate-400">No hay bienes desincorporados registrados.</div>';
      }
    } else {
      items.forEach(d => {
        if (tbody) {
          tbody.innerHTML += `
            <tr class="hover:bg-red-50/30">
              <td class="py-2.5 px-2.5 text-[11px] text-slate-500 font-mono">${d.fecha}</td>
              <td class="py-2.5 px-2.5 font-mono font-bold text-slate-900">${d.bien_publico}</td>
              <td class="py-2.5 px-2.5 font-semibold text-slate-800">${d.descripcion_bien}</td>
              <td class="py-2.5 px-2.5 text-[11px] font-mono text-slate-500">${d.serial || 'NO POSEE'}</td>
              <td class="py-2.5 px-2.5 text-[11px] font-bold text-slate-700">${d.unidad_trabajo || 'DEPOSITO'}</td>
              <td class="py-2.5 px-2.5 text-[11px] text-slate-700 font-medium">${d.responsable_uso || 'SIN ASIGNAR'}</td>
              <td class="py-2.5 px-2.5 text-slate-600 max-w-xs truncate" title="${d.motivo_justificacion}">${d.motivo_justificacion}</td>
              <td class="py-2.5 px-2.5 text-slate-500 font-semibold">${d.desincorporado_por}</td>
            </tr>
          `;
        }

        // Tarjeta móvil compacta sin scroll horizontal
        if (listaMovil) {
          listaMovil.innerHTML += `
            <div class="bg-slate-50 border border-slate-200 rounded-2xl p-3 space-y-2 text-xs">
              <div class="flex items-center justify-between gap-2">
                <span class="font-mono font-black text-slate-900 bg-white border border-slate-200 px-2 py-0.5 rounded-lg">${d.bien_publico}</span>
                <span class="text-[10px] font-mono text-slate-500">${d.fecha}</span>
              </div>
              <p class="font-bold text-slate-800 leading-snug break-words">${d.descripcion_bien}</p>
              <div class="grid grid-cols-2 gap-1.5 text-[11px] bg-white rounded-xl p-2 border border-slate-100">
                <div class="min-w-0">
                  <span class="text-[9px] font-bold uppercase text-slate-400 block">Serial</span>
                  <span class="font-mono text-slate-700 break-all">${d.serial || 'NO POSEE'}</span>
                </div>
                <div class="min-w-0">
                  <span class="text-[9px] font-bold uppercase text-slate-400 block">Unidad</span>
                  <span class="font-bold text-slate-700 break-words">${d.unidad_trabajo || 'DEPOSITO'}</span>
                </div>
                <div class="min-w-0">
                  <span class="text-[9px] font-bold uppercase text-slate-400 block">Custodio</span>
                  <span class="text-slate-700 break-words">${d.responsable_uso || 'SIN ASIGNAR'}</span>
                </div>
                <div class="min-w-0">
                  <span class="text-[9px] font-bold uppercase text-slate-400 block">Autorizado por</span>
                  <span class="font-semibold text-slate-700 break-words">${d.desincorporado_por}</span>
                </div>
              </div>
              <div class="text-[11px] text-red-900 bg-red-50/80 border border-red-100 rounded-xl p-2 break-words">
                <span class="font-bold">Motivo:</span> ${d.motivo_justificacion}
              </div>
            </div>
          `;
        }
      });
    }

    document.getElementById('modal-informe-desinc').classList.remove('hidden');
  } catch (e) {
    mostrarError('Error', 'No se pudo cargar el informe de desincorporaciones.');
  }
}

function cerrarModalInformeDesinc() {
  document.getElementById('modal-informe-desinc').classList.add('hidden');
}

// ==============================================================================
// 17. GESTIÓN DE USUARIOS Y AUDITORÍA ROOT
// ==============================================================================
function seleccionarSubtabAdmin(subtab) {
  const esRoot = state.usuario && state.usuario.rol === 'root';
  if ((subtab === 'auditoria-root' || subtab === 'sesiones-root') && !esRoot) {
    subtab = 'trabajadores';
  }
  state.subtabAdminActual = subtab;

  ['trabajadores', 'historial', 'auditoria-root', 'sesiones-root'].forEach(id => {
    const panel = document.getElementById(`panel-${id}`);
    const btn = document.getElementById(`subtab-${id}`);
    if (panel) panel.classList.add('hidden');
    if (btn) {
      const esRootBtn = id.includes('root');
      if (esRootBtn && !esRoot) {
        btn.className = 'py-2 px-3 sm:px-4 rounded-xl text-[11px] sm:text-xs font-bold transition bg-purple-100 text-purple-700 hover:bg-purple-200 root-only hidden whitespace-nowrap shrink-0 flex items-center gap-1.5';
      } else {
        btn.className = 'py-2 px-3 sm:px-4 rounded-xl text-[11px] sm:text-xs font-bold transition bg-slate-100 text-slate-700 hover:bg-slate-200 whitespace-nowrap shrink-0 flex items-center gap-1.5' + (esRootBtn ? ' root-only' : '');
      }
    }
  });

  const panelActivo = document.getElementById(`panel-${subtab}`);
  const btnActivo = document.getElementById(`subtab-${subtab}`);
  if (panelActivo) {
    if (subtab.includes('root') && !esRoot) {
      panelActivo.classList.add('hidden');
    } else {
      panelActivo.classList.remove('hidden');
    }
  }
  if (btnActivo) {
    if (subtab.includes('root') && !esRoot) {
      btnActivo.classList.add('hidden');
    } else {
      btnActivo.className = (subtab === 'auditoria-root' || subtab === 'sesiones-root')
        ? 'py-2 px-3 sm:px-4 rounded-xl text-[11px] sm:text-xs font-bold transition bg-purple-600 text-white root-only whitespace-nowrap shrink-0 flex items-center gap-1.5'
        : 'py-2 px-3 sm:px-4 rounded-xl text-[11px] sm:text-xs font-bold transition bg-orange-600 text-white whitespace-nowrap shrink-0 flex items-center gap-1.5';
      if (window.innerWidth <= 768 && btnActivo.scrollIntoView) {
        btnActivo.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      }
    }
  }

  if (subtab === 'trabajadores') cargarUsuariosAdmin();
  if (subtab === 'historial') cargarHistorialBienesAdmin();
  if (subtab === 'auditoria-root' && esRoot) cargarAuditoriaRoot();
  if (subtab === 'sesiones-root' && esRoot) cargarSesionesRoot();
}

async function cargarUsuariosAdmin() {
  try {
    const res = await apiFetch('/api/auth/usuarios');
    if (!res.ok) return;
    const usuarios = await res.json();
    const tbody = document.getElementById('tabla-usuarios-body');
    const cardsMovil = document.getElementById('lista-usuarios-cards-movil');
    if (tbody) tbody.innerHTML = '';
    if (cardsMovil) cardsMovil.innerHTML = '';

    usuarios.forEach(u => {
      const esPropioUsuario = state.usuario && (state.usuario.id === u.id || state.usuario.username === u.username);
      const uDataEncoded = encodeURIComponent(JSON.stringify(u));

      // 1. Fila de tabla para escritorio
      if (tbody) {
        tbody.innerHTML += `
          <tr class="hover:bg-slate-50 transition">
            <td class="py-3 px-4 font-bold font-mono text-slate-900">${u.username}</td>
            <td class="py-3 px-4 font-semibold text-slate-800 flex items-center gap-2">
              <img src="${u.foto_perfil || '/img/default-avatar.svg'}" onerror="this.src='/img/default-avatar.svg'" class="w-6 h-6 rounded-full object-cover border border-slate-200">
              <span>${u.nombre}</span>
            </td>
            <td class="py-3 px-4">
              <span class="px-2 py-0.5 rounded text-[10px] font-bold ${u.rol === 'trabajador' ? 'bg-orange-100 text-orange-700' : 'bg-purple-100 text-purple-700'}">
                ${u.rol.toUpperCase()}
              </span>
            </td>
            <td class="py-3 px-4 text-slate-500">${u.cargo || 'Funcionario'}</td>
            <td class="py-3 px-4 text-right whitespace-nowrap">
              <div class="inline-flex items-center gap-1.5">
                <button onclick="prepararEdicionUsuario('${uDataEncoded}')" class="p-1.5 text-blue-600 hover:text-blue-800 hover:bg-blue-50 rounded-lg transition" title="Editar datos del usuario">
                  <i class="fa-solid fa-pen text-xs"></i>
                </button>
                <button onclick="abrirModalResetPass(${u.id}, '${u.nombre.replace(/'/g, "\\'")}')" class="p-1.5 text-amber-600 hover:text-amber-800 hover:bg-amber-50 rounded-lg transition" title="Restablecer contraseña">
                  <i class="fa-solid fa-key text-xs"></i>
                </button>
                ${esPropioUsuario ? `
                  <button disabled class="p-1.5 text-slate-300 cursor-not-allowed rounded-lg" title="No puede eliminar su propia cuenta">
                    <i class="fa-solid fa-trash-can text-xs"></i>
                  </button>
                ` : `
                  <button onclick="confirmarEliminarUsuario(${u.id}, '${u.username.replace(/'/g, "\\'")}', '${u.nombre.replace(/'/g, "\\'")}')" class="p-1.5 text-red-600 hover:text-red-800 hover:bg-red-50 rounded-lg transition" title="Eliminar usuario">
                    <i class="fa-solid fa-trash-can text-xs"></i>
                  </button>
                `}
              </div>
            </td>
          </tr>
        `;
      }

      // 2. Tarjeta limpia para móvil (sin desbordamiento horizontal)
      if (cardsMovil) {
        const card = document.createElement('div');
        card.className = 'bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs space-y-3';
        card.innerHTML = `
          <div class="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
            <div class="flex items-center gap-2.5 min-w-0">
              <img src="${u.foto_perfil || '/img/default-avatar.svg'}" onerror="this.src='/img/default-avatar.svg'" class="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0">
              <div class="min-w-0">
                <p class="text-xs font-bold text-slate-900 truncate">${u.nombre}</p>
                <p class="text-[10px] font-mono text-slate-500 truncate">@${u.username}</p>
              </div>
            </div>
            <span class="px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${u.rol === 'trabajador' ? 'bg-orange-100 text-orange-700' : 'bg-purple-100 text-purple-700'}">
              ${u.rol.toUpperCase()}
            </span>
          </div>

          <div class="flex items-center justify-between text-xs">
            <span class="text-slate-500 font-medium">${u.cargo || 'Funcionario'}</span>
            <div class="flex items-center gap-1.5">
              <button onclick="prepararEdicionUsuario('${uDataEncoded}')" class="p-2 text-blue-600 hover:bg-blue-50 rounded-lg border border-blue-100 transition" title="Editar">
                <i class="fa-solid fa-pen text-xs"></i>
              </button>
              <button onclick="abrirModalResetPass(${u.id}, '${u.nombre.replace(/'/g, "\\'")}')" class="p-2 text-amber-600 hover:bg-amber-50 rounded-lg border border-amber-100 transition" title="Restablecer clave">
                <i class="fa-solid fa-key text-xs"></i>
              </button>
              ${esPropioUsuario ? `
                <button disabled class="p-2 text-slate-300 rounded-lg border border-slate-100 cursor-not-allowed">
                  <i class="fa-solid fa-trash-can text-xs"></i>
                </button>
              ` : `
                <button onclick="confirmarEliminarUsuario(${u.id}, '${u.username.replace(/'/g, "\\'")}', '${u.nombre.replace(/'/g, "\\'")}')" class="p-2 text-red-600 hover:bg-red-50 rounded-lg border border-red-100 transition" title="Eliminar">
                  <i class="fa-solid fa-trash-can text-xs"></i>
                </button>
              `}
            </div>
          </div>
        `;
        cardsMovil.appendChild(card);
      }
    });
  } catch (e) {
    console.error(e);
  }
}

let fotoEditUsrTemp = null;

function prepararEdicionUsuario(uEncoded) {
  try {
    const u = JSON.parse(decodeURIComponent(uEncoded));
    document.getElementById('edit-usr-id').value = u.id;
    document.getElementById('edit-usr-nombre').value = u.nombre;
    document.getElementById('edit-usr-username').value = u.username;
    document.getElementById('edit-usr-rol').value = u.rol;
    document.getElementById('edit-usr-cargo').value = u.cargo || '';

    fotoEditUsrTemp = u.foto_perfil || null;
    const avatarPreview = document.getElementById('edit-usr-avatar-preview');
    if (avatarPreview) {
      avatarPreview.src = u.foto_perfil || '/img/default-avatar.svg';
    }
    const fileInput = document.getElementById('edit-usr-foto');
    if (fileInput) fileInput.value = '';

    document.getElementById('modal-editar-usuario').classList.remove('hidden');
  } catch (err) {
    console.error('Error al decodificar usuario:', err);
  }
}

function previsualizarFotoEditUsr(input) {
  if (input.files && input.files[0]) {
    const reader = new FileReader();
    reader.onload = (e) => {
      fotoEditUsrTemp = e.target.result;
      const avatarPreview = document.getElementById('edit-usr-avatar-preview');
      if (avatarPreview) avatarPreview.src = fotoEditUsrTemp;
    };
    reader.readAsDataURL(input.files[0]);
  }
}

function eliminarFotoEditUsr() {
  fotoEditUsrTemp = null;
  const avatarPreview = document.getElementById('edit-usr-avatar-preview');
  if (avatarPreview) avatarPreview.src = '/img/default-avatar.svg';
  const fileInput = document.getElementById('edit-usr-foto');
  if (fileInput) fileInput.value = '';
}

function cerrarModalEditarUsuario() {
  document.getElementById('modal-editar-usuario').classList.add('hidden');
}

async function guardarEdicionUsuario(e) {
  e.preventDefault();
  const id = document.getElementById('edit-usr-id').value;
  const nombre = document.getElementById('edit-usr-nombre').value.trim();
  const username = document.getElementById('edit-usr-username').value.trim();
  const rol = document.getElementById('edit-usr-rol').value;
  const cargo = document.getElementById('edit-usr-cargo').value.trim();

  try {
    const res = await apiFetch(`/api/auth/usuarios/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nombre, username, rol, cargo, foto_perfil: fotoEditUsrTemp })
    });
    const data = await res.json();
    if (!res.ok) {
      mostrarError('Error al actualizar usuario', data.mensaje || data.error);
      return;
    }

    // Si es el usuario actual, actualizar la sesión local
    if (state.usuario && state.usuario.id == id) {
      state.usuario.nombre = nombre;
      state.usuario.cargo = cargo;
      state.usuario.foto_perfil = fotoEditUsrTemp;
      aplicarPermisosRol();
    }

    mostrarExito('Usuario Actualizado', data.mensaje);
    cerrarModalEditarUsuario();
    cargarUsuariosAdmin();
  } catch (err) {
    mostrarError('Error', err.message);
  }
}

async function confirmarEliminarUsuario(id, username, nombre) {
  mostrarConfirmacion(
    'Eliminar Usuario del Sistema',
    `¿Está seguro de eliminar formalmente la cuenta de '${nombre}' (@${username})? Se registrará el evento en la auditoría del sistema.`,
    async () => {
      try {
        const res = await apiFetch(`/api/auth/usuarios/${id}`, { method: 'DELETE' });
        const data = await res.json();
        if (!res.ok) {
          mostrarError('Error al eliminar usuario', data.mensaje || data.error);
          return;
        }
        mostrarExito('Usuario Eliminado', data.mensaje);
        cargarUsuariosAdmin();
      } catch (err) {
        mostrarError('Error', err.message);
      }
    },
    'Eliminar Usuario',
    true
  );
}

async function cargarHistorialBienesAdmin() {
  try {
    const res = await apiFetch('/api/auditoria/historial-bienes');
    if (!res.ok) return;
    const logs = await res.json();
    const tbody = document.getElementById('tabla-historial-body');
    const cardsMovil = document.getElementById('lista-historial-cards-movil');
    if (tbody) tbody.innerHTML = '';
    if (cardsMovil) cardsMovil.innerHTML = '';

    if (logs.length === 0) {
      if (tbody) tbody.innerHTML = '<tr><td colspan="5" class="py-6 text-center text-slate-400">No hay movimientos registrados.</td></tr>';
      if (cardsMovil) cardsMovil.innerHTML = '<div class="p-6 text-center text-slate-400 text-xs bg-white rounded-2xl border border-slate-200">No hay movimientos registrados.</div>';
      return;
    }

    logs.forEach(l => {
      // 1. Escritorio
      if (tbody) {
        tbody.innerHTML += `
          <tr class="hover:bg-slate-50">
            <td class="py-2.5 px-4 font-mono text-[11px] text-slate-500">${l.fecha}</td>
            <td class="py-2.5 px-4 font-mono font-bold text-slate-900">${l.bien_publico}</td>
            <td class="py-2.5 px-4 font-bold text-xs text-orange-600">${l.tipo_evento}</td>
            <td class="py-2.5 px-4 text-slate-700">${l.descripcion_cambio}</td>
            <td class="py-2.5 px-4 text-slate-500 font-semibold">${l.usuario_nombre} (${l.usuario_rol})</td>
          </tr>
        `;
      }

      // 2. Tarjetas Móvil
      if (cardsMovil) {
        const card = document.createElement('div');
        card.className = 'bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs space-y-2 text-xs';
        card.innerHTML = `
          <div class="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
            <span class="font-mono font-bold text-slate-900">${l.bien_publico}</span>
            <span class="font-bold text-[10px] px-2 py-0.5 rounded bg-orange-100 text-orange-700">${l.tipo_evento}</span>
          </div>
          <p class="text-slate-700 font-medium">${l.descripcion_cambio}</p>
          <div class="flex items-center justify-between text-[10px] text-slate-400 pt-1 border-t border-slate-50">
            <span><i class="fa-regular fa-clock mr-1"></i>${l.fecha}</span>
            <span class="font-semibold text-slate-600">${l.usuario_nombre} (${l.usuario_rol})</span>
          </div>
        `;
        cardsMovil.appendChild(card);
      }
    });
  } catch (e) {
    console.error(e);
  }
}

async function cargarAuditoriaRoot() {
  try {
    const res = await apiFetch('/api/auditoria/sistema');
    if (!res.ok) return;
    const auditoria = await res.json();
    const tbody = document.getElementById('tabla-auditoria-body');
    tbody.innerHTML = '';

    auditoria.forEach(a => {
      tbody.innerHTML += `
        <tr class="hover:bg-purple-50/40">
          <td class="py-2.5 px-4 font-mono text-[11px] text-slate-500">${a.fecha}</td>
          <td class="py-2.5 px-4 font-bold text-xs text-purple-700">${a.tipo_evento}</td>
          <td class="py-2.5 px-4 text-slate-700">${a.descripcion}</td>
          <td class="py-2.5 px-4 font-semibold text-slate-800">${a.usuario_nombre} (${a.usuario_rol})</td>
          <td class="py-2.5 px-4 font-mono text-[11px] text-slate-400">${a.ip || '127.0.0.1'}</td>
        </tr>
      `;
    });
  } catch (e) {
    console.error(e);
  }
}

async function cargarSesionesRoot() {
  try {
    const res = await apiFetch('/api/auditoria/sesiones');
    if (!res.ok) return;
    const sesiones = await res.json();
    const tbody = document.getElementById('tabla-sesiones-body');
    tbody.innerHTML = '';

    sesiones.forEach(s => {
      tbody.innerHTML += `
        <tr class="hover:bg-purple-50/40">
          <td class="py-2.5 px-4 font-mono text-[11px] text-slate-500">${s.fecha_dia}</td>
          <td class="py-2.5 px-4 font-bold text-slate-900">${s.usuario_nombre}</td>
          <td class="py-2.5 px-4">
            <span class="px-2 py-0.5 rounded text-[10px] font-bold ${s.usuario_rol === 'trabajador' ? 'bg-orange-100 text-orange-700' : 'bg-purple-100 text-purple-700'}">
              ${s.usuario_rol.toUpperCase()}
            </span>
          </td>
          <td class="py-2.5 px-4 font-bold text-slate-800">${s.horas_activo} h (${s.minutos_activo} min)</td>
          <td class="py-2.5 px-4 font-mono text-[11px] text-slate-500">${s.inicio_sesion}</td>
          <td class="py-2.5 px-4 font-mono text-[11px] text-slate-500">${s.ultimo_ping}</td>
        </tr>
      `;
    });
  } catch (e) {
    console.error(e);
  }
}

function abrirModalCrearUsuario() {
  document.getElementById('form-crear-usuario').reset();
  document.getElementById('modal-crear-usuario').classList.remove('hidden');
}

function cerrarModalCrearUsuario() {
  document.getElementById('modal-crear-usuario').classList.add('hidden');
}

async function ejecutarCrearUsuario(e) {
  e.preventDefault();
  const fileInput = document.getElementById('nuevo-usr-foto');
  let fotoBase64 = null;

  if (fileInput.files && fileInput.files[0]) {
    fotoBase64 = await new Promise(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsDataURL(fileInput.files[0]);
    });
  }

  const payload = {
    username: document.getElementById('nuevo-usr-username').value.trim(),
    nombre: document.getElementById('nuevo-usr-nombre').value.trim(),
    cargo: document.getElementById('nuevo-usr-cargo').value.trim(),
    rol: document.getElementById('nuevo-usr-rol').value,
    password: document.getElementById('nuevo-usr-password').value,
    foto_perfil: fotoBase64
  };

  try {
    const res = await apiFetch('/api/auth/usuarios', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const data = await res.json();
    if (!res.ok) {
      mostrarError('Error al crear usuario', data.mensaje || data.error);
      return;
    }

    mostrarExito('Usuario Creado', data.mensaje);
    cerrarModalCrearUsuario();
    cargarUsuariosAdmin();
  } catch (error) {
    mostrarError('Error', error.message);
  }
}

function abrirModalResetPass(userId, nombre) {
  document.getElementById('reset-target-id').value = userId;
  document.getElementById('reset-target-nombre').textContent = nombre;
  document.getElementById('reset-nueva-clave').value = '';
  document.getElementById('modal-reset-pass').classList.remove('hidden');
}

function cerrarModalResetPass() {
  document.getElementById('modal-reset-pass').classList.add('hidden');
}

async function ejecutarResetPassword(e) {
  e.preventDefault();
  const targetUserId = document.getElementById('reset-target-id').value;
  const nuevaPassword = document.getElementById('reset-nueva-clave').value;

  try {
    const res = await apiFetch('/api/auth/restablecer-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetUserId, nuevaPassword })
    });

    const data = await res.json();
    if (!res.ok) {
      mostrarError('Error', data.mensaje || data.error);
      return;
    }

    mostrarExito('Contraseña Restablecida', data.mensaje);
    cerrarModalResetPass();
  } catch (error) {
    mostrarError('Error', error.message);
  }
}

// ==============================================================================
// 18. GESTIÓN DE PERFIL PROPIO Y ENCUADRE DE FOTOS
// ==============================================================================
let fotoRecorteTemp = null;
let zoomFotoActual = 1.0;
let contextoFotoActual = 'perfil';

function abrirModalPerfil() {
  if (!state.usuario) return;
  const nombreDisp = document.getElementById('perfil-modal-nombre-disp');
  if (nombreDisp) nombreDisp.textContent = state.usuario.nombre;

  const inputNombre = document.getElementById('perfil-input-nombre');
  if (inputNombre) inputNombre.value = state.usuario.nombre;

  const inputUser = document.getElementById('perfil-input-username');
  if (inputUser) inputUser.value = state.usuario.username;

  const cargo = document.getElementById('perfil-modal-cargo');
  if (cargo) cargo.textContent = state.usuario.cargo || 'Funcionario';

  const rol = document.getElementById('perfil-modal-rol');
  if (rol) rol.textContent = state.usuario.rol.toUpperCase();

  const avatar = document.getElementById('perfil-modal-avatar');
  if (avatar) avatar.src = state.usuario.foto_perfil || '/img/default-avatar.svg';

  const formPass = document.getElementById('form-cambio-password');
  if (formPass) formPass.reset();

  document.getElementById('modal-perfil').classList.remove('hidden');
}

function cerrarModalPerfil() {
  document.getElementById('modal-perfil').classList.add('hidden');
}

async function guardarDatosPerfil(e) {
  e.preventDefault();
  const nombre = document.getElementById('perfil-input-nombre').value.trim();
  const username = document.getElementById('perfil-input-username').value.trim();

  if (!nombre || !username) {
    mostrarError('Campos Requeridos', 'Debe ingresar nombre y usuario.');
    return;
  }

  try {
    const res = await apiFetch('/api/auth/perfil', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nombre, username })
    });
    const data = await res.json();
    if (!res.ok) {
      mostrarError('Error al actualizar datos', data.mensaje || data.error);
      return;
    }

    state.usuario.nombre = data.user.nombre;
    state.usuario.username = data.user.username;

    const nombreDisp = document.getElementById('perfil-modal-nombre-disp');
    if (nombreDisp) nombreDisp.textContent = data.user.nombre;
    const topbarUser = document.getElementById('topbar-username');
    if (topbarUser) topbarUser.textContent = data.user.nombre;

    mostrarExito('Datos Actualizados', 'Sus datos personales se han modificado correctamente.');
  } catch (err) {
    mostrarError('Error', err.message);
  }
}

function abrirModalFotoPerfil(contexto = 'perfil') {
  contextoFotoActual = contexto;
  zoomFotoActual = 1.0;

  const slider = document.getElementById('input-zoom-foto');
  if (slider) slider.value = 1.0;
  const zoomLbl = document.getElementById('zoom-valor-lbl');
  if (zoomLbl) zoomLbl.textContent = '1.0x';

  const preview = document.getElementById('crop-preview-img');
  if (contexto === 'perfil' && state.usuario && state.usuario.foto_perfil) {
    preview.src = state.usuario.foto_perfil;
    fotoRecorteTemp = state.usuario.foto_perfil;
  } else {
    preview.src = '/img/default-avatar.svg';
    fotoRecorteTemp = null;
  }
  preview.style.transform = 'scale(1)';

  document.getElementById('modal-foto-perfil').classList.remove('hidden');
}

function cerrarModalFotoPerfil() {
  document.getElementById('modal-foto-perfil').classList.add('hidden');
}

function ajustarZoomFoto(val) {
  zoomFotoActual = parseFloat(val);
  const zoomLbl = document.getElementById('zoom-valor-lbl');
  if (zoomLbl) zoomLbl.textContent = `${zoomFotoActual.toFixed(1)}x`;
  const preview = document.getElementById('crop-preview-img');
  if (preview) {
    preview.style.transform = `scale(${zoomFotoActual})`;
  }
}

function cargarArchivoEnRecorte(e) {
  const file = e.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = () => {
    fotoRecorteTemp = reader.result;
    const preview = document.getElementById('crop-preview-img');
    preview.src = fotoRecorteTemp;
    zoomFotoActual = 1.0;
    const slider = document.getElementById('input-zoom-foto');
    if (slider) slider.value = 1.0;
    const zoomLbl = document.getElementById('zoom-valor-lbl');
    if (zoomLbl) zoomLbl.textContent = '1.0x';
    preview.style.transform = 'scale(1)';
  };
  reader.readAsDataURL(file);
}

function eliminarFotoPerfilModal() {
  fotoRecorteTemp = null;
  const preview = document.getElementById('crop-preview-img');
  preview.src = '/img/default-avatar.svg';
  preview.style.transform = 'scale(1)';
}

async function guardarFotoPerfilRecortada() {
  if (!fotoRecorteTemp || fotoRecorteTemp === '/img/default-avatar.svg') {
    // Si se eliminó la foto
    if (contextoFotoActual === 'perfil') {
      try {
        await apiFetch('/api/auth/perfil', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ foto_perfil: null })
        });
        state.usuario.foto_perfil = null;
        document.getElementById('perfil-modal-avatar').src = '/img/default-avatar.svg';
        document.getElementById('topbar-avatar').src = '/img/default-avatar.svg';
        mostrarExito('Foto Eliminada', 'Se ha restablecido el avatar institucional por defecto.');
        cerrarModalFotoPerfil();
      } catch (err) {
        mostrarError('Error', err.message);
      }
    }
    return;
  }

  // Renderizar imagen con encuadre y zoom en canvas
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  const img = new Image();
  img.onload = async () => {
    ctx.clearRect(0, 0, 256, 256);
    const sw = img.width / zoomFotoActual;
    const sh = img.height / zoomFotoActual;
    const sx = Math.max(0, (img.width - sw) / 2);
    const sy = Math.max(0, (img.height - sh) / 2);

    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, 256, 256);
    const dataUriFinal = canvas.toDataURL('image/jpeg', 0.85);

    if (contextoFotoActual === 'perfil') {
      try {
        await apiFetch('/api/auth/perfil', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ foto_perfil: dataUriFinal })
        });
        state.usuario.foto_perfil = dataUriFinal;
        document.getElementById('perfil-modal-avatar').src = dataUriFinal;
        document.getElementById('topbar-avatar').src = dataUriFinal;
        mostrarExito('Foto Actualizada', 'Foto de perfil recortada y guardada con éxito.');
        cerrarModalFotoPerfil();
      } catch (err) {
        mostrarError('Error al guardar foto', err.message);
      }
    }
  };
  img.src = fotoRecorteTemp;
}

async function guardarCambioPasswordPropia(e) {
  e.preventDefault();
  const password_actual = document.getElementById('perfil-pass-actual').value;
  const nueva_password = document.getElementById('perfil-pass-nueva').value;

  try {
    const res = await apiFetch('/api/auth/perfil', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password_actual, nueva_password })
    });

    const data = await res.json();
    if (!res.ok) {
      mostrarError('Error al cambiar contraseña', data.mensaje || data.error);
      return;
    }

    mostrarExito('Contraseña Actualizada', 'Su contraseña ha sido modificada con éxito.');
    cerrarModalPerfil();
  } catch (error) {
    mostrarError('Error', error.message);
  }
}

// ==============================================================================
// 18. TRASLADO POR LOTE (REUBICACIÓN MASIVA POR ÁREA Y ASIGNACIÓN DE CUSTODIO)
// ==============================================================================
function cargarAreasEnSelectorTraslado() {
  poblarSelectsAreas();
}

/**
 * Carga el datalist y dropdown de funcionarios responsables de uso en Traslado
 */
async function poblarResponsablesTraslado() {
  const datalist = document.getElementById('datalist-traslado-responsables');
  const select = document.getElementById('traslado-responsable-select');
  if (!datalist || !select) return;

  try {
    const res = await apiFetch('/api/bienes/responsables');
    if (!res.ok) return;
    const lista = await res.json();
    state.responsablesRegistrados = lista;

    datalist.innerHTML = '';
    select.innerHTML = `
      <option value="__CONSERVAR__">-- Conservar custodios actuales --</option>
      <option value="__SIN_RESPONSABLE__">-- Dejar sin custodio asignado --</option>
    `;

    lista.forEach(r => {
      if (r && r.trim()) {
        const nombreLimpio = r.trim();
        const optDl = document.createElement('option');
        optDl.value = nombreLimpio;
        datalist.appendChild(optDl);

        const optSel = document.createElement('option');
        optSel.value = nombreLimpio;
        optSel.textContent = nombreLimpio;
        select.appendChild(optSel);
      }
    });
  } catch (e) {
    console.error('Error al poblar responsables para traslado:', e);
  }
}

/**
 * Sincroniza la selección del dropdown con el input de texto de responsable
 */
function seleccionarResponsableDesdeDropdown(val) {
  const input = document.getElementById('traslado-responsable-input');
  if (!input) return;
  if (val === '__CONSERVAR__') {
    input.value = '';
  } else if (val === '__SIN_RESPONSABLE__') {
    input.value = 'SIN RESPONSABLE';
  } else {
    input.value = val;
  }
  actualizarTextoResumenResponsable();
}

/**
 * Fija rápidamente la opción de responsable (conservar actuales o dejar sin custodio)
 */
function fijarOpcionResponsableTraslado(modo) {
  const select = document.getElementById('traslado-responsable-select');
  const input = document.getElementById('traslado-responsable-input');
  if (!input) return;
  if (modo === 'CONSERVAR') {
    if (select) select.value = '__CONSERVAR__';
    input.value = '';
  } else if (modo === 'SIN_RESPONSABLE') {
    if (select) select.value = '__SIN_RESPONSABLE__';
    input.value = 'SIN RESPONSABLE';
  }
  actualizarTextoResumenResponsable();
}

/**
 * Actualiza el texto explicativo inferior sobre el responsable asignado al lote
 */
function actualizarTextoResumenResponsable() {
  const input = document.getElementById('traslado-responsable-input');
  const p = document.getElementById('traslado-responsable-resumen');
  if (!p) return;
  const val = input ? input.value.trim() : '';

  if (!val || val === '' || val.toUpperCase() === 'CONSERVAR' || val === '__CONSERVAR__') {
    p.innerHTML = '<i class="fa-solid fa-circle-info text-orange-500"></i> Por defecto se <strong>conservará el custodio actual</strong> que tiene cada bien.';
  } else if (val === 'SIN RESPONSABLE' || val === '__SIN_RESPONSABLE__') {
    p.innerHTML = '<i class="fa-solid fa-triangle-exclamation text-amber-500"></i> Todos los bienes del lote quedarán <strong>sin custodio asignado</strong>.';
  } else {
    p.innerHTML = `<i class="fa-solid fa-user-check text-emerald-600"></i> Todos los bienes del lote serán asignados al custodio: <strong>${val}</strong>.`;
  }
}

async function agregarBienALote(codigoDirecto) {
  const input = document.getElementById('traslado-input-bien');
  const codigo = (codigoDirecto || (input ? input.value : '')).trim();

  if (!codigo) {
    mostrarError('Campo Requerido', 'Por favor ingrese el Número de Bien Público o código de barras a trasladar.');
    return;
  }

  try {
    const res = await apiFetch(`/api/bienes/buscar?codigo=${encodeURIComponent(codigo)}`);
    const data = await res.json();

    if (!res.ok || !data.encontrado || !data.bien) {
      if (data && data.es_qr_disponible) {
        abrirModalAsignarQrEscaneado(data.codigo_qr || codigo, 'traslado');
        return;
      }
      mostrarError('Bien No Encontrado', `No se encontró ningún bien mueble activo asociado al código '${codigo}'. Verifique e intente nuevamente.`);
      return;
    }

    const bien = data.bien;

    if (!state.loteTraslado) state.loteTraslado = [];
    const yaExiste = state.loteTraslado.some(b => b.id === bien.id);
    if (yaExiste) {
      mostrarError('Bien Duplicado', `El bien público '${bien.bien_publico}' ya fue agregado a este lote.`);
      return;
    }

    // Regla de conservación: guarda su estado original
    bien.estadoOriginal = bien.estado || 'OPERATIVO';

    // Determinar si hay un check global activo
    const checkOp = document.getElementById('check-traslado-todos-operativos');
    const checkInop = document.getElementById('check-traslado-todos-inoperativos');
    if (checkOp && checkOp.checked) {
      bien.estadoAsignado = 'OPERATIVO';
    } else if (checkInop && checkInop.checked) {
      bien.estadoAsignado = 'INOPERATIVO';
    } else {
      bien.estadoAsignado = 'CONSERVAR';
    }

    state.loteTraslado.push(bien);
    if (input) input.value = '';
    renderizarLoteTraslado();
  } catch (err) {
    mostrarError('Error al Consultar Bien', err.message);
  }
}

function eliminarBienDeLote(bienId) {
  if (!state.loteTraslado) return;
  state.loteTraslado = state.loteTraslado.filter(b => b.id !== bienId);
  renderizarLoteTraslado();
}

function limpiarLoteTraslado() {
  state.loteTraslado = [];
  const checkOp = document.getElementById('check-traslado-todos-operativos');
  const checkInop = document.getElementById('check-traslado-todos-inoperativos');
  if (checkOp) checkOp.checked = false;
  if (checkInop) checkInop.checked = false;

  const inputResp = document.getElementById('traslado-responsable-input');
  const selectResp = document.getElementById('traslado-responsable-select');
  if (inputResp) inputResp.value = '';
  if (selectResp) selectResp.value = '__CONSERVAR__';
  actualizarTextoResumenResponsable();

  renderizarLoteTraslado();
}

/**
 * Control masivo rápido de estado para todos los bienes del lote
 */
function toggleEstadoMasivoTraslado(estadoObjetivo) {
  const checkOp = document.getElementById('check-traslado-todos-operativos');
  const checkInop = document.getElementById('check-traslado-todos-inoperativos');
  if (!state.loteTraslado) state.loteTraslado = [];

  if (estadoObjetivo === 'OPERATIVO') {
    if (checkOp && checkOp.checked) {
      if (checkInop) checkInop.checked = false;
      state.loteTraslado.forEach(b => { b.estadoAsignado = 'OPERATIVO'; });
    } else {
      state.loteTraslado.forEach(b => { b.estadoAsignado = 'CONSERVAR'; });
    }
  } else if (estadoObjetivo === 'INOPERATIVO') {
    if (checkInop && checkInop.checked) {
      if (checkOp) checkOp.checked = false;
      state.loteTraslado.forEach(b => { b.estadoAsignado = 'INOPERATIVO'; });
    } else {
      state.loteTraslado.forEach(b => { b.estadoAsignado = 'CONSERVAR'; });
    }
  }
  renderizarLoteTraslado();
}

/**
 * Control individual de estado para un bien específico en el lote
 */
function cambiarEstadoIndividualLote(bienId, nuevoEstado) {
  if (!state.loteTraslado) return;
  const item = state.loteTraslado.find(b => b.id === bienId);
  if (item) {
    item.estadoAsignado = nuevoEstado;
    // Si se modifica manualmente y rompe la selección global, desmarcar checks masivos
    const checkOp = document.getElementById('check-traslado-todos-operativos');
    const checkInop = document.getElementById('check-traslado-todos-inoperativos');
    if (checkOp && nuevoEstado !== 'OPERATIVO') checkOp.checked = false;
    if (checkInop && nuevoEstado !== 'INOPERATIVO') checkInop.checked = false;
    renderizarLoteTraslado();
  }
}

function renderizarLoteTraslado() {
  const contenedor = document.getElementById('traslado-lista-bienes');
  const contador = document.getElementById('traslado-contador');
  if (!contenedor) return;

  const lote = state.loteTraslado || [];
  if (contador) contador.textContent = lote.length;

  if (lote.length === 0) {
    contenedor.innerHTML = '<p class="text-xs text-slate-400 text-center py-6">Aún no hay bienes en el lote. Agréguelos arriba.</p>';
    return;
  }

  contenedor.innerHTML = '';
  lote.forEach((b, idx) => {
    const div = document.createElement('div');
    div.className = 'p-3 hover:bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition text-xs border-b border-slate-100 last:border-b-0';

    // Determinar estado a reflejar visualmente en el badge
    const estadoEfectivo = b.estadoAsignado === 'CONSERVAR' ? (b.estadoOriginal || b.estado) : b.estadoAsignado;
    const badgeEstado = estadoEfectivo === 'OPERATIVO'
      ? '<span class="px-2 py-0.5 rounded font-bold text-[10px] bg-emerald-100 text-emerald-800">OPERATIVO</span>'
      : '<span class="px-2 py-0.5 rounded font-bold text-[10px] bg-amber-100 text-amber-800">INOPERATIVO</span>';

    div.innerHTML = `
      <div class="flex items-center gap-3 flex-1 min-w-0">
        <span class="w-6 h-6 rounded-lg bg-orange-100 text-orange-700 font-bold text-[11px] flex items-center justify-center shrink-0">
          ${idx + 1}
        </span>
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="font-bold font-mono text-slate-900">${b.bien_publico}</span>
            ${badgeEstado}
            <span class="text-[11px] text-slate-500 font-medium">| Ubicación Actual: <strong class="text-slate-800">${b.unidad_trabajo || 'SIN ASIGNAR'}</strong></span>
          </div>
          <p class="text-slate-600 truncate mt-0.5">${b.descripcion}</p>
          <p class="text-[10px] text-slate-400 mt-0.5">Custodio: <span class="font-medium text-slate-600">${b.responsable_uso || 'Sin custodio asignado'}</span> | Marca/Mod: ${b.marca} ${b.modelo}</p>
        </div>
      </div>

      <!-- Selector Individual de Estado y Botón de Quitar -->
      <div class="flex items-center gap-2 self-end sm:self-center shrink-0">
        <div class="flex items-center gap-1.5 bg-white border border-slate-200 px-2.5 py-1 rounded-xl shadow-2xs">
          <label class="text-[10px] font-bold text-slate-500 uppercase hidden md:inline">Estado:</label>
          <select onchange="cambiarEstadoIndividualLote(${b.id}, this.value)" class="text-xs font-bold text-slate-800 bg-transparent focus:outline-none cursor-pointer">
            <option value="CONSERVAR" ${b.estadoAsignado === 'CONSERVAR' ? 'selected' : ''}>Conservar actual (${b.estadoOriginal || b.estado})</option>
            <option value="OPERATIVO" ${b.estadoAsignado === 'OPERATIVO' ? 'selected' : ''}>Quedará OPERATIVO</option>
            <option value="INOPERATIVO" ${b.estadoAsignado === 'INOPERATIVO' ? 'selected' : ''}>Quedará INOPERATIVO</option>
          </select>
        </div>

        <button onclick="eliminarBienDeLote(${b.id})" class="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition shrink-0" title="Quitar del lote">
          <i class="fa-solid fa-trash-can"></i>
        </button>
      </div>
    `;
    contenedor.appendChild(div);
  });
}

async function confirmarTrasladoLote() {
  const lote = state.loteTraslado || [];
  if (lote.length === 0) {
    mostrarError('Lote Vacío', 'Debe agregar al menos un bien al lote antes de continuar.');
    return;
  }

  const selectDestino = document.getElementById('traslado-area-destino');
  const areaDestino = selectDestino ? selectDestino.value.trim() : '';

  if (!areaDestino || areaDestino === '__ADD_NEW__') {
    mostrarError('Destino Requerido', 'Seleccione la Unidad de Trabajo / Área de destino a la que pasarán los bienes.');
    return;
  }

  // Leer asignación de custodio / responsable de uso
  const inputResp = document.getElementById('traslado-responsable-input');
  const rawResp = inputResp ? inputResp.value.trim() : '';
  let responsablePayload = '__CONSERVAR__';
  let notaResponsable = '\n• Responsable de uso: Se conservará el custodio actual de cada bien.';

  if (rawResp === '__SIN_RESPONSABLE__') {
    responsablePayload = '__SIN_RESPONSABLE__';
    notaResponsable = '\n• Responsable de uso: Los bienes quedarán SIN CUSTODIO asignado (vacante).';
  } else if (rawResp && rawResp !== '__CONSERVAR__') {
    responsablePayload = rawResp;
    notaResponsable = `\n• Responsable de uso: Se asignará a '${rawResp}'.`;
  }

  // Desglose de orígenes y estados
  const origenes = {};
  let cambiosEstado = 0;
  lote.forEach(b => {
    const orig = b.unidad_trabajo || 'SIN ASIGNAR';
    origenes[orig] = (origenes[orig] || 0) + 1;
    const estFinal = b.estadoAsignado === 'CONSERVAR' ? (b.estadoOriginal || b.estado) : b.estadoAsignado;
    if (estFinal !== (b.estadoOriginal || b.estado)) cambiosEstado++;
  });

  const desgloseTexto = Object.entries(origenes)
    .map(([area, count]) => `${count} de '${area}'`)
    .join(', ');

  let notaEstado = cambiosEstado > 0
    ? `\n• Cambios de condición: ${cambiosEstado} bien(es) cambiarán su estado (operativo/inoperativo).`
    : `\n• Condición: Todos los bienes conservarán su estado actual.`;

  const mensaje = `¿Confirma la reubicación de ${lote.length} bien(es) mueble(s) hacia '${areaDestino}'?\n\n• Desglose de origen: ${desgloseTexto}\n• Destino final: ${areaDestino}${notaEstado}${notaResponsable}\n\nEsta acción actualizará la ubicación y custodio de los bienes en la base de datos y registrará el movimiento en el historial.`;

  mostrarConfirmacion(
    'Confirmar Reubicación Masiva',
    mensaje,
    async () => {
      try {
        const itemsPayload = lote.map(b => ({
          id: b.id,
          estado: b.estadoAsignado === 'CONSERVAR' ? (b.estadoOriginal || b.estado) : b.estadoAsignado
        }));

        const res = await apiFetch('/api/bienes/traslado-lote', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            items: itemsPayload,
            unidad_trabajo_destino: areaDestino,
            responsable_destino: responsablePayload
          })
        });

        const data = await res.json();
        if (!res.ok) {
          mostrarError('Error en Traslado', data.error || data.mensaje);
          return;
        }

        mostrarExito(
          'Traslado Exitoso',
          `Se han reubicado correctamente ${data.trasladados || lote.length} bienes muebles hacia '${areaDestino}'. El historial ha sido actualizado.`
        );

        // Limpiar lote y recargar listas y responsables
        limpiarLoteTraslado();
        cargarDashboard();
        await cargarListaAreas();
        await poblarResponsablesTraslado();
        if (typeof cargarResponsablesEnFiltro === 'function') {
          await cargarResponsablesEnFiltro();
        }
      } catch (err) {
        mostrarError('Error de Conexión', err.message);
      }
    },
    'Confirmar Traslado'
  );
}

// ==============================================================================
// 19. INICIALIZACIÓN DE LA APLICACIÓN Y OCULTAMIENTO SEGURO DEL SPLASH SCREEN
// ==============================================================================

/**
 * Oculta y desmonta la pantalla de carga (splash screen) con transición suave.
 */
function ocultarSplashScreen() {
  const splash = document.getElementById('splash-screen');
  if (!splash) return;
  splash.classList.add('fade-out');
  setTimeout(() => {
    if (splash) splash.style.display = 'none';
  }, 450);
}

window.addEventListener('DOMContentLoaded', async () => {
  // Garantizar que la pantalla de carga se oculte incluso si hay demoras de red
  const temporizadorSeguridadSplash = setTimeout(ocultarSplashScreen, 600);

  try {
    // 1. Inicializar componentes visuales independientes (con try/catch aislado)
    try {
      inicializarCarruselInicio();
    } catch (errCarrusel) {
      console.warn('[INIT] Advertencia en carrusel inicio:', errCarrusel.message);
    }

    // 2. Registrar Service Worker para PWA (sin bloquear si no está soportado)
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/service-worker.js')
        .then(() => console.log('[PWA] Service Worker activo'))
        .catch(err => console.warn('[PWA] Service Worker:', err.message));
    }

    // 3. Verificar si existe una sesión previa guardada
    const tokenGuardado = localStorage.getItem('sigr_token');
    if (tokenGuardado) {
      state.token = tokenGuardado;
      try {
        const res = await apiFetch('/api/auth/perfil');
        if (res.ok) {
          state.usuario = await res.json();
          const inicioPrevio = localStorage.getItem('sigr_jornada_inicio');
          iniciarControlJornada(inicioPrevio ? parseInt(inicioPrevio) : Date.now());
          aplicarPermisosRol();
          mostrarAppShell();
          navegarA('dashboard');
          return;
        } else {
          // Token expirado o revocado
          localStorage.removeItem('sigr_token');
        }
      } catch (errPerfil) {
        console.warn('[INIT] Error validando perfil:', errPerfil.message);
        localStorage.removeItem('sigr_token');
      }
    }

    // Si no hay sesión válida activa, presentar la vista limpia de acceso institucional
    cerrarSesionLocal();
  } catch (errInit) {
    console.error('[INIT] Error durante arranque de aplicación:', errInit);
    cerrarSesionLocal();
  } finally {
    clearTimeout(temporizadorSeguridadSplash);
    ocultarSplashScreen();
  }
});

// ==============================================================================
// 20. CARRUSEL DE DOS PANTALLAS EN INICIO / DASHBOARD (SWIPE MÓVIL)
// ==============================================================================
let touchStartX = 0;
let touchEndX = 0;
let carruselSlideActual = 0;

/**
 * Inicializa los listeners táctiles de deslizamiento (swipe) para el carrusel de Inicio
 */
function inicializarCarruselInicio() {
  const carrusel = document.getElementById('carrusel-dashboard');
  if (!carrusel) return;

  carrusel.addEventListener('touchstart', (e) => {
    touchStartX = e.changedTouches[0].screenX;
  }, { passive: true });

  carrusel.addEventListener('touchend', (e) => {
    touchEndX = e.changedTouches[0].screenX;
    manejarGestoSwipe();
  }, { passive: true });

  // Sincronizar puntos e indicadores al hacer scroll manual
  carrusel.addEventListener('scroll', () => {
    const anchoSlide = carrusel.offsetWidth;
    if (anchoSlide > 0) {
      const nuevoIndex = Math.round(carrusel.scrollLeft / anchoSlide);
      if (nuevoIndex !== carruselSlideActual && (nuevoIndex === 0 || nuevoIndex === 1)) {
        carruselSlideActual = nuevoIndex;
        actualizarIndicadoresCarrusel(nuevoIndex);
      }
    }
  }, { passive: true });
}

/**
 * Detecta gestos de swipe horizontal y cambia la pantalla del carrusel
 */
function manejarGestoSwipe() {
  const umbral = 45; // Mínimo desplazamiento horizontal en px
  if (touchStartX - touchEndX > umbral) {
    // Swipe left -> Pantalla 2 (Acciones Rápidas)
    irACarruselSlide(1);
  } else if (touchEndX - touchStartX > umbral) {
    // Swipe right -> Pantalla 1 (Resumen)
    irACarruselSlide(0);
  }
}

/**
 * Desplaza suavemente el carrusel a la pantalla indicada (0 = Resumen, 1 = Acciones)
 */
function irACarruselSlide(index) {
  const carrusel = document.getElementById('carrusel-dashboard');
  const slide = document.getElementById(`carrusel-slide-${index}`);
  if (!carrusel || !slide) return;

  carruselSlideActual = index;
  carrusel.scrollTo({
    left: slide.offsetLeft,
    behavior: 'smooth'
  });
  actualizarIndicadoresCarrusel(index);
}

/**
 * Actualiza los estilos activos de las pestañas superiores y los puntos indicadores
 */
function actualizarIndicadoresCarrusel(index) {
  const tabResumen = document.getElementById('carrusel-tab-resumen');
  const tabAcciones = document.getElementById('carrusel-tab-acciones');
  const dot0 = document.getElementById('carrusel-dot-0');
  const dot1 = document.getElementById('carrusel-dot-1');

  if (index === 0) {
    if (tabResumen) {
      tabResumen.className = 'flex-1 py-2 px-3 text-xs font-bold rounded-xl transition flex items-center justify-center gap-1.5 bg-orange-600 text-white shadow-xs';
    }
    if (tabAcciones) {
      tabAcciones.className = 'flex-1 py-2 px-3 text-xs font-bold rounded-xl transition flex items-center justify-center gap-1.5 text-slate-500 hover:text-slate-800';
    }
    if (dot0) {
      dot0.className = 'w-6 h-2 rounded-full bg-orange-600 transition-all duration-300';
    }
    if (dot1) {
      dot1.className = 'w-2 h-2 rounded-full bg-slate-300 hover:bg-slate-400 transition-all duration-300';
    }
  } else {
    if (tabResumen) {
      tabResumen.className = 'flex-1 py-2 px-3 text-xs font-bold rounded-xl transition flex items-center justify-center gap-1.5 text-slate-500 hover:text-slate-800';
    }
    if (tabAcciones) {
      tabAcciones.className = 'flex-1 py-2 px-3 text-xs font-bold rounded-xl transition flex items-center justify-center gap-1.5 bg-orange-600 text-white shadow-xs';
    }
    if (dot0) {
      dot0.className = 'w-2 h-2 rounded-full bg-slate-300 hover:bg-slate-400 transition-all duration-300';
    }
    if (dot1) {
      dot1.className = 'w-6 h-2 rounded-full bg-orange-600 transition-all duration-300';
    }
  }
}

// ==============================================================================
// 21. EXPORTACIÓN INSTITUCIONAL CON NOMBRE PERSONALIZADO (FORMATO CARACAS)
// ==============================================================================

/**
 * Actualiza el tipo de exportación seleccionado dentro del modal
 */
function actualizarTipoExportacionModal(tipo) {
  const inputNombre = document.getElementById('input-nombre-archivo-exportar');
  const inputTipo = document.getElementById('input-tipo-exportar');
  const subtitulo = document.getElementById('modal-exportar-subtitulo');
  const tipoNorm = (tipo === 'operativos' || tipo === 'inoperativos') ? tipo : 'todos';

  if (inputTipo) inputTipo.value = tipoNorm;

  const fechaIso = new Date().toISOString().slice(0, 10);
  if (tipoNorm === 'operativos') {
    if (inputNombre) inputNombre.value = `Bienes_Operativos_${fechaIso}.xlsx`;
    if (subtitulo) subtitulo.textContent = 'Relación de Bienes Operativos formato Caracas con subtotales VAN';
  } else if (tipoNorm === 'inoperativos') {
    if (inputNombre) inputNombre.value = `Bienes_Inoperativos_${fechaIso}.xlsx`;
    if (subtitulo) subtitulo.textContent = 'Relación de Bienes Inoperativos formato Caracas con subtotales VAN';
  } else {
    if (inputNombre) inputNombre.value = `Bienes_Inventario_${fechaIso}.xlsx`;
    if (subtitulo) subtitulo.textContent = 'Inventario completo (Operativos e Inoperativos) en un solo Excel formato Caracas';
  }
}

/**
 * Abre el modal para discriminar qué bienes exportar (por defecto Todos) y definir el nombre del archivo
 */
function solicitarExportacionConNombre(tipo = 'todos') {
  const modal = document.getElementById('modal-exportar-archivo');
  const inputNombre = document.getElementById('input-nombre-archivo-exportar');
  const inputTipo = document.getElementById('input-tipo-exportar');

  if (!modal || !inputNombre || !inputTipo) return;

  const tipoNorm = (tipo === 'operativos' || tipo === 'inoperativos') ? tipo : 'todos';
  const radios = document.querySelectorAll('input[name="filtro-estado-exportar"]');
  radios.forEach((r) => {
    r.checked = (r.value === tipoNorm);
  });

  actualizarTipoExportacionModal(tipoNorm);
  modal.classList.remove('hidden');
}

/**
 * Cierra el modal de exportación
 */
function cerrarModalExportarArchivo() {
  const modal = document.getElementById('modal-exportar-archivo');
  if (modal) modal.classList.add('hidden');
}

/**
 * Descarga el archivo Excel con la discriminación y el nombre definidos por el usuario
 */
function ejecutarDescargaReportePersonalizado() {
  const inputNombre = document.getElementById('input-nombre-archivo-exportar');
  const inputTipo = document.getElementById('input-tipo-exportar');
  const tipo = inputTipo ? inputTipo.value : 'todos';
  let nombre = inputNombre ? inputNombre.value.trim() : '';

  let estado = 'TODOS';
  let nombreDefecto = 'Bienes_Inventario.xlsx';
  if (tipo === 'operativos') {
    estado = 'OPERATIVO';
    nombreDefecto = 'Bienes_Operativos.xlsx';
  } else if (tipo === 'inoperativos') {
    estado = 'INOPERATIVO';
    nombreDefecto = 'Bienes_Inoperativos.xlsx';
  }

  if (!nombre) {
    nombre = nombreDefecto;
  }
  if (!nombre.toLowerCase().endsWith('.xlsx')) {
    nombre += '.xlsx';
  }

  cerrarModalExportarArchivo();
  window.location.href = `/api/excel/exportar/todos?estado=${encodeURIComponent(estado)}&nombre=${encodeURIComponent(nombre)}`;
}

// ==============================================================================
// 20. CARRUSEL DESLIZABLE (SWIPE HORIZONTAL) EN VISTAS CON PESTAÑAS EN MÓVIL
// ==============================================================================
function habilitarCarruselSwipeEnVista(viewId, getTabsFn, getCurrentTabFn, switchFn) {
  const el = document.getElementById(viewId);
  if (!el) return;

  let startX = 0;
  let startY = 0;
  let ignorarSwipe = false;

  el.addEventListener('touchstart', (e) => {
    if (!e.touches || e.touches.length !== 1) return;
    // No interferir si el usuario desliza dentro de una tabla con scroll horizontal o un input
    if (e.target.closest('.overflow-x-auto, input, textarea, select')) {
      ignorarSwipe = true;
      return;
    }
    ignorarSwipe = false;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
  }, { passive: true });

  el.addEventListener('touchend', (e) => {
    if (ignorarSwipe || !e.changedTouches || e.changedTouches.length !== 1) return;
    if (window.innerWidth > 768) return;

    const dx = e.changedTouches[0].clientX - startX;
    const dy = e.changedTouches[0].clientY - startY;

    if (Math.abs(dx) < 55 || Math.abs(dx) < Math.abs(dy) * 1.3) return;

    const tabs = getTabsFn();
    const actual = getCurrentTabFn();
    const idx = tabs.indexOf(actual);
    if (idx === -1) return;

    if (dx < 0 && idx < tabs.length - 1) {
      switchFn(tabs[idx + 1]);
    } else if (dx > 0 && idx > 0) {
      switchFn(tabs[idx - 1]);
    }
  }, { passive: true });
}

document.addEventListener('DOMContentLoaded', () => {
  // Vista Usuarios y Administradores / Historial / Auditoría Root
  habilitarCarruselSwipeEnVista(
    'view-usuarios',
    () => {
      const esRoot = state.usuario && state.usuario.rol === 'root';
      return esRoot ? ['trabajadores', 'historial', 'auditoria-root', 'sesiones-root'] : ['trabajadores', 'historial'];
    },
    () => state.subtabAdminActual || 'trabajadores',
    (tab) => seleccionarSubtabAdmin(tab)
  );

  // Vista Base de Datos (Bienes, Responsables, Áreas)
  habilitarCarruselSwipeEnVista(
    'view-inventario',
    () => ['bienes', 'responsables', 'areas'],
    () => state.subtabBaseDatos || 'bienes',
    (tab) => cambiarSubtabBaseDatos(tab)
  );

  // Vista Escáner y Generador QR
  habilitarCarruselSwipeEnVista(
    'view-qr',
    () => ['camara', 'generador'],
    () => state.subvistaEscaner || 'camara',
    (tab) => cambiarSubvistaEscaner(tab)
  );
});
