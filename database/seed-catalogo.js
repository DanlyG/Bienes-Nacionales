/**
 * ==============================================================================
 * CATÁLOGO COMPLETO DE CLASIFICACIÓN DE BIENES MUEBLES (seed-catalogo.js)
 * ==============================================================================
 * Estructura jerárquica por capas:
 * - Nivel 1: Categorías Generales (Maquinaria, Muebles, Transporte, Médicos, Científicos, Seguridad, Arte)
 * - Nivel 2: Subcategorías intermedias o grupos
 * - Nivel 3: Subclasificaciones específicas / detalle de bienes
 */

const { db } = require('./db');

const catalogoCompleto = [
  // ----------------------------------------------------------------------------
  // 1. MAQUINARIA Y EQUIPOS DE CONSTRUCCIÓN, CAMPO, INDUSTRIA Y TALLER (16000-0000)
  // ----------------------------------------------------------------------------
  { codigo: '16000-0000', descripcion: 'Maquinaria y Demás Equipos de Construcción, Campo, Industria y Taller', nivel: 'general', codigo_padre: null },
  { codigo: '16100-0000', descripcion: 'Maquinaria Pesada de Construcción y Movimiento de Tierra', nivel: 'subcategoria', codigo_padre: '16000-0000' },
  { codigo: '16100-0010', descripcion: 'EXCAVADORA / RETROEXCAVADORA', nivel: 'subcategoria', codigo_padre: '16100-0000' },
  { codigo: '16100-0020', descripcion: 'TRACTOR / CARGADOR FRONTAL', nivel: 'subcategoria', codigo_padre: '16100-0000' },
  { codigo: '16100-0030', descripcion: 'COMPACTADORA / VIBROCOMPACTADORA', nivel: 'subcategoria', codigo_padre: '16100-0000' },
  { codigo: '16200-0000', descripcion: 'Equipos de Generación Eléctrica, Motores y Bombas Industriales', nivel: 'subcategoria', codigo_padre: '16000-0000' },
  { codigo: '16200-0010', descripcion: 'GENERADOR ELÉCTRICO / PLANTA ELÉCTRICA', nivel: 'subcategoria', codigo_padre: '16200-0000' },
  { codigo: '16200-0020', descripcion: 'MOTOBOMBA / BOMBA DE AGUA INDUSTRIAL', nivel: 'subcategoria', codigo_padre: '16200-0000' },
  { codigo: '16200-0030', descripcion: 'COMPRESOR DE AIRE INDUSTRIAL', nivel: 'subcategoria', codigo_padre: '16200-0000' },
  { codigo: '16200-0040', descripcion: 'TRANSFORMADOR ELÉCTRICO', nivel: 'subcategoria', codigo_padre: '16200-0000' },
  { codigo: '16300-0000', descripcion: 'Maquinaria y Herramientas para Metalmecánica, Taller y Mantenimiento', nivel: 'subcategoria', codigo_padre: '16000-0000' },
  { codigo: '16300-0010', descripcion: 'TORNO MECÁNICO / FRESADORA', nivel: 'subcategoria', codigo_padre: '16300-0000' },
  { codigo: '16300-0020', descripcion: 'MÁQUINA DE SOLDAR / EQUIPO DE SOLDADURA', nivel: 'subcategoria', codigo_padre: '16300-0000' },
  { codigo: '16300-0030', descripcion: 'TALADRO DE COLUMNA / BANCO', nivel: 'subcategoria', codigo_padre: '16300-0000' },
  { codigo: '16300-0040', descripcion: 'SIERRA INDUSTRIAL / TRONZADORA', nivel: 'subcategoria', codigo_padre: '16300-0000' },
  { codigo: '16400-0000', descripcion: 'Maquinaria y Equipos Agropecuarios y de Campo', nivel: 'subcategoria', codigo_padre: '16000-0000' },
  { codigo: '16400-0010', descripcion: 'MOTOCULTOR / TRACTOR AGRÍCOLA', nivel: 'subcategoria', codigo_padre: '16400-0000' },
  { codigo: '16400-0020', descripcion: 'GUADAÑADORA / MOTOSIERRA', nivel: 'subcategoria', codigo_padre: '16400-0000' },

  // ----------------------------------------------------------------------------
  // 2. MÁQUINAS, MUEBLES Y EQUIPOS DE OFICINA Y ALOJAMIENTO (20000-0000)
  // ----------------------------------------------------------------------------
  { codigo: '20000-0000', descripcion: 'Máquinas, Muebles y Demás Equipos de Oficina y de Alojamiento', nivel: 'general', codigo_padre: null },
  { codigo: '20100-0000', descripcion: 'Equipos de Procesamiento de Datos y Computación', nivel: 'subcategoria', codigo_padre: '20000-0000' },
  { codigo: '20020-0012', descripcion: 'CPU / Equipos de Procesamiento de Datos', nivel: 'subcategoria', codigo_padre: '20100-0000' },
  { codigo: '20020-0015', descripcion: 'MONITOR / Pantalla de Visualización', nivel: 'subcategoria', codigo_padre: '20100-0000' },
  { codigo: '20020-0025', descripcion: 'TECLADO / Dispositivo Periférico de Entrada', nivel: 'subcategoria', codigo_padre: '20100-0000' },
  { codigo: '20020-0033', descripcion: 'MOUSE / Dispositivo Apuntador', nivel: 'subcategoria', codigo_padre: '20100-0000' },
  { codigo: '20020-0040', descripcion: 'IMPRESORA / Equipo Multifuncional', nivel: 'subcategoria', codigo_padre: '20100-0000' },
  { codigo: '20020-0050', descripcion: 'UPS / Regulador de Respaldo Eléctrico', nivel: 'subcategoria', codigo_padre: '20100-0000' },
  { codigo: '20020-0060', descripcion: 'LAPTOP / Computador Portátil', nivel: 'subcategoria', codigo_padre: '20100-0000' },
  { codigo: '20020-0070', descripcion: 'SERVIDOR / Servidor de Datos y Red', nivel: 'subcategoria', codigo_padre: '20100-0000' },
  { codigo: '20020-0080', descripcion: 'ESCÁNER / Digitalizador Óptico', nivel: 'subcategoria', codigo_padre: '20100-0000' },
  { codigo: '20200-0000', descripcion: 'Mobiliario y Enseres de Oficina', nivel: 'subcategoria', codigo_padre: '20000-0000' },
  { codigo: '20200-0010', descripcion: 'ESCRITORIO / Mesa Modular de Trabajo', nivel: 'subcategoria', codigo_padre: '20200-0000' },
  { codigo: '20200-0020', descripcion: 'SILLA ERGONÓMICA / Asiento Secretarial / Ejecutivo', nivel: 'subcategoria', codigo_padre: '20200-0000' },
  { codigo: '20200-0030', descripcion: 'ARCHIVADOR / Estante Metálico de Oficina', nivel: 'subcategoria', codigo_padre: '20200-0000' },
  { codigo: '20200-0040', descripcion: 'MESA DE CONFERENCIAS / REUNIONES', nivel: 'subcategoria', codigo_padre: '20200-0000' },
  { codigo: '20200-0050', descripcion: 'ESTANTERÍA / MODULAR DE OFICINA', nivel: 'subcategoria', codigo_padre: '20200-0000' },
  { codigo: '20300-0000', descripcion: 'Equipos de Telecomunicaciones, Telefonía y Sonido', nivel: 'subcategoria', codigo_padre: '20000-0000' },
  { codigo: '20300-0010', descripcion: 'TELÉFONO IP / Terminal Telefónico Institucional', nivel: 'subcategoria', codigo_padre: '20300-0000' },
  { codigo: '20300-0020', descripcion: 'SWITCH / ROUTER / Conmutador de Red', nivel: 'subcategoria', codigo_padre: '20300-0000' },
  { codigo: '20300-0030', descripcion: 'RADIO TRANSMISOR / COMUNICADOR', nivel: 'subcategoria', codigo_padre: '20300-0000' },
  { codigo: '20400-0000', descripcion: 'Equipos de Climatización, Refrigeración y Electrodomésticos', nivel: 'subcategoria', codigo_padre: '20000-0000' },
  { codigo: '20400-0010', descripcion: 'AIRE ACONDICIONADO / Climatizador de Ambiente', nivel: 'subcategoria', codigo_padre: '20400-0000' },
  { codigo: '20400-0020', descripcion: 'NEVERA / REFRIGERADOR INSTITUCIONAL', nivel: 'subcategoria', codigo_padre: '20400-0000' },
  { codigo: '20400-0030', descripcion: 'DISPENSADOR DE AGUA / ENFRIADOR', nivel: 'subcategoria', codigo_padre: '20400-0000' },
  { codigo: '20400-0040', descripcion: 'MICROONDAS / CAFETERA DE OFICINA', nivel: 'subcategoria', codigo_padre: '20400-0000' },

  // ----------------------------------------------------------------------------
  // 3. EQUIPOS DE TRANSPORTE, TRACCIÓN Y ELEVACIÓN (21000-0000)
  // ----------------------------------------------------------------------------
  { codigo: '21000-0000', descripcion: 'Equipos de Transporte, Tracción y Elevación', nivel: 'general', codigo_padre: null },
  { codigo: '21100-0000', descripcion: 'Vehículos Automotores Terrestres de Pasajeros y Carga', nivel: 'subcategoria', codigo_padre: '21000-0000' },
  { codigo: '21100-0010', descripcion: 'AUTOMÓVIL / SEDÁN DE SERVICIO', nivel: 'subcategoria', codigo_padre: '21100-0000' },
  { codigo: '21100-0020', descripcion: 'CAMIONETA / PICK-UP INSTITUCIONAL', nivel: 'subcategoria', codigo_padre: '21100-0000' },
  { codigo: '21100-0030', descripcion: 'RÚSTICO / VEHÍCULO 4X4', nivel: 'subcategoria', codigo_padre: '21100-0000' },
  { codigo: '21100-0040', descripcion: 'AUTOBÚS / MINIBÚS / TRANSPORTE DE PERSONAL', nivel: 'subcategoria', codigo_padre: '21100-0000' },
  { codigo: '21100-0050', descripcion: 'CAMIÓN DE CARGA / PLATAFORMA / VOLTEO', nivel: 'subcategoria', codigo_padre: '21100-0000' },
  { codigo: '21100-0060', descripcion: 'MOTOCICLETA / MOTO DE SERVICIO', nivel: 'subcategoria', codigo_padre: '21100-0000' },
  { codigo: '21100-0070', descripcion: 'AMBULANCIA INSTITUCIONAL', nivel: 'subcategoria', codigo_padre: '21100-0000' },
  { codigo: '21200-0000', descripcion: 'Equipos de Tracción, Carga y Elevación', nivel: 'subcategoria', codigo_padre: '21000-0000' },
  { codigo: '21200-0010', descripcion: 'MONTACARGAS / APILADOR INDUSTRIAL', nivel: 'subcategoria', codigo_padre: '21200-0000' },
  { codigo: '21200-0020', descripcion: 'POLIPASTO / GRÚA DE ELEVACIÓN', nivel: 'subcategoria', codigo_padre: '21200-0000' },
  { codigo: '21200-0030', descripcion: 'CARRETILLA INDUSTRIAL / ZORRA HIDRÁULICA', nivel: 'subcategoria', codigo_padre: '21200-0000' },
  { codigo: '21300-0000', descripcion: 'Embarcaciones y Transporte Acuático', nivel: 'subcategoria', codigo_padre: '21000-0000' },
  { codigo: '21300-0010', descripcion: 'LANCHA / EMBARCACIÓN FLUVIAL O MARÍTIMA', nivel: 'subcategoria', codigo_padre: '21300-0000' },
  { codigo: '21300-0020', descripcion: 'MOTOR FUERA DE BORDA', nivel: 'subcategoria', codigo_padre: '21300-0000' },

  // ----------------------------------------------------------------------------
  // 4. EQUIPOS MÉDICOS, ODONTOLÓGICOS Y QUIRÚRGICOS (22000-0000)
  // ----------------------------------------------------------------------------
  { codigo: '22000-0000', descripcion: 'Equipos Médicos, Odontológicos y Quirúrgicos', nivel: 'general', codigo_padre: null },
  { codigo: '22100-0000', descripcion: 'Equipos de Diagnóstico y Monitoreo Clínico', nivel: 'subcategoria', codigo_padre: '22000-0000' },
  { codigo: '22100-0010', descripcion: 'MONITOR DE SIGNOS VITALES', nivel: 'subcategoria', codigo_padre: '22100-0000' },
  { codigo: '22100-0020', descripcion: 'ELECTROCARDIÓGRAFO (ECG)', nivel: 'subcategoria', codigo_padre: '22100-0000' },
  { codigo: '22100-0030', descripcion: 'ECOGRAFO / EQUIPO DE ULTRASONIDO', nivel: 'subcategoria', codigo_padre: '22100-0000' },
  { codigo: '22100-0040', descripcion: 'TENSIÓMETRO / ESFIGMOMANÓMETRO', nivel: 'subcategoria', codigo_padre: '22100-0000' },
  { codigo: '22200-0000', descripcion: 'Equipos de Terapia, Rescate y Quirófano', nivel: 'subcategoria', codigo_padre: '22000-0000' },
  { codigo: '22200-0010', descripcion: 'DESFIBRILADOR (DEA)', nivel: 'subcategoria', codigo_padre: '22200-0000' },
  { codigo: '22200-0020', descripcion: 'RESPIRADOR / VENTILADOR MECÁNICO', nivel: 'subcategoria', codigo_padre: '22200-0000' },
  { codigo: '22200-0030', descripcion: 'BOMBA DE INFUSIÓN', nivel: 'subcategoria', codigo_padre: '22200-0000' },
  { codigo: '22200-0040', descripcion: 'CAMILLA CLÍNICA / QUIRÚRGICA', nivel: 'subcategoria', codigo_padre: '22200-0000' },
  { codigo: '22200-0050', descripcion: 'MESA DE CIRUGÍA / OPERACIONES', nivel: 'subcategoria', codigo_padre: '22200-0000' },
  { codigo: '22300-0000', descripcion: 'Equipos de Odontología y Salud Bucal', nivel: 'subcategoria', codigo_padre: '22000-0000' },
  { codigo: '22300-0010', descripcion: 'UNIDAD ODONTOLÓGICA COMPLETA', nivel: 'subcategoria', codigo_padre: '22300-0000' },
  { codigo: '22300-0020', descripcion: 'AUTOCLAVE / ESTERILIZADOR DENTAL', nivel: 'subcategoria', codigo_padre: '22300-0000' },
  { codigo: '22400-0000', descripcion: 'Equipos de Laboratorio Clínico y Banco de Sangre', nivel: 'subcategoria', codigo_padre: '22000-0000' },
  { codigo: '22400-0010', descripcion: 'MICROSCOPIO DE LABORATORIO', nivel: 'subcategoria', codigo_padre: '22400-0000' },
  { codigo: '22400-0020', descripcion: 'CENTRÍFUGA CLÍNICA', nivel: 'subcategoria', codigo_padre: '22400-0000' },

  // ----------------------------------------------------------------------------
  // 5. EQUIPOS CIENTÍFICOS, RELIGIOSOS, DE ENSEÑANZA Y RECREACIÓN (23000-0000)
  // ----------------------------------------------------------------------------
  { codigo: '23000-0000', descripcion: 'Equipos Científicos, Religiosos, de Enseñanza y Recreación', nivel: 'general', codigo_padre: null },
  { codigo: '23100-0000', descripcion: 'Equipos de Enseñanza, Aulas y Audiovisuales', nivel: 'subcategoria', codigo_padre: '23000-0000' },
  { codigo: '23100-0010', descripcion: 'VIDEOPROYECTOR / VIDEOBEAM', nivel: 'subcategoria', codigo_padre: '23100-0000' },
  { codigo: '23100-0020', descripcion: 'PIZARRA DIGITAL / INTERACTIVA', nivel: 'subcategoria', codigo_padre: '23100-0000' },
  { codigo: '23100-0030', descripcion: 'PUPITRE / SILLA UNIVERSITARIA O ESCOLAR', nivel: 'subcategoria', codigo_padre: '23100-0000' },
  { codigo: '23100-0040', descripcion: 'PÓDIUM / ATRIL DE CONFERENCIAS', nivel: 'subcategoria', codigo_padre: '23100-0000' },
  { codigo: '23200-0000', descripcion: 'Equipos de Laboratorio Científico y Medición', nivel: 'subcategoria', codigo_padre: '23000-0000' },
  { codigo: '23200-0010', descripcion: 'BALANZA ANALÍTICA DE PRECISIÓN', nivel: 'subcategoria', codigo_padre: '23200-0000' },
  { codigo: '23200-0020', descripcion: 'ESPECTROFOTÓMETRO / MEDIDOR DE PH', nivel: 'subcategoria', codigo_padre: '23200-0000' },
  { codigo: '23200-0030', descripcion: 'MULTÍMETRO DIGITAL / OSCILOSCOPIO', nivel: 'subcategoria', codigo_padre: '23200-0000' },
  { codigo: '23300-0000', descripcion: 'Equipos de Deportes, Cultura y Recreación', nivel: 'subcategoria', codigo_padre: '23000-0000' },
  { codigo: '23300-0010', descripcion: 'MESA DE TENIS DE MESA / PING PONG', nivel: 'subcategoria', codigo_padre: '23300-0000' },
  { codigo: '23300-0020', descripcion: 'INSTRUMENTOS MUSICALES / TECLADO / GUITARRA', nivel: 'subcategoria', codigo_padre: '23300-0000' },

  // ----------------------------------------------------------------------------
  // 6. EQUIPOS PARA LA SEGURIDAD, VIGILANCIA Y PROTECCIÓN (24000-0000)
  // ----------------------------------------------------------------------------
  { codigo: '24000-0000', descripcion: 'Equipos para la Seguridad, Vigilancia y Protección', nivel: 'general', codigo_padre: null },
  { codigo: '24100-0000', descripcion: 'Equipos de Circuito Cerrado (CCTV) y Control de Acceso', nivel: 'subcategoria', codigo_padre: '24000-0000' },
  { codigo: '24100-0010', descripcion: 'CÁMARA DE SEGURIDAD / DOMO CCTV', nivel: 'subcategoria', codigo_padre: '24100-0000' },
  { codigo: '24100-0020', descripcion: 'DVR / NVR / GRABADOR DE VIDEO DIGITAL', nivel: 'subcategoria', codigo_padre: '24100-0000' },
  { codigo: '24100-0030', descripcion: 'CONTROL BIOMÉTRICO / RELOJ DE ACCESO', nivel: 'subcategoria', codigo_padre: '24100-0000' },
  { codigo: '24100-0040', descripcion: 'ARCO DETECTOR DE METALES', nivel: 'subcategoria', codigo_padre: '24100-0000' },
  { codigo: '24200-0000', descripcion: 'Equipos de Protección Contra Incendios y Emergencias', nivel: 'subcategoria', codigo_padre: '24000-0000' },
  { codigo: '24200-0010', descripcion: 'EXTINTOR DE INCENDIO (PQS / CO2 / AGUA)', nivel: 'subcategoria', codigo_padre: '24200-0000' },
  { codigo: '24200-0020', descripcion: 'PANEL CENTRAL DE ALARMA CONTRA INCENDIOS', nivel: 'subcategoria', codigo_padre: '24200-0000' },
  { codigo: '24200-0030', descripcion: 'BOTIQUÍN INSTITUCIONAL DE PRIMEROS AUXILIOS', nivel: 'subcategoria', codigo_padre: '24200-0000' },

  // ----------------------------------------------------------------------------
  // 7. OBRAS DE ARTE, COLECCIONES Y BIENES CULTURALES E HISTÓRICOS (25000-0000)
  // ----------------------------------------------------------------------------
  { codigo: '25000-0000', descripcion: 'Obras de Arte, Colecciones y Bienes Culturales e Históricos', nivel: 'general', codigo_padre: null },
  { codigo: '25100-0000', descripcion: 'Obras de Arte y Esculturas', nivel: 'subcategoria', codigo_padre: '25000-0000' },
  { codigo: '25100-0010', descripcion: 'CUADRO / PINTURA AL ÓLEO PATRIMONIAL', nivel: 'subcategoria', codigo_padre: '25100-0000' },
  { codigo: '25100-0020', descripcion: 'ESCULTURA / BUSTO HISTÓRICO', nivel: 'subcategoria', codigo_padre: '25100-0000' },
  { codigo: '25200-0000', descripcion: 'Colecciones Bibliográficas y Documentos Históricos', nivel: 'subcategoria', codigo_padre: '25000-0000' },
  { codigo: '25200-0010', descripcion: 'COLECCIÓN DE LIBROS / ARCHIVO HISTÓRICO', nivel: 'subcategoria', codigo_padre: '25200-0000' }
];

