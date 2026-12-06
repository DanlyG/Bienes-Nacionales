/**
 * ==============================================================================
 * SCRIPT DE INICIALIZACIÓN Y SIEMBRA DE DATOS (seed.js)
 * ==============================================================================
 * Inicializa el esquema DDL, el catálogo oficial de clasificación, las áreas
 * institucionales dinámicas, la plantilla maestra institucional (Formato Caracas),
 * los usuarios base (root oculto, administrador y trabajador) y bienes muestra
 * con periféricos asociados bajo el mismo bien público y códigos QR consecutivos.
 */

const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { db } = require('./db');
require('dotenv').config();

async function runSeed() {
  console.log('--- [SEED] Iniciando inicialización de Base de Datos ---');

  // 1. Cargar y ejecutar schema.sql
  const schemaPath = path.join(__dirname, 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  await db.exec(schemaSql);

  // Asegurar migración de columnas en plantillas_institucionales si ya existía la tabla
  try {
    await db.run("ALTER TABLE plantillas_institucionales ADD COLUMN IF NOT EXISTS tipo TEXT DEFAULT 'OPERATIVO'");
    await db.run("ALTER TABLE plantillas_institucionales ADD COLUMN IF NOT EXISTS metadata_json TEXT");
  } catch (errIgnored) {}

  // Asegurar migración de columna responsable_uso en desincorporaciones si ya existía la tabla
  try {
    await db.run('ALTER TABLE desincorporaciones ADD COLUMN IF NOT EXISTS responsable_uso TEXT');
  } catch (errIgnored) {
    // Columna ya existe
  }

  // Asegurar existencia de la tabla codigos_qr para el generador y asignación ágil
  try {
    await db.run(`
      CREATE TABLE IF NOT EXISTS codigos_qr (
        id SERIAL PRIMARY KEY,
        codigo TEXT UNIQUE NOT NULL,
        estado TEXT NOT NULL DEFAULT 'DISPONIBLE' CHECK(estado IN ('DISPONIBLE', 'ASIGNADO')),
        bien_id INTEGER,
        bien_publico TEXT,
        creado_por TEXT,
        creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        asignado_en TIMESTAMP
      )
    `);
    await db.run('CREATE INDEX IF NOT EXISTS idx_codigos_qr_codigo ON codigos_qr(codigo)');
    await db.run('CREATE INDEX IF NOT EXISTS idx_codigos_qr_estado ON codigos_qr(estado)');
  } catch (errQr) {
    console.warn('[SEED] Aviso en tabla codigos_qr:', errQr.message);
  }

  // Asegurar existencia de tabla responsables
  try {
    await db.run(`
      CREATE TABLE IF NOT EXISTS responsables (
        id SERIAL PRIMARY KEY,
        nombre TEXT UNIQUE NOT NULL,
        creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
  } catch (errResp) {
    console.warn('[SEED] Aviso en tabla responsables:', errResp.message);
  }

  console.log('✓ Tablas e índices verificados / creados correctamente.');

  // 2. Siembra del Catálogo Oficial de Clasificación Completo (por capas/niveles)
  const { catalogoCompleto } = require('./seed-catalogo');
  const clasificaciones = catalogoCompleto;

  for (const cat of clasificaciones) {
    const existe = await db.get('SELECT id FROM catalogo_sudebip WHERE codigo = ?', [cat.codigo]);
    if (!existe) {
      await db.run(
        'INSERT INTO catalogo_sudebip (codigo, descripcion, nivel, codigo_padre) VALUES (?, ?, ?, ?)',
        [cat.codigo, cat.descripcion, cat.nivel, cat.codigo_padre]
      );
    } else {
      await db.run(
        'UPDATE catalogo_sudebip SET descripcion = ?, nivel = ?, codigo_padre = ? WHERE codigo = ?',
        [cat.descripcion, cat.nivel, cat.codigo_padre, cat.codigo]
      );
    }
  }
  console.log('✓ Catálogo de Clasificación sincronizado.');

  // 3. Siembra de Áreas / Unidades de Trabajo Dinámicas
  const areasIniciales = [
    { nombre: 'ADMINISTRACION', descripcion: 'Despacho Administrativo y Dirección General' },
    { nombre: 'DEPOSITO', descripcion: 'Almacén Central y Resguardo Patrimonial' },
    { nombre: 'INFORMATICA', descripcion: 'Coordinación de Tecnologías de la Información' },
    { nombre: 'TECNOLOGIA', descripcion: 'Sala de Servidores y Telecomunicaciones' }
  ];

  for (const area of areasIniciales) {
    const existeArea = await db.get('SELECT id FROM areas WHERE nombre = ?', [area.nombre]);
    if (!existeArea) {
      await db.run(
        'INSERT INTO areas (nombre, descripcion) VALUES (?, ?)',
        [area.nombre, area.descripcion]
      );
    }
  }
  console.log('✓ Áreas dinámicas iniciales sincronizadas.');

  // 4. Siembra de Plantillas Maestras Institucionales (Operativos e Inoperativos - Formato Caracas 12 columnas)
  const encabezados12Caracas = [
    'ITEM',
    'BIEN PÚBLICO',
    'DESCRIPCIÓN',
    'CLASIFICACIÓN DEL BIEN',
    'MARCA',
    'MODELO',
    'SERIAL',
    'COLOR',
    'COSTO Bs. DIGITAL',
    'ESTADO DEL BIEN',
    'RESPONSABLE DE USO',
    'FIRMA'
  ];

  const metadataCaracasBase = {
    institucion: 'REPÚBLICA BOLIVARIANA DE VENEZUELA',
    ministerio: 'MINISTERIO DEL PODER POPULAR PARA LA EDUCACIÓN UNIVERSITARIA',
    direccion: 'DIRECCIÓN GENERAL DE GESTIÓN ADMINISTRATIVA / UNIDAD DE BIENES NACIONALES',
    pie_legal: 'NOTA: Se hace constar que los bienes muebles descritos en la presente relación se encuentran bajo resguardo y custodia en las áreas indicadas según la normativa vigente de Bienes Públicos.'
  };

  // Plantilla de Operativos
  const existePlantillaOperativos = await db.get(
    "SELECT id FROM plantillas_institucionales WHERE tipo = 'OPERATIVO' AND activo = 1"
  );
  if (!existePlantillaOperativos) {
    await db.run(
      `INSERT INTO plantillas_institucionales (nombre, formato, tipo, encabezados_json, metadata_json, activo, creado_por)
       VALUES (?, 'Caracas', 'OPERATIVO', ?, ?, 1, 'Sistema')`,
      [
        'Plantilla Oficial Caracas - Bienes Operativos',
        JSON.stringify(encabezados12Caracas),
        JSON.stringify(metadataCaracasBase)
      ]
    );
    console.log('✓ Plantilla Institucional Caracas (Operativos) registrada.');
  }

  // Plantilla de Inoperativos
  const existePlantillaInoperativos = await db.get(
    "SELECT id FROM plantillas_institucionales WHERE tipo = 'INOPERATIVO' AND activo = 1"
  );
  if (!existePlantillaInoperativos) {
    await db.run(
      `INSERT INTO plantillas_institucionales (nombre, formato, tipo, encabezados_json, metadata_json, activo, creado_por)
       VALUES (?, 'Caracas', 'INOPERATIVO', ?, ?, 1, 'Sistema')`,
      [
        'Plantilla Oficial Caracas - Bienes Inoperativos',
        JSON.stringify(encabezados12Caracas),
        JSON.stringify(metadataCaracasBase)
      ]
    );
    console.log('✓ Plantilla Institucional Caracas (Inoperativos) registrada.');
  }

  // 5. Crear Usuarios Base con Hasheo Bcrypt (10 salt rounds)
  const rootPass = process.env.ROOT_PASSWORD || 'root1234';
  const adminPass = process.env.ADMIN_PASSWORD || 'admin123';
  const workerPass = process.env.WORKER_PASSWORD || 'trabajador123';

  const hashRoot = await bcrypt.hash(rootPass, 10);
  const hashAdmin = await bcrypt.hash(adminPass, 10);
  const hashWorker = await bcrypt.hash(workerPass, 10);

  const existeRoot = await db.get('SELECT id FROM usuarios WHERE username = ?', ['root']);
  if (!existeRoot) {
    await db.run(
      `INSERT INTO usuarios (username, password, nombre, rol, cargo)
       VALUES (?, ?, ?, 'root', ?)`,
      ['root', hashRoot, 'Superusuario Root Dev', 'Seguridad & Infraestructura']
    );
    console.log('✓ Usuario [root] inicial creado (Credenciales: root / ' + rootPass + ')');
  }

  const existeAdmin = await db.get('SELECT id FROM usuarios WHERE username = ?', ['admin']);
  if (!existeAdmin) {
    await db.run(
      `INSERT INTO usuarios (username, password, nombre, rol, cargo)
       VALUES (?, ?, ?, 'administrador', ?)`,
      ['admin', hashAdmin, 'Lic. Roberto Castillo', 'Director de Bienes Nacionales']
    );
    console.log('✓ Usuario [administrador] creado (Credenciales: admin / ' + adminPass + ')');
  }

  const existeWorker = await db.get('SELECT id FROM usuarios WHERE username = ?', ['trabajador1']);
  if (!existeWorker) {
    await db.run(
      `INSERT INTO usuarios (username, password, nombre, rol, cargo)
       VALUES (?, ?, ?, 'trabajador', ?)`,
      ['trabajador1', hashWorker, 'T.S.U. Mariana Valero', 'Inspectora de Inventario']
    );
    console.log('✓ Usuario [trabajador] creado (Credenciales: trabajador1 / ' + workerPass + ')');
  }

  // 6. Siembra de Bienes de Muestra (con Periféricos de Bien Público Compartido y Estados estrictos)
  const existeBN = await db.get("SELECT id FROM bienes WHERE bien_publico = 'BN-2024-00101'");
  if (!existeBN) {
    // Limpiar registros vacíos si hubiera
    await db.run("DELETE FROM bienes WHERE bien_publico = 'S/N-IMPORT'");

    // CASO 1: Equipo Central CPU + Periféricos compartiendo el MISMO 'bien_publico' (BN-2024-00101)
    await db.run(`
      INSERT INTO bienes (
        bien_publico, descripcion, clasificacion_sudebip, categoria_general, subcategoria,
        marca, modelo, serial, color, costo, estado, unidad_trabajo, responsable_uso,
        observaciones, codigo_qr, es_periferico, creado_por
      ) VALUES
      (
        'BN-2024-00101', 'Estación de Trabajo CPU Dell OptiPlex 7090 Core i7 16GB RAM',
        '20100-0000', 'Máquinas, Muebles y Demás Equipos de Oficina y de Alojamiento', 'Equipos de Procesamiento de Datos y Computación',
        'Dell', 'OptiPlex 7090', 'SN-DELL-9921', 'Negro', 1250.00, 'OPERATIVO',
        'ADMINISTRACION', 'Lic. Roberto Castillo', 'Equipo principal de despacho', NULL, 0, 'root'
      ),
      (
        'BN-2024-00101', 'Teclado USB Dell Pro KB216 (Periférico)',
        '20100-0000', 'Máquinas, Muebles y Demás Equipos de Oficina y de Alojamiento', 'Equipos de Procesamiento de Datos y Computación',
        'Dell', 'KB216', 'SN-KB-4412', 'Negro', 25.00, 'OPERATIVO',
        'ADMINISTRACION', 'Lic. Roberto Castillo', 'Periférico asociado a estación BN-2024-00101', NULL, 1, 'root'
      ),
      (
        'BN-2024-00101', 'Mouse Óptico USB Dell MS116 (Periférico)',
        '20100-0000', 'Máquinas, Muebles y Demás Equipos de Oficina y de Alojamiento', 'Equipos de Procesamiento de Datos y Computación',
        'Dell', 'MS116', 'SN-MS-8831', 'Negro', 15.00, 'OPERATIVO',
        'ADMINISTRACION', 'Lic. Roberto Castillo', 'Periférico asociado a estación BN-2024-00101', NULL, 1, 'root'
      );
    `);

    // CASO 2: Bienes operativos en distintas áreas con y sin responsable
    await db.run(`
      INSERT INTO bienes (
        bien_publico, descripcion, clasificacion_sudebip, categoria_general, subcategoria,
        marca, modelo, serial, color, costo, estado, unidad_trabajo, responsable_uso,
        observaciones, codigo_qr, es_periferico, creado_por
      ) VALUES
      (
        'BN-2024-00102', 'Impresora Multifuncional HP LaserJet Enterprise M528',
        '20100-0000', 'Máquinas, Muebles y Demás Equipos de Oficina y de Alojamiento', 'Equipos de Procesamiento de Datos y Computación',
        'HP', 'LaserJet M528', 'CNB1M82910', 'Blanco/Gris', 890.00, 'OPERATIVO',
        'ADMINISTRACION', 'T.S.U. Mariana Valero', 'Impresora compartida', NULL, 0, 'root'
      ),
      (
        'BN-2024-00103', 'Escritorio Ejecutivo en L de Madera Caoba con Cajonera',
        '20200-0000', 'Máquinas, Muebles y Demás Equipos de Oficina y de Alojamiento', 'Mobiliario y Enseres de Oficina',
        'Muebles Venezuela', 'Ejecutivo L', 'NO POSEE', 'Caoba', 450.00, 'OPERATIVO',
        'ADMINISTRACION', 'Lic. Roberto Castillo', 'Mobiliario en excelente condición', NULL, 0, 'root'
      ),
      (
        'BN-2024-00104', 'Silla Ergonómica Giratoria de Malla Transpirable',
        '20200-0000', 'Máquinas, Muebles y Demás Equipos de Oficina y de Alojamiento', 'Mobiliario y Enseres de Oficina',
        'ErgoTech', 'AeroPro', 'NO POSEE', 'Negro', 180.00, 'OPERATIVO',
        'INFORMATICA', 'Ing. Carlos Ortiz', 'Silla ergonómica de desarrollador', NULL, 0, 'root'
      ),
      (
        'BN-2024-00105', 'Aire Acondicionado Split 24000 BTU Inverter',
        '20400-0000', 'Máquinas, Muebles y Demás Equipos de Oficina y de Alojamiento', 'Equipos de Climatización, Refrigeración y Electrodomésticos',
        'LG', 'Dual Inverter 24k', 'LGAIR-99412', 'Blanco', 780.00, 'OPERATIVO',
        'DEPOSITO', NULL, 'Instalado para preservación de almacén', NULL, 0, 'root'
      ),
      (
        'BN-2024-00106', 'Servidor Rack HP ProLiant DL380 Gen10 Xeon Silver 64GB',
        '20100-0000', 'Máquinas, Muebles y Demás Equipos de Oficina y de Alojamiento', 'Equipos de Procesamiento de Datos y Computación',
        'HP Enterprise', 'ProLiant DL380', 'SGH82300LM', 'Plateado', 3400.00, 'OPERATIVO',
        'TECNOLOGIA', 'Ing. Carlos Ortiz', 'Servidor principal institucional', NULL, 0, 'root'
      );
    `);

    // CASO 3: Bienes INOPERATIVOS en DEPOSITO
    await db.run(`
      INSERT INTO bienes (
        bien_publico, descripcion, clasificacion_sudebip, categoria_general, subcategoria,
        marca, modelo, serial, color, costo, estado, unidad_trabajo, responsable_uso,
        observaciones, codigo_qr, es_periferico, creado_por
      ) VALUES
      (
        'BN-2024-00107', 'Monitor Samsung 27 Curvo LED (Dañado)',
        '20100-0000', 'Máquinas, Muebles y Demás Equipos de Oficina y de Alojamiento', 'Equipos de Procesamiento de Datos y Computación',
        'Samsung', 'CF390 27', 'ZSAM-77192', 'Negro', 210.00, 'INOPERATIVO',
        'DEPOSITO', NULL, 'Panel LCD quebrado en traslado interno', NULL, 0, 'root'
      ),
      (
        'BN-2024-00108', 'Fotocopiadora Multifuncional Canon ImageRUNNER 2525',
        '20200-0000', 'Máquinas, Muebles y Demás Equipos de Oficina y de Alojamiento', 'Mobiliario y Enseres de Oficina',
        'Canon', 'iR 2525', 'CAN-442199', 'Gris', 1600.00, 'INOPERATIVO',
        'DEPOSITO', 'Custodio Depósito', 'Tarjeta lógica averiada por sobrevoltaje', NULL, 0, 'root'
      ),
      (
        'BN-2024-00109', 'UPS Industrial APC Smart-UPS 3000VA 230V',
        '20100-0000', 'Máquinas, Muebles y Demás Equipos de Oficina y de Alojamiento', 'Equipos de Procesamiento de Datos y Computación',
        'APC Schneider', 'SMT3000I', 'APC-882103', 'Negro', 1100.00, 'INOPERATIVO',
        'DEPOSITO', NULL, 'Baterías internas sulfatadas', NULL, 0, 'root'
      );
    `);

    console.log('✓ Bienes de prueba cargados listos para asignación de QR.');
  }

  console.log('--- [SEED] Base de Datos lista para producción y desarrollo local ---');
}

if (require.main === module) {
  runSeed()
    .then(async () => {
      await db.close();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('Error durante la siembra de base de datos:', err);
      await db.close();
      process.exit(1);
    });
}

module.exports = { runSeed };
