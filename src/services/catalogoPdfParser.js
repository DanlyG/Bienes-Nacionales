/**
 * ==============================================================================
 * SERVICIO DE PARSEO DE CATÁLOGO DE BIENES DESDE PDF (catalogoPdfParser.js)
 * ==============================================================================
 * Utiliza PDF.js directamente para extraer cada fragmento de texto con sus
 * coordenadas (x, y) por página, permitiendo:
 * 1. Reconstrucción fiel de filas y detección automática de páginas multi-columna.
 * 2. Filtrado inteligente de encabezados, títulos de manual/anexo, nombres de
 *    columnas y números de página repetidos entre páginas.
 * 3. Unión limpia de descripciones divididas en múltiples líneas.
 * 4. Clasificación jerárquica estricta por código (XXXXX-XXXX):
 *    - XX000-0000 -> Categoría General
 *    - *-0000 (distinto de XX000-0000) -> Subcategoría
 *    - Otros -> Categoría Específica / Ítem (hereda Subcategoría y Cat. General)
 * 5. Generación de reporte de diagnóstico y advertencias para vista previa editable.
 */

const pdfjsLib = require('pdf-parse/lib/pdf.js/v1.10.100/build/pdf.js');

// Desactivar worker externo en entorno Node/Serverless
if (pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = '';
}

