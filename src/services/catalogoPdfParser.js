/**
 * ==============================================================================
 * SERVICIO DE PARSEO DE CATÁLOGO DE BIENES DESDE PDF (catalogoPdfParser.js)
 * ==============================================================================
 * Utiliza PDF.js para extraer cada fragmento de texto con sus coordenadas (x, y)
 * y reconstruir fielmente tablas institucionales de 4 columnas:
 *   - Columna 1: Código de Subcategoría / General (XXXXX-0000)
 *   - Columna 2: Descripción de Subcategoría / General (con soporte rowspan y multilínea)
 *   - Columna 3: Código de Categoría Específica (XXXXX-YYYY)
 *   - Columna 4: Descripción de Categoría Específica (multilínea dentro de su columna)
 *
 * Reglas clave:
 * - Nunca mezcla texto de Columna 4 (derecha) con Columna 2 (izquierda).
 * - Propaga celdas combinadas (rowspan) de subcategorías sin duplicarlas cuando
 *   abarcan múltiples filas o continúan en páginas siguientes.
 * - Incluye fallback automático para PDFs de 2 columnas (Código | Descripción).
 */

const pdfjsLib = require('pdf-parse/lib/pdf.js/v1.10.100/build/pdf.js');

if (pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = '';
}

function normalizarTexto(texto) {
  return String(texto || '')
    .replace(/[\u2012\u2013\u2014\u2015\u2212]/g, '-')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const REGEX_CODIGO_TOKEN = /^(?:(\d{2})\s*-\s*(\d{3})\s*-\s*(\d{4})|(\d{4,5})\s*-\s*(\d{4}))$/;
const REGEX_CODIGO_INICIO = /^(?:(\d{2})\s*-\s*(\d{3})\s*-\s*(\d{4})|(\d{4,5})\s*-\s*(\d{4}))(?:\s+(.*))?$/;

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
 * Agrupa fragmentos de texto (dentro de una misma banda X/columna) en líneas por Y (±3.5pt).
 */
function agruparEnLineasPorCoordenadas(items) {
  if (!items || items.length === 0) return [];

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
      x: fila.items[0] ? fila.items[0].x : 0,
      texto: normalizarTexto(texto)
    };
  }).filter(f => f.texto.length > 0);
}

/**
 * Detecta la coordenada X que separa el bloque izquierdo (Col 1 + Col 2: Subcategorías)
 * del bloque derecho (Col 3 + Col 4: Categorías Específicas) en tablas de 4 columnas.
 * Retorna null si el PDF no tiene estructura de 4 columnas.
 */
function detectarSeparador4Columnas(paginasRawItems) {
  const xSubcat = [];
  const xEspecifica = [];

  for (const pag of paginasRawItems) {
    for (const it of pag.items) {
      const txt = normalizarTexto(it.str);
      const m = txt.match(REGEX_CODIGO_TOKEN);
      if (!m) continue;
      const cod = normalizarCodigoCapturado(m);
      if (cod.endsWith('-0000')) {
        xSubcat.push(it.x);
      } else {
        xEspecifica.push(it.x);
      }
    }
  }

  if (xSubcat.length === 0 || xEspecifica.length === 0) {
    return null;
  }

  xSubcat.sort((a, b) => a - b);
  xEspecifica.sort((a, b) => a - b);

  const medSub = xSubcat[Math.floor(xSubcat.length / 2)];
  const minEsp = xEspecifica[Math.floor(xEspecifica.length * 0.1)];

  // Si los códigos específicos están claramente a la derecha de los códigos -0000 (>= 80pt)
  if ((minEsp - medSub) >= 80) {
    return minEsp - 8;
  }
  return null;
}

/**
 * Aplica la jerarquía por código (XXXXX-XXXX):
 * - XX000-0000 -> Categoría General
 * - *-0000 (distinto de XX000-0000) -> Subcategoría
 * - Otro -> Categoría Específica / Ítem
 */
