-- ==============================================================================
-- ESQUEMA SQL: SISTEMA DE GESTIÓN DE BIENES NACIONALES (PWA)
-- Compatible con PostgreSQL (Neon, Supabase, Railway, Local, etc.)
-- ==============================================================================

-- 1. TABLA: usuarios
-- Almacena las cuentas de acceso con contraseñas SIEMPRE hasheadas con bcrypt.
-- Roles permitidos:
--   - 'trabajador': Operaciones de inventario, escaneo, edición consciente y perfil propio.
--   - 'administrador': Todas las de trabajador + creación de trabajadores y administradores,
--                      historial, import/export Excel, plantilla Caracas y desincorporación.
--   - 'root': Superusuario oculto; gestiona auditoría de seguridad y reseteo de claves.
CREATE TABLE IF NOT EXISTS usuarios (
  id SERIAL PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,                     -- Hash de bcrypt (NUNCA en texto plano)
  nombre TEXT NOT NULL,
  rol TEXT NOT NULL CHECK(rol IN ('trabajador', 'administrador', 'root')),
  cargo TEXT NOT NULL,
  foto_perfil TEXT,                           -- Ruta o Data URI de la foto de perfil (opcional)
  creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  actualizado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. TABLA: catalogo_sudebip
-- Catálogo oficial de clasificación de bienes muebles (categorías generales y subcategorías).
CREATE TABLE IF NOT EXISTS catalogo_sudebip (
  id SERIAL PRIMARY KEY,
  codigo TEXT UNIQUE NOT NULL,                -- Código oficial ej: 20000-0000
  descripcion TEXT NOT NULL,                  -- Denominación oficial
  nivel TEXT NOT NULL CHECK(nivel IN ('general', 'subcategoria')),
  codigo_padre TEXT                           -- Relación jerárquica con categoría padre
);

-- 2.1 TABLA: catalogo_metadata
-- Registra la última carga del catálogo desde PDF (nombre, modo y fecha)
CREATE TABLE IF NOT EXISTS catalogo_metadata (
  id SERIAL PRIMARY KEY,
  nombre_archivo TEXT,
  modo_importacion TEXT,
  total_registros INTEGER DEFAULT 0,
  actualizado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 3. TABLA: areas (Unidades de Trabajo dinámicas)
-- Almacena las áreas institucionales registradas con soporte para "+ Añadir nueva".
CREATE TABLE IF NOT EXISTS areas (
  id SERIAL PRIMARY KEY,
  nombre TEXT UNIQUE NOT NULL,                -- Nombre del área (ej: 'ADMINISTRACION', 'DEPOSITO')
  descripcion TEXT,                           -- Descripción opcional
  creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 3.1 TABLA: responsables (Catálogo de custodios/responsables de uso)
CREATE TABLE IF NOT EXISTS responsables (
  id SERIAL PRIMARY KEY,
  nombre TEXT UNIQUE NOT NULL,
  creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 4. TABLA: bienes
-- Inventario central de bienes muebles nacionales.
-- REGLA CLAVE: 'bien_publico' NO es UNIQUE porque periféricos como mouse y teclado
-- comparten el MISMO número de bien público institucional que su CPU.
CREATE TABLE IF NOT EXISTS bienes (
  id SERIAL PRIMARY KEY,
  bien_publico TEXT NOT NULL,                 -- Código de bien público institucional (ej: BN-2024-00101)
  descripcion TEXT NOT NULL,                  -- Descripción del activo
  clasificacion_sudebip TEXT NOT NULL,        -- Código de clasificación oficial (ej: 20100-0000)
  categoria_general TEXT,                     -- Categoría general
  subcategoria TEXT,                          -- Subcategoría
  marca TEXT NOT NULL,
  modelo TEXT NOT NULL,
  serial TEXT NOT NULL,                       -- Número de serie original (o 'NO POSEE')
  color TEXT,
  costo DOUBLE PRECISION DEFAULT 0.0,
  estado TEXT NOT NULL CHECK(estado IN ('OPERATIVO', 'INOPERATIVO', 'DESINCORPORADO')), -- Terminología estricta
  unidad_trabajo TEXT NOT NULL,               -- Área / Unidad de Trabajo
  responsable_uso TEXT,                       -- Funcionario custodio asignado
  observaciones TEXT,
  codigo_qr TEXT,                             -- Código QR asignado (ej: 'QR-001')
  es_periferico INTEGER DEFAULT 0,            -- 1 si es periférico asociado, 0 si principal
  padre_bien_publico TEXT,                    -- Referencia opcional al equipo principal
  inconsistencias TEXT,                       -- Banderas de alerta en JSON detectadas en importación
  creado_por TEXT,                            -- Usuario que registró el bien
  creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  actualizado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 5. TABLA: historial_bienes
-- Auditoría de movimientos de bienes: creación, vinculación QR, cambios de estado, área y ediciones.
CREATE TABLE IF NOT EXISTS historial_bienes (
  id SERIAL PRIMARY KEY,
  bien_id INTEGER NOT NULL,
  bien_publico TEXT NOT NULL,
  tipo_evento TEXT NOT NULL CHECK(tipo_evento IN ('CREACION', 'ASIGNACION_QR', 'CAMBIO_ESTADO', 'CAMBIO_UBICACION', 'EDICION', 'DESINCORPORACION')),
  descripcion_cambio TEXT NOT NULL,
  detalles_json TEXT,                         -- Snapshot de valores anteriores vs nuevos
  usuario_id INTEGER,
  usuario_nombre TEXT NOT NULL,
  usuario_rol TEXT NOT NULL,
  fecha TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (bien_id) REFERENCES bienes(id) ON DELETE CASCADE
);

-- 6. TABLA: auditoria_sistema
-- Registro de eventos críticos de seguridad y gestión de usuarios (exclusivo para 'root').
-- NUNCA almacena contraseñas en texto plano.
CREATE TABLE IF NOT EXISTS auditoria_sistema (
  id SERIAL PRIMARY KEY,
  tipo_evento TEXT NOT NULL CHECK(tipo_evento IN ('LOGIN', 'CREAR_USUARIO', 'RESTABLECER_PASSWORD', 'ELIMINAR_USUARIO', 'IMPORTACION_MASIVA', 'DESINCORPORACION', 'PLANTILLA_INSTITUCIONAL', 'EDICION_AREA', 'EDICION_RESPONSABLE')),
  descripcion TEXT NOT NULL,
  usuario_id INTEGER,
  usuario_nombre TEXT NOT NULL,
  usuario_rol TEXT NOT NULL,
  ip TEXT,
  fecha TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 7. TABLA: sesiones_actividad
-- Monitoreo de actividad y horas de sesión para auditoría del superusuario 'root'.
-- Mide las horas/minutos activos por usuario y día sin exponer reloj público.
CREATE TABLE IF NOT EXISTS sesiones_actividad (
  id SERIAL PRIMARY KEY,
  usuario_id INTEGER NOT NULL,
  usuario_nombre TEXT NOT NULL,
  usuario_rol TEXT NOT NULL,
  fecha_dia TEXT NOT NULL,                    -- Fecha en formato 'YYYY-MM-DD'
  inicio_sesion TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  ultimo_ping TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  minutos_activo INTEGER DEFAULT 0,           -- Minutos acumulados de actividad en el día
  ip TEXT,
  FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
);

-- 8. TABLA: plantillas_institucionales
-- Almacena la estructura de las plantillas maestras oficiales (Operativos e Inoperativos - Formato Caracas)
CREATE TABLE IF NOT EXISTS plantillas_institucionales (
  id SERIAL PRIMARY KEY,
  nombre TEXT NOT NULL,                       -- Nombre de la plantilla (ej: 'Plantilla Institucional Operativos')
  formato TEXT DEFAULT 'Caracas',             -- Identificador del formato institucional
  tipo TEXT DEFAULT 'OPERATIVO',              -- 'OPERATIVO' o 'INOPERATIVO'
  encabezados_json TEXT NOT NULL,             -- Lista de encabezados ordenados en JSON (12 columnas)
  metadata_json TEXT,                         -- Metadatos adicionales (cabeceras, pie legal, notas)
  activo INTEGER DEFAULT 1,
  creado_por TEXT,
  actualizado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 9. TABLA: desincorporaciones
-- Registro histórico formal de bajas patrimoniales con motivo y acta.
CREATE TABLE IF NOT EXISTS desincorporaciones (
  id SERIAL PRIMARY KEY,
  bien_id INTEGER NOT NULL,
  bien_publico TEXT NOT NULL,
  descripcion_bien TEXT NOT NULL,
  serial TEXT,
  unidad_trabajo TEXT,
  responsable_uso TEXT,
  motivo_justificacion TEXT NOT NULL,
  desincorporado_por TEXT NOT NULL,
  fecha TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 10. TABLA: codigos_qr
-- Catálogo de códigos QR genéricos generados (ej: 'QR001', 'QR002') y su estado de asignación.
CREATE TABLE IF NOT EXISTS codigos_qr (
  id SERIAL PRIMARY KEY,
  codigo TEXT UNIQUE NOT NULL,                -- Identificador genérico oficial (ej: 'QR001')
  estado TEXT NOT NULL DEFAULT 'DISPONIBLE' CHECK(estado IN ('DISPONIBLE', 'ASIGNADO')),
  bien_id INTEGER,                            -- ID del bien vinculado (NULL si aún está disponible)
  bien_publico TEXT,                          -- Número de bien público institucional asociado
  creado_por TEXT,                            -- Usuario que generó el código QR
  creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  asignado_en TIMESTAMP                       -- Fecha y hora exacta de vinculación a un bien
);

-- Índices optimizados para consultas de alta velocidad
CREATE INDEX IF NOT EXISTS idx_bienes_publico ON bienes(bien_publico);
CREATE INDEX IF NOT EXISTS idx_bienes_qr ON bienes(codigo_qr);
CREATE INDEX IF NOT EXISTS idx_bienes_estado ON bienes(estado);
CREATE INDEX IF NOT EXISTS idx_bienes_unidad ON bienes(unidad_trabajo);
CREATE INDEX IF NOT EXISTS idx_bienes_responsable ON bienes(responsable_uso);
CREATE INDEX IF NOT EXISTS idx_historial_bien ON historial_bienes(bien_id);
CREATE INDEX IF NOT EXISTS idx_auditoria_fecha ON auditoria_sistema(fecha);
CREATE INDEX IF NOT EXISTS idx_sesiones_dia ON sesiones_actividad(fecha_dia, usuario_id);
CREATE INDEX IF NOT EXISTS idx_codigos_qr_codigo ON codigos_qr(codigo);
CREATE INDEX IF NOT EXISTS idx_codigos_qr_estado ON codigos_qr(estado);
