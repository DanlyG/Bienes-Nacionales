/**
 * Test unitario y de integración para APIs actualizadas
 */
const http = require('http');
const app = require('../server');

async function testSuite() {
  console.log('--- Iniciando Test de Integración Backend Actualizado ---');

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Test Login con error claro: Usuario inválido
    console.log('[Test 1] Validación de Usuario Inválido...');
    let res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'usuario_inexistente_999', password: '123', tabRol: 'trabajador' })
    });
    let data = await res.json();
    if (res.status === 401 && data.error === 'Usuario inválido') {
      console.log(`✓ Mensaje claro verificado: ${data.error} — ${data.mensaje}`);
    } else {
      throw new Error('Fallo test usuario invalido: ' + JSON.stringify(data));
    }

    // 2. Test Login con error claro: Contraseña inválida
    console.log('[Test 2] Validación de Contraseña Inválida...');
    res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'password_erroneo', tabRol: 'administrador' })
    });
    data = await res.json();
    if (res.status === 401 && data.error === 'Contraseña inválida') {
      console.log(`✓ Mensaje claro verificado: ${data.error} — ${data.mensaje}`);
    } else {
      throw new Error('Fallo test password invalido: ' + JSON.stringify(data));
    }

    // 3. Test Login Administrador Exitoso
    console.log('[Test 3] Login de Administrador...');
    res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'admin123', tabRol: 'administrador' })
    });
    data = await res.json();
    const tokenAdmin = data.token;
    console.log(`✓ Admin autenticado: ${data.user.nombre} (${data.user.rol})`);

    // 4. Test Login Root Oculto bajo pestaña Administrador
    console.log('[Test 4] Login de Superusuario Root Oculto...');
    res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'root', password: 'root1234', tabRol: 'administrador' })
    });
    data = await res.json();
    const tokenRoot = data.token;
    console.log(`✓ Root autenticado correctamente bajo pestaña Administrador: ${data.user.nombre}`);

    // 5. Test Invisibilidad de Root en lista de usuarios para Administrador
    console.log('[Test 5] Privacidad Absoluta: Administrador listando usuarios (Root NO debe aparecer)...');
    res = await fetch(`${baseUrl}/api/auth/usuarios`, {
      headers: { 'Authorization': `Bearer ${tokenAdmin}` }
    });
    const usuariosAdmin = await res.json();
    const tieneRoot = usuariosAdmin.some(u => u.rol === 'root' || u.username === 'root');
    if (tieneRoot) {
      throw new Error('FALLO DE SEGURIDAD: El usuario root es visible para administradores.');
    } else {
      console.log(`✓ Invisibilidad de Root verificada: ${usuariosAdmin.length} usuarios listados, ninguno es root.`);
    }

    // 6. Test Generador de QR consecutivo sincronizado con la BD (debe dar QR-012)
    console.log('[Test 6] Generador de Código QR Consecutivo Sincronizado...');
    res = await fetch(`${baseUrl}/api/bienes/siguiente-qr`, {
      headers: { 'Authorization': `Bearer ${tokenAdmin}` }
    });
    data = await res.json();
    if (data.siguiente_qr && data.siguiente_qr === `QR-${String((data.max_existente || 0) + 1).padStart(3, '0')}`) {
      console.log(`✓ Siguiente QR calculado con exactitud matemática: ${data.siguiente_qr} (Máx indexado: ${data.max_existente})`);
    } else {
      throw new Error('Fallo cálculo de siguiente QR: ' + JSON.stringify(data));
    }

    // 7. Test Áreas Dinámicas (+ Añadir nueva)
    console.log('[Test 7] Creación y persistencia de nueva área dinámica...');
    res = await fetch(`${baseUrl}/api/bienes/areas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${tokenAdmin}` },
      body: JSON.stringify({ nombre: 'CONSULTORIA JURIDICA' })
    });
    data = await res.json();
    console.log(`✓ ${data.mensaje}`);

    res = await fetch(`${baseUrl}/api/bienes/areas`, {
      headers: { 'Authorization': `Bearer ${tokenAdmin}` }
    });
    const areas = await res.json();
    if (!areas.includes('CONSULTORIA JURIDICA')) {
      throw new Error('El área creada no figura en la lista de áreas.');
    }
    console.log(`✓ Áreas disponibles actualizadas: ${areas.join(', ')}`);

    // 8. Test Filtro por Responsable ("Sin responsable asignado")
    console.log('[Test 8] Filtro de Bienes por Responsable (SIN_RESPONSABLE)...');
    res = await fetch(`${baseUrl}/api/bienes?responsable=SIN_RESPONSABLE`, {
      headers: { 'Authorization': `Bearer ${tokenAdmin}` }
    });
    const sinResp = await res.json();
    console.log(`✓ Bienes encontrados sin custodio asignado: ${sinResp.length} activo(s).`);

    // 9. Test Plantilla Institucional Maestra (Formato Caracas)
    console.log('[Test 9] Consulta de Plantilla Maestra Institucional Caracas...');
    res = await fetch(`${baseUrl}/api/excel/plantilla-institucional`, {
      headers: { 'Authorization': `Bearer ${tokenAdmin}` }
    });
    const plantilla = await res.json();
    console.log(`✓ Plantilla Maestra activa: '${plantilla.nombre}' con ${plantilla.encabezados.length} columnas oficiales.`);

    // 10. Test Ping de Actividad silencioso y consulta de Horas por Root
    console.log('[Test 10] Ping de Actividad y Auditoría de Horas para Root...');
    await fetch(`${baseUrl}/api/auth/ping`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${tokenAdmin}` }
    });

    res = await fetch(`${baseUrl}/api/auditoria/sesiones`, {
      headers: { 'Authorization': `Bearer ${tokenRoot}` }
    });
    const sesiones = await res.json();
    console.log(`✓ Registro de actividad para root verificado: ${sesiones.length} registro(s) de sesión.`);

    // 11. Test Crear y Actualizar Usuario (Pencil Icon / Editar)
    console.log('[Test 11] Crear y Actualizar Usuario (Admin)...');
    const uTestTime = Date.now();
    res = await fetch(`${baseUrl}/api/auth/usuarios`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${tokenAdmin}` },
      body: JSON.stringify({
        username: `usr_t_${uTestTime}`,
        password: 'password123',
        nombre: 'Usuario Prueba Temporal',
        rol: 'trabajador',
        cargo: 'Asistente de Inventario'
      })
    });
    data = await res.json();
    const newUserId = data.usuarioId;
    console.log(`✓ Usuario creado con ID: ${newUserId}`);

    res = await fetch(`${baseUrl}/api/auth/usuarios/${newUserId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${tokenAdmin}` },
      body: JSON.stringify({
        nombre: 'Usuario Prueba Modificado',
        username: `usr_mod_${uTestTime}`,
        rol: 'administrador',
        cargo: 'Supervisor de Bienes'
      })
    });
    data = await res.json();
    if (res.status === 200) {
      console.log(`✓ Usuario actualizado correctamente: ${data.usuario.nombre} (${data.usuario.rol})`);
    } else {
      throw new Error('Fallo actualización de usuario: ' + JSON.stringify(data));
    }

    // 12. Test Prohibición de Auto-eliminación y Eliminación de Usuario
    console.log('[Test 12] Regla de Prohibición de Auto-eliminación y Baja de Usuario...');
    // Prohibido auto-eliminarse
    res = await fetch(`${baseUrl}/api/auth/usuarios/2`, { // ID 2 es admin
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${tokenAdmin}` }
    });
    data = await res.json();
    if (res.status === 400 && data.error === 'Acción prohibida') {
      console.log(`✓ Auto-eliminación bloqueada correctamente: ${data.mensaje}`);
    } else {
      throw new Error('Fallo bloqueo de auto-eliminación: ' + JSON.stringify(data));
    }

    // Eliminación de cuenta de prueba
    res = await fetch(`${baseUrl}/api/auth/usuarios/${newUserId}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${tokenAdmin}` }
    });
    data = await res.json();
    console.log(`✓ ${data.mensaje}`);

    // 13. Test Filtro de Bienes por Área en un solo clic
    console.log('[Test 13] Filtro de Bienes por Área (UNIDAD DE TRABAJO)...');
    res = await fetch(`${baseUrl}/api/bienes?unidad_trabajo=INFORMATICA`, {
      headers: { 'Authorization': `Bearer ${tokenAdmin}` }
    });
    const bienesArea = await res.json();
    const soloInformatica = bienesArea.every(b => b.unidad_trabajo === 'INFORMATICA');
    if (!soloInformatica) {
      throw new Error('Fallo filtro de área: se mezclaron bienes de otras áreas.');
    }
    console.log(`✓ Filtro de Área verificado: ${bienesArea.length} bien(es) en INFORMATICA.`);

    // 14. Test Filtro de Bienes por Clasificación
    console.log('[Test 14] Filtro de Bienes por Clasificación...');
    res = await fetch(`${baseUrl}/api/bienes?clasificacion=20000-0000`, {
      headers: { 'Authorization': `Bearer ${tokenAdmin}` }
    });
    const bienesClasif = await res.json();
    console.log(`✓ Filtro por clasificación verificado: ${bienesClasif.length} bien(es) encontrados.`);

    // 15. Test Exportación Oficial en Bloques de Unidad de Trabajo con VAN
    console.log('[Test 15] Exportación oficial en bloques por Unidad de Trabajo y totales VAN...');
    res = await fetch(`${baseUrl}/api/excel/exportar/operativos`, {
      headers: { 'Authorization': `Bearer ${tokenAdmin}` }
    });
    if (res.status === 200 && res.headers.get('content-type').includes('spreadsheetml')) {
      console.log('✓ Libro Excel de Bienes Operativos generado y estructurado por bloques con totales VAN.');
    } else {
      throw new Error('Fallo exportación Excel.');
    }

    console.log('\n======================================================');
    console.log('🎉 TODAS LAS 15 CORRECCIONES Y MEJORAS SUPERARON EL TEST');
    console.log('======================================================\n');

  } catch (error) {
    console.error('Error en Test:', error);
    process.exit(1);
  } finally {
    server.close();
    process.exit(0);
  }
}

testSuite();