// Normaliza guiones largos (–, —) a guion estándar (-) y colapsa espacios
function normalizarTexto(texto) {
  return String(texto || '')
    .replace(/[\u2012\u2013\u2014\u2015\u2212]/g, '-')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Patrón para detectar código al inicio o dentro de una fila: XXXXX-XXXX o XX-XXX-XXXX
const REGEX_CODIGO_INICIO = /^(?:(\d{2})\s*-\s*(\d{3})\s*-\s*(\d{4})|(\d{4,5})\s*-\s*(\d{4}))(?:\s+(.*))?$/;
const REGEX_CODIGO_EN_TEXTO = /(?:^|\s)(\d{2}\s*-\s*\d{3}\s*-\s*\d{4}|\d{4,5}\s*-\s*\d{4})(?:\s|$)/g;

// Patrones conocidos de encabezados institucionales, columnas de tabla y pies de página
const REGEX_RUIDO_INSTITUCIONAL = new RegExp(
  [
    '^p[aá]gina\\s+\\d+(\\s*(de|\\/)\\s*\\d+)?$',
    '^p[aá]g\\.?\\s*\\d+(\\s*(de|\\/)\\s*\\d+)?$',
    '^\\d+\\s*\\/\\s*\\d+$',
    '^\\d{1,4}$',
    '^rep[uú]blica\\s+bolivariana',
    '^ministerio\\s+del\\s+poder\\s+popular',
    '^superintendencia\\s+de\\s+bienes',
    '^sudebip$',
    '^anexo\\s+[a-z0-9\\-]+',
    '^manual\\s+de\\s+normas',
    '^cat[aá]logo\\s+(general\\s+)?de\\s+bienes',
    '^clasificador\\s+de\\s+bienes',
    '^(c[oó]digo|cod\\.?)\\s+(y\\s+)?(descripci[oó]n|denominaci[oó]n)',
    '^(categor[ií]a\\s+general|subcategor[ií]a|categor[ií]a\\s+espec[ií]fica|denominaci[oó]n|descripci[oó]n|c[oó]digo)$'
  ].join('|'),
  'i'
);

function normalizarCodigoCapturado(match) {
  if (match[1] && match[2] && match[3]) {
    return `${match[1]}${match[2]}-${match[3]}`;
  }
  return `${match[4]}-${match[5]}`;
}

/**
 * Agrupa fragmentos de texto en líneas visuales usando su coordenada Y (tolerancia ±3.5pt)
 * y los ordena de izquierda a derecha por su coordenada X.
 */
function agruparEnLineasPorCoordenadas(items) {
  if (!items || items.length === 0) return [];

  // Ordenar primero de arriba hacia abajo (Y descendente) y luego izquierda a derecha (X ascendente)
  const ordenados = [...items].sort((a, b) => {
    if (Math.abs(b.y - a.y) > 3.5) return b.y - a.y;
    return a.x - b.x;
  });

  const filas = [];
  for (const item of ordenados) {
    const ultimaFila = filas[filas.length - 1];
    if (ultimaFila && Math.abs(ultimaFila.y - item.y) <= 3.5) {
      ultimaFila.items.push(item);
    } else {
      filas.push({ y: item.y, items: [item] });
    }
  }

  return filas.map((fila) => {
    fila.items.sort((a, b) => a.x - b.x);
    let texto = '';
    let prevEnd = null;
    for (const part of fila.items) {
      const s = part.str;
      if (!s) continue;
      if (prevEnd !== null && (part.x - prevEnd) > 2.0 && !texto.endsWith(' ') && !s.startsWith(' ')) {
        texto += ' ';
      }
      texto += s;
      prevEnd = part.x + (part.w || (s.length * 4));
    }
    return {
      y: fila.y,
      texto: normalizarTexto(texto)
    };
  }).filter(f => f.texto.length > 0);
}

/**
 * Detecta si una página tiene diseño multi-columna (ej. dos listados lado a lado)
 * verificando si varias líneas tienen 2+ códigos XXXXX-XXXX en la misma banda Y.
 */
function reconstruirLineasDePagina(rawItems, pageWidth) {
  const filasIniciales = agruparEnLineasPorCoordenadas(rawItems);
  let filasConMultiCodigo = 0;

  for (const f of filasIniciales) {
    const matches = f.texto.match(REGEX_CODIGO_EN_TEXTO);
    if (matches && matches.length >= 2) {
      filasConMultiCodigo++;
    }
  }

  // Si hay 2 o más filas con múltiples códigos en la misma línea, dividir por la mitad X de la página
  if (filasConMultiCodigo >= 2 && pageWidth > 0) {
    const splitX = pageWidth / 2;
    const colIzq = rawItems.filter(it => it.x < splitX);
    const colDer = rawItems.filter(it => it.x >= splitX);
    return [
      ...agruparEnLineasPorCoordenadas(colIzq),
      ...agruparEnLineasPorCoordenadas(colDer)
    ];
  }

  return filasIniciales;
}

/**
 * Aplica las reglas jerárquicas por código (XXXXX-XXXX) y asigna padre activo:
 * - XX000-0000 -> Categoría General
 * - *-0000 (distinto de XX000-0000) -> Subcategoría
 * - Otro -> Categoría Específica / Ítem
 */
function asignarJerarquia(items) {
  const generalesPorPref2 = new Map();
  const subcatPorPref3 = new Map();
  const subcatPorPref4 = new Map();

  // Primera pasada: indexar generales y subcategorías
  for (const item of items) {
    const [izq = '', der = ''] = String(item.codigo || '').split('-');
    const esGeneral = der === '0000' && izq.endsWith('000');

    if (esGeneral) {
      item.nivel = 'general';
      item.tipo_etiqueta = 'Categoría General';
      item.codigo_padre = null;
      generalesPorPref2.set(izq.substring(0, 2), item);
    } else if (der === '0000') {
      item.nivel = 'subcategoria';
      item.tipo_etiqueta = 'Subcategoría';
      subcatPorPref3.set(izq.substring(0, 3), item);
      subcatPorPref4.set(izq.substring(0, 4), item);
    } else {
      item.nivel = 'subcategoria';
      item.tipo_etiqueta = 'Específica / Ítem';
    }
  }

  // Segunda pasada: resolver padres activos y nombres legibles para la vista previa
  let catGeneralActiva = null;
  let subcatActiva = null;

  for (const item of items) {
    const [izq = '', der = ''] = String(item.codigo || '').split('-');
    const pref2 = izq.substring(0, 2);
    const pref3 = izq.substring(0, 3);
    const pref4 = izq.substring(0, 4);

    if (item.nivel === 'general') {
      catGeneralActiva = item;
      subcatActiva = null;
      item.categoria_general_codigo = item.codigo;
      item.categoria_general_nombre = item.descripcion;
      item.subcategoria_codigo = null;
      item.subcategoria_nombre = null;
    } else if (der === '0000') {
      const catGen = generalesPorPref2.get(pref2) || catGeneralActiva;
      item.codigo_padre = catGen ? catGen.codigo : `${pref2}000-0000`;
      subcatActiva = item;
      item.categoria_general_codigo = item.codigo_padre;
      item.categoria_general_nombre = catGen ? catGen.descripcion : '';
      item.subcategoria_codigo = item.codigo;
      item.subcategoria_nombre = item.descripcion;
    } else {
      const subPadre =
        subcatPorPref4.get(pref4) ||
        subcatPorPref3.get(pref3) ||
        (subcatActiva && subcatActiva.codigo.startsWith(pref2) ? subcatActiva : null);
      const catGen = generalesPorPref2.get(pref2) || catGeneralActiva;

      item.codigo_padre = subPadre ? subPadre.codigo : (catGen ? catGen.codigo : `${pref2}000-0000`);
      item.categoria_general_codigo = catGen ? catGen.codigo : `${pref2}000-0000`;
      item.categoria_general_nombre = catGen ? catGen.descripcion : '';
      item.subcategoria_codigo = subPadre ? subPadre.codigo : null;
      item.subcategoria_nombre = subPadre ? subPadre.descripcion : '';
    }
  }

  return items;
}

/**
 * Extrae y valida el catálogo desde un Buffer PDF sin guardarlo todavía en BD.
 * Devuelve { items, diagnostico } listos para la vista previa editable.
 */
async function parsearCatalogoPdf(pdfBuffer) {
  if (!Buffer.isBuffer(pdfBuffer) || pdfBuffer.length < 5) {
    throw new Error('El archivo recibido no es un PDF válido.');
  }

  if (pdfBuffer.slice(0, 5).toString('ascii') !== '%PDF-') {
    throw new Error('El archivo adjunto no tiene una cabecera PDF válida (%PDF-).');
  }

  let pdfDoc;
  try {
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(pdfBuffer),
      verbosity: 0
    });
    pdfDoc = await loadingTask.promise;
  } catch (err) {
    throw new Error('No se pudo abrir el PDF. Verifique que no esté dañado o protegido con contraseña.');
  }

  const numPages = pdfDoc.numPages || 0;
  if (numPages === 0) {
    throw new Error('El PDF no contiene páginas.');
  }

  // 1. Extraer líneas por coordenadas (x, y) de todas las páginas
  const paginasLineas = [];
  const frecuenciaLineasSinCodigo = new Map();
  let totalLineasRaw = 0;

  for (let p = 1; p <= numPages; p++) {
    const page = await pdfDoc.getPage(p);
    const viewport = page.getViewport(1.0);
    const textContent = await page.getTextContent();

    const rawItems = (textContent.items || [])
      .map(it => ({
        str: it.str || '',
        x: it.transform ? it.transform[4] : 0,
        y: it.transform ? it.transform[5] : 0,
        w: it.width || 0
      }))
      .filter(it => it.str.trim().length > 0);

    const lineas = reconstruirLineasDePagina(rawItems, viewport.width);
    totalLineasRaw += lineas.length;
    paginasLineas.push({ pagina: p, lineas });

    // Contar en cuántas páginas distintas aparece cada línea sin código (para detectar cabeceras/pies repetidos)
    const vistasEnPagina = new Set();
    for (const l of lineas) {
      if (!REGEX_CODIGO_INICIO.test(l.texto)) {
        const key = l.texto.toUpperCase();
        if (!vistasEnPagina.has(key)) {
          vistasEnPagina.add(key);
          frecuenciaLineasSinCodigo.set(key, (frecuenciaLineasSinCodigo.get(key) || 0) + 1);
        }
      }
    }
  }

  // 2. Filtrar ruido/encabezados y construir pares (código, descripción)
  const itemsCrudos = [];
  const codigosVistos = new Map();
  const descartadasMuestra = [];
  let totalDescartadas = 0;
  let ultimoItem = null;

  for (const pag of paginasLineas) {
    for (const l of pag.lineas) {
      const txt = l.texto;
      const match = txt.match(REGEX_CODIGO_INICIO);

      if (match) {
        const codigo = normalizarCodigoCapturado(match);
        const descripcion = normalizarTexto(match[6] || '');
        const esDuplicado = codigosVistos.has(codigo);
        codigosVistos.set(codigo, (codigosVistos.get(codigo) || 0) + 1);

        const nuevo = {
          codigo,
          descripcion,
          pagina: pag.pagina,
          advertencia: esDuplicado
            ? 'Código duplicado en el PDF'
            : (descripcion.length < 3 ? 'Descripción vacía o muy corta' : null)
        };
        itemsCrudos.push(nuevo);
        ultimoItem = nuevo;
      } else {
        const upper = txt.toUpperCase();
        const esRepetidaEntrePaginas = numPages > 1 && (frecuenciaLineasSinCodigo.get(upper) || 0) >= 2;
        const esRuidoConocido = REGEX_RUIDO_INSTITUCIONAL.test(txt);

        if (esRepetidaEntrePaginas || esRuidoConocido) {
          totalDescartadas++;
          ultimoItem = null; // Corta continuación multilínea si cruza un encabezado/pie de página
          if (descartadasMuestra.length < 40 && !descartadasMuestra.includes(txt)) {
            descartadasMuestra.push(txt);
          }
        } else if (ultimoItem) {
          // Continuación de descripción en línea siguiente
          ultimoItem.descripcion = normalizarTexto(`${ultimoItem.descripcion} ${txt}`);
          if (ultimoItem.advertencia === 'Descripción vacía o muy corta' && ultimoItem.descripcion.length >= 3) {
            ultimoItem.advertencia = null;
          }
        } else {
          totalDescartadas++;
          if (descartadasMuestra.length < 40 && !descartadasMuestra.includes(txt)) {
            descartadasMuestra.push(txt);
          }
        }
      }
    }
    // Al cambiar de página, no concatenar texto suelto de la página siguiente a menos que no haya encabezado
    ultimoItem = null;
  }

  if (itemsCrudos.length === 0) {
    throw new Error(
      'No se encontraron códigos de clasificación válidos en el PDF (formato esperado: XXXXX-XXXX seguido de su descripción). Si el documento es una imagen escaneada, requiere OCR previo.'
    );
  }

  // 3. Depuración preventiva de lecturas dobles vacías o idénticas (ej. índice vs cuerpo)
  //    - Si un mismo código aparece con descripción válida y también con descripción vacía (< 3 chars),
  //      se descarta automáticamente la lectura vacía para no generar falsos duplicados.
  //    - Si un mismo código aparece dos veces con la MISMA descripción exacta, se conserva solo uno.
  //    - Si tiene descripciones DISTINTAS, se conservan ambos para que el usuario decida en la vista previa.
  const porCodigo = new Map();
  for (const it of itemsCrudos) {
    if (!porCodigo.has(it.codigo)) porCodigo.set(it.codigo, []);
    porCodigo.get(it.codigo).push(it);
  }

  const itemsDepurados = [];
  let autoDepurados = 0;

  for (const [, grupo] of porCodigo.entries()) {
    if (grupo.length === 1) {
      itemsDepurados.push(grupo[0]);
      continue;
    }

    const conTexto = grupo.filter(g => String(g.descripcion || '').trim().length >= 3);
    const pool = conTexto.length > 0 ? conTexto : grupo;
    autoDepurados += (grupo.length - pool.length);

    // Deduplicar descripciones idénticas dentro del mismo código
    const vistosDesc = new Set();
    const unicos = [];
    for (const g of pool) {
      const descKey = String(g.descripcion || '').trim().toUpperCase();
      if (!vistosDesc.has(descKey)) {
        vistosDesc.add(descKey);
        unicos.push(g);
      } else {
        autoDepurados++;
      }
    }

    for (const u of unicos) {
      u.advertencia = unicos.length > 1
        ? 'Código duplicado en el PDF'
        : (String(u.descripcion || '').trim().length < 3 ? 'Descripción vacía o muy corta' : null);
      itemsDepurados.push(u);
    }
  }

  // Conservar orden original de aparición (por página y orden de lectura)
  const items = asignarJerarquia(itemsDepurados);
  const advertenciasCount = items.filter(i => Boolean(i.advertencia)).length;

  return {
    items,
    diagnostico: {
      paginas_procesadas: numPages,
      lineas_totales: totalLineasRaw,
      registros_detectados: items.length,
      lineas_descartadas: totalDescartadas,
      auto_depurados: autoDepurados,
      advertencias: advertenciasCount,
      muestra_descartadas: descartadasMuestra
    }
  };
}

module.exports = {
  parsearCatalogoPdf,
  asignarJerarquia
};
