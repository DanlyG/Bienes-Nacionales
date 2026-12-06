/**
 * ==============================================================================
 * SERVICIO DE PARSEO DE CATÁLOGO DE BIENES DESDE PDF (catalogoPdfParser.js)
 * ==============================================================================
 * Extrae la estructura jerárquica de códigos y descripciones de bienes muebles
 * desde un archivo PDF (formato SUDEBIP / institucional con códigos XXXXX-XXXX).
 *
 * Decisiones clave de diseño:
 * - Soporta códigos con guion estándar (ej: 20000-0000, 20020-0025) y variantes
 *   con espacios alrededor del guion o formato XX-XXX-XXXX.
 * - Soporta descripciones que continúan en la línea siguiente del PDF.
 * - Determina automáticamente el nivel ('general' vs 'subcategoria') y el
 *   'codigo_padre' según la estructura jerárquica de prefijos del código.
 */

const pdfParse = require('pdf-parse');

// Patrón principal: 4-5 dígitos + guion + 4 dígitos (ej: 20000-0000, 20020-0025)
// o formato 2 dígitos - 3 dígitos - 4 dígitos (ej: 20-000-0000)
const REGEX_LINEA_CODIGO = /^\s*(?:(\d{2})\s*-\s*(\d{3})\s*-\s*(\d{4})|(\d{4,5})\s*-\s*(\d{4}))\s+(.+?)\s*$/;

// Líneas típicas de encabezado/pie de página en PDFs institucionales que se deben ignorar al concatenar
const REGEX_IGNORAR_CONTINUACION = /^(p[aá]gina\s+\d+|rep[uú]blica\s+bolivariana|ministerio|sudebip|c[oó]digo\s+descripci[oó]n|cat[aá]logo\s+de\s+bienes|\d+\s*\/\s*\d+)$/i;

/**
 * Normaliza un código capturado al formato estándar 'XXXXX-XXXX'
 */
function normalizarCodigo(match) {
  if (match[1] && match[2] && match[3]) {
    return `${match[1]}${match[2]}-${match[3]}`;
  }
  return `${match[4]}-${match[5]}`;
}

/**
 * Limpia espacios múltiples y caracteres de control en una descripción
 */
function limpiarDescripcion(texto) {
  return String(texto || '')
    .replace(/\s+/g, ' ')
    .replace(/^[\-\–\—\:\.\s]+/, '')
    .trim();
}

/**
 * Determina el nivel ('general' o 'subcategoria') y el codigo_padre
 * de cada registro extraído en función de la jerarquía de códigos.
 */
function asignarJerarquia(items) {
  const generalesPorPrefijo2 = new Map();
  const gruposNivel2PorPrefijo3 = new Map();
  const gruposNivel2PorPrefijo4 = new Map();

  // Primera pasada: indexar categorías generales (XX000-0000) y subcategorías de nivel 2 (*-0000)
  for (const item of items) {
    const [parteIzq, parteDer] = item.codigo.split('-');
    if (parteDer === '0000' && parteIzq.endsWith('000')) {
      item.nivel = 'general';
      item.codigo_padre = null;
      generalesPorPrefijo2.set(parteIzq.substring(0, 2), item.codigo);
    } else if (parteDer === '0000') {
      item.nivel = 'subcategoria';
      gruposNivel2PorPrefijo3.set(parteIzq.substring(0, 3), item.codigo);
      gruposNivel2PorPrefijo4.set(parteIzq.substring(0, 4), item.codigo);
    } else {
      item.nivel = 'subcategoria';
    }
  }

  // Segunda pasada: resolver codigo_padre para todas las subcategorías
  let ultimoGrupoNivel2PorPrefijo2 = new Map();
  for (const item of items) {
    if (item.nivel === 'general') continue;

    const [parteIzq, parteDer] = item.codigo.split('-');
    const pref2 = parteIzq.substring(0, 2);
    const pref3 = parteIzq.substring(0, 3);
    const pref4 = parteIzq.substring(0, 4);

    if (parteDer === '0000') {
      // Subcategoría de nivel 2 -> su padre es la categoría general de 2 dígitos
      item.codigo_padre = generalesPorPrefijo2.get(pref2) || `${pref2}000-0000`;
      ultimoGrupoNivel2PorPrefijo2.set(pref2, item.codigo);
    } else {
      // Categoría específica (nivel 3) -> buscar grupo nivel 2 más cercano o categoría general
      item.codigo_padre =
        gruposNivel2PorPrefijo4.get(pref4) ||
        gruposNivel2PorPrefijo3.get(pref3) ||
        ultimoGrupoNivel2PorPrefijo2.get(pref2) ||
        generalesPorPrefijo2.get(pref2) ||
        `${pref2}000-0000`;
    }
  }

  return items;
}

/**
 * Extrae y parsea el catálogo de bienes desde un Buffer de archivo PDF.
 * @param {Buffer} pdfBuffer - Contenido binario del archivo PDF
 * @returns {Promise<{ items: Array, totalPages: number }>}
 */
async function parsearCatalogoPdf(pdfBuffer) {
  if (!Buffer.isBuffer(pdfBuffer) || pdfBuffer.length < 5) {
    throw new Error('El archivo recibido no es un PDF válido.');
  }

  // Validar firma mágica %PDF-
  if (pdfBuffer.slice(0, 5).toString('ascii') !== '%PDF-') {
    throw new Error('El archivo adjunto no tiene una cabecera PDF válida (%PDF-).');
  }

  let pdfData;
  try {
    pdfData = await pdfParse(pdfBuffer);
  } catch (err) {
    throw new Error('No se pudo leer el contenido del PDF. Verifique que no esté dañado o protegido con contraseña.');
  }

  const texto = (pdfData && pdfData.text) ? pdfData.text : '';
  if (!texto || texto.trim().length === 0) {
    throw new Error('El PDF no contiene texto extraíble (posiblemente es un documento escaneado como imagen).');
  }

  const lineas = texto
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l.length > 0);

  const itemsMap = new Map();
  let ultimoItem = null;

  for (const linea of lineas) {
    const match = linea.match(REGEX_LINEA_CODIGO);
    if (match) {
      const codigo = normalizarCodigo(match);
      const descripcion = limpiarDescripcion(match[6]);

      if (descripcion.length >= 2) {
        if (!itemsMap.has(codigo)) {
          const nuevo = { codigo, descripcion, nivel: 'subcategoria', codigo_padre: null };
          itemsMap.set(codigo, nuevo);
          ultimoItem = nuevo;
        } else {
          // Si el código aparece repetido en el PDF, conservar la descripción más completa
          const existente = itemsMap.get(codigo);
          if (descripcion.length > existente.descripcion.length) {
            existente.descripcion = descripcion;
          }
          ultimoItem = existente;
        }
      }
    } else if (ultimoItem && !REGEX_IGNORAR_CONTINUACION.test(linea)) {
      // Continuación de descripción multilínea si no empieza con otro número de página o tabla
      if (!/^\d+$/.test(linea) && ultimoItem.descripcion.length < 220) {
        ultimoItem.descripcion = limpiarDescripcion(`${ultimoItem.descripcion} ${linea}`);
      }
    }
  }

  const items = asignarJerarquia(Array.from(itemsMap.values()));

  if (items.length === 0) {
    throw new Error(
      'No se encontraron códigos de clasificación válidos en el PDF (formato esperado: XXXXX-XXXX seguido de su descripción).'
    );
  }

  return {
    items,
    totalPages: pdfData.numpages || 1
  };
}

module.exports = {
  parsearCatalogoPdf,
  asignarJerarquia
};