async function updateCatalogo() {
  let agregados = 0;
  let actualizados = 0;

  for (const cat of catalogoCompleto) {
    const existe = await db.get('SELECT id FROM catalogo_sudebip WHERE codigo = ?', [cat.codigo]);
    if (!existe) {
      await db.run(
        'INSERT INTO catalogo_sudebip (codigo, descripcion, nivel, codigo_padre) VALUES (?, ?, ?, ?)',
        [cat.codigo, cat.descripcion, cat.nivel, cat.codigo_padre]
      );
      agregados++;
    } else {
      await db.run(
        'UPDATE catalogo_sudebip SET descripcion = ?, nivel = ?, codigo_padre = ? WHERE codigo = ?',
        [cat.descripcion, cat.nivel, cat.codigo_padre, cat.codigo]
      );
      actualizados++;
    }
  }

  const total = await db.get('SELECT COUNT(*) as total FROM catalogo_sudebip');
  console.log(`✓ Catálogo actualizado. Nuevos agregados: ${agregados}, Actualizados: ${actualizados}. Total registros en BD: ${total.total}`);
}

if (require.main === module) {
  updateCatalogo()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Error al actualizar catálogo:', err);
      process.exit(1);
    });
}

module.exports = { catalogoCompleto, updateCatalogo };