function asignarJerarquia(items) {
  const generalesPorPref2 = new Map();
  const subcatPorPref3 = new Map();
  const subcatPorPref4 = new Map();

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
 * Procesa una lista de páginas cuando se detecta tabla de 4 columnas (Col 1+2 | Col 3+4).
 * Cada lado se reconstruye independientemente para evitar mezclar descripciones entre columnas.
 */
function procesarTabla4Columnas(paginasRawItems, splitMidX, frecuenciaLineas, numPages) {
  const descartadasMuestra = [];
  let totalDescartadas = 0;
  let totalLineasRaw = 0;
  let autoDepurados = 0;

  const registrosOrdenados = [];
  const subcatsPorCodigo = new Map();
  let ultimoIzq = null;
  let ultimoDer = null;

  const esLineaRuido = (txt) => {
    const upper = txt.toUpperCase();
    const repetida = numPages > 1 && (frecuenciaLineas.get(upper) || 0) >= 2;
    return repetida || REGEX_RUIDO_INSTITUCIONAL.test(txt);
  };

  const registrarDescarte = (txt) => {
    totalDescartadas++;
    if (descartadasMuestra.length < 40 && !descartadasMuestra.includes(txt)) {
      descartadasMuestra.push(txt);
    }
  };

  for (const pag of paginasRawItems) {
    const rawIzq = pag.items.filter(it => it.x < splitMidX);
    const rawDer = pag.items.filter(it => it.x >= splitMidX);

    const lineasIzq = agruparEnLineasPorCoordenadas(rawIzq);
    const lineasDer = agruparEnLineasPorCoordenadas(rawDer);
    totalLineasRaw += lineasIzq.length + lineasDer.length;

    // 1. Procesar bloque IZQUIERDO (Col 1: Código Subcat/General + Col 2: Descripción)
    let huerfanoCol2 = [];
    for (const l of lineasIzq) {
      const m = l.texto.match(REGEX_CODIGO_INICIO);
      if (m) {
        const codigo = normalizarCodigoCapturado(m);
        let descripcion = normalizarTexto(m[6] || '');
        if (huerfanoCol2.length > 0 && !descripcion) {
          descripcion = normalizarTexto(huerfanoCol2.join(' '));
          huerfanoCol2 = [];
        }

        if (subcatsPorCodigo.has(codigo)) {
          // Rowspan continuado en otra página o bloque: reutilizar sin duplicar
          const existente = subcatsPorCodigo.get(codigo);
          if (descripcion && (!existente.descripcion || descripcion.length > existente.descripcion.length)) {
            existente.descripcion = descripcion;
          }
          ultimoIzq = existente;
          autoDepurados++;
        } else {
          const nuevo = { codigo, descripcion, pagina: pag.pagina, y: l.y, advertencia: null };
          subcatsPorCodigo.set(codigo, nuevo);
          registrosOrdenados.push(nuevo);
          ultimoIzq = nuevo;
        }
      } else if (esLineaRuido(l.texto)) {
        registrarDescarte(l.texto);
        ultimoIzq = null;
      } else if (ultimoIzq) {
        // Continuación de descripción dentro de Columna 2 (nunca invade Columna 4)
        ultimoIzq.descripcion = normalizarTexto(`${ultimoIzq.descripcion} ${l.texto}`);
      } else {
        huerfanoCol2.push(l.texto);
      }
    }

    // 2. Procesar bloque DERECHO (Col 3: Código Específica + Col 4: Descripción)
    ultimoDer = null;
    for (const l of lineasDer) {
      const m = l.texto.match(REGEX_CODIGO_INICIO);
      if (m) {
        const codigo = normalizarCodigoCapturado(m);
        const descripcion = normalizarTexto(m[6] || '');
        const nuevo = { codigo, descripcion, pagina: pag.pagina, y: l.y, advertencia: null };
        registrosOrdenados.push(nuevo);
        ultimoDer = nuevo;
      } else if (esLineaRuido(l.texto)) {
        registrarDescarte(l.texto);
        ultimoDer = null;
      } else if (ultimoDer) {
        // Continuación de descripción dentro de Columna 4 (nunca invade Columna 2)
        ultimoDer.descripcion = normalizarTexto(`${ultimoDer.descripcion} ${l.texto}`);
      } else {
        registrarDescarte(l.texto);
      }
    }

    // Al cambiar de página, resetear continuación activa derecha para evitar cruces entre páginas
    ultimoDer = null;
  }

  return {
    itemsCrudos: registrosOrdenados,
    totalLineasRaw,
    totalDescartadas,
    autoDepurados,
    descartadasMuestra
  };
}

/**
 * Extrae y valida el catálogo desde un Buffer PDF sin guardarlo todavía en BD.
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

  const paginasRawItems = [];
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

    paginasRawItems.push({ pagina: p, width: viewport.width, items: rawItems });
  }

  const splitMidX = detectarSeparador4Columnas(paginasRawItems);

  // Contar líneas sin código repetidas entre páginas para detectar encabezados/pies
  const frecuenciaLineas = new Map();
  for (const pag of paginasRawItems) {
    const segmentos = splitMidX
      ? [
          ...agruparEnLineasPorCoordenadas(pag.items.filter(i => i.x < splitMidX)),
          ...agruparEnLineasPorCoordenadas(pag.items.filter(i => i.x >= splitMidX))
        ]
      : agruparEnLineasPorCoordenadas(pag.items);

    const vistas = new Set();
    for (const l of segmentos) {
      if (!REGEX_CODIGO_INICIO.test(l.texto)) {
        const key = l.texto.toUpperCase();
        if (!vistas.has(key)) {
          vistas.add(key);
          frecuenciaLineas.set(key, (frecuenciaLineas.get(key) || 0) + 1);
        }
      }
    }
  }

  let resultado;
  if (splitMidX !== null) {
    resultado = procesarTabla4Columnas(paginasRawItems, splitMidX, frecuenciaLineas, numPages);
  } else {
    // Fallback para PDFs de 2 columnas (Código | Descripción)
    const itemsCrudos = [];
    const descartadasMuestra = [];
    let totalDescartadas = 0;
    let totalLineasRaw = 0;
    let ultimoItem = null;

    for (const pag of paginasRawItems) {
      const lineas = agruparEnLineasPorCoordenadas(pag.items);
      totalLineasRaw += lineas.length;
      for (const l of lineas) {
        const m = l.texto.match(REGEX_CODIGO_INICIO);
        if (m) {
          const nuevo = {
            codigo: normalizarCodigoCapturado(m),
            descripcion: normalizarTexto(m[6] || ''),
            pagina: pag.pagina,
            advertencia: null
          };
          itemsCrudos.push(nuevo);
          ultimoItem = nuevo;
        } else {
          const upper = l.texto.toUpperCase();
          const repetida = numPages > 1 && (frecuenciaLineas.get(upper) || 0) >= 2;
          if (repetida || REGEX_RUIDO_INSTITUCIONAL.test(l.texto)) {
            totalDescartadas++;
            ultimoItem = null;
            if (descartadasMuestra.length < 40 && !descartadasMuestra.includes(l.texto)) {
              descartadasMuestra.push(l.texto);
            }
          } else if (ultimoItem) {
            ultimoItem.descripcion = normalizarTexto(`${ultimoItem.descripcion} ${l.texto}`);
          } else {
            totalDescartadas++;
          }
        }
      }
      ultimoItem = null;
    }

    resultado = {
      itemsCrudos,
      totalLineasRaw,
      totalDescartadas,
      autoDepurados: 0,
      descartadasMuestra
    };
  }

  if (resultado.itemsCrudos.length === 0) {
    throw new Error(
      'No se encontraron códigos de clasificación válidos en el PDF (formato esperado: XXXXX-XXXX seguido de su descripción).'
    );
  }

  // Depuración final de duplicados vacíos o idénticos, conservando solo conflictos reales
  const porCodigo = new Map();
  for (const it of resultado.itemsCrudos) {
    if (!porCodigo.has(it.codigo)) porCodigo.set(it.codigo, []);
    porCodigo.get(it.codigo).push(it);
  }

  const itemsDepurados = [];
  let autoDepurados = resultado.autoDepurados || 0;

  for (const [, grupo] of porCodigo.entries()) {
    if (grupo.length === 1) {
      const u = grupo[0];
      u.advertencia = String(u.descripcion || '').trim().length < 2 ? 'Sin descripción' : null;
      itemsDepurados.push(u);
      continue;
    }

    const conTexto = grupo.filter(g => String(g.descripcion || '').trim().length >= 3);
    const pool = conTexto.length > 0 ? conTexto : grupo;
    autoDepurados += (grupo.length - pool.length);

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
        ? 'Código duplicado'
        : (String(u.descripcion || '').trim().length < 2 ? 'Sin descripción' : null);
      itemsDepurados.push(u);
    }
  }

  // Ordenar por código para presentar la jerarquía limpia (General -> Subcategoría -> Específica)
  itemsDepurados.sort((a, b) => a.codigo.localeCompare(b.codigo));

  const items = asignarJerarquia(itemsDepurados);
  const advertenciasCount = items.filter(i => Boolean(i.advertencia)).length;

  return {
    items,
    diagnostico: {
      paginas_procesadas: numPages,
      modo_columnas: splitMidX !== null ? 'Tabla 4 columnas (X/Y)' : 'Listado estándar',
      lineas_totales: resultado.totalLineasRaw,
      registros_detectados: items.length,
      lineas_descartadas: resultado.totalDescartadas,
      auto_depurados: autoDepurados,
      advertencias: advertenciasCount,
      muestra_descartadas: resultado.descartadasMuestra
    }
  };
}

module.exports = {
  parsearCatalogoPdf,
  asignarJerarquia,
  detectarSeparador4Columnas,
  procesarTabla4Columnas
};
