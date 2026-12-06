/**
 * ==============================================================================
 * SERVICIO DE PARSEO DE CATÁLOGO DE BIENES DESDE PDF (catalogoPdfParser.js)
 * ==============================================================================
 * Extrae el catálogo respetando la estructura real del PDF institucional:
 *
 * 1. PÁGINA 1 (Índice / Cuadro de Categoría General y Sub-categoría):
 *    - Registra las Categorías Generales (XX000-0000) y Sub-categorías (XXXXX-0000).
 *    - Soporta tanto tabla de 4 columnas (Cat. General | Desc | Subcat | Desc)
 *      como listado estándar.
 *
 * 2. PÁGINAS 2 EN ADELANTE (Categorías Específicas de Bien Mueble):
 *    - Separa estrictamente por coordenada X la columna izquierda (contexto de
 *      Subcategoría/General) de la columna derecha (Categoría Específica XXXXX-YYYY).
 *    - NO duplica ni vuelve a crear registros XXXXX-0000 si ya existen; los usa
 *      únicamente como contexto padre para las categorías específicas debajo.
 *    - Cada Categoría Específica toma su descripción exclusivamente de su columna.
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
const REGEX_CODIGO_TITULO = /\((\d{4,5}\s*-\s*\d{4})\)/;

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
    '^categor[ií]a\\s+general\\s*:',
    '^sub[-\\s]?categor[ií]a\\s*:',
    '^(c[oó]digo|cod\\.?)\\s+(y\\s+)?(descripci[oó]n|denominaci[oó]n)',
    '^(categor[ií]a\\s+general|sub[-\\s]?categor[ií]a|categor[ií]a\\s+espec[ií]fica|denominaci[oó]n|descripci[oó]n|c[oó]digo)(\\s+de\\s+bien\\s+mueble)?$'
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
 * Agrupa fragmentos de texto en líneas visuales por coordenada Y (±3.5pt)
 * ordenando de arriba a abajo y de izquierda a derecha.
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
 * Detecta la coordenada X que separa el bloque izquierdo (Cat. General / Subcategoría)
 * del bloque derecho en una página.
 */
function detectarSeparadorColumnasEnPagina1(itemsPag1) {
  const xGen = [];
  const xSub = [];
  for (const it of itemsPag1) {
    const m = normalizarTexto(it.str).match(REGEX_CODIGO_TOKEN);
    if (!m) continue;
    const cod = normalizarCodigoCapturado(m);
    const [izq = '', der = ''] = cod.split('-');
    if (der === '0000' && izq.endsWith('000')) {
      xGen.push(it.x);
    } else if (der === '0000') {
      xSub.push(it.x);
    }
  }
  if (xGen.length === 0 || xSub.length === 0) return null;
  xGen.sort((a, b) => a - b);
  xSub.sort((a, b) => a - b);
  const medGen = xGen[Math.floor(xGen.length / 2)];
  const minSub = xSub[0];
  return (minSub - medGen) >= 80 ? (minSub - 8) : null;
}

/**
 * Detecta la coordenada X donde inicia la columna de Categoría Específica (XXXXX-YYYY)
 * a partir de las páginas 2 en adelante.
 */
function detectarColumnaEspecificaX(paginasRestantes) {
  const xEsp = [];
  for (const pag of paginasRestantes) {
    for (const it of pag.items) {
      const m = normalizarTexto(it.str).match(REGEX_CODIGO_TOKEN);
      if (!m) continue;
      const cod = normalizarCodigoCapturado(m);
      if (!cod.endsWith('-0000')) {
        xEsp.push(it.x);
      }
    }
  }
  if (xEsp.length === 0) return null;
  xEsp.sort((a, b) => a - b);
  // Usar el mínimo real con margen de -4pt para no excluir páginas con margen ligeramente distinto
  return xEsp[0] - 4;
}

/**
 * Aplica jerarquía por código (XXXXX-XXXX) y resuelve padres y nombres para vista previa.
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
 * Procesa las páginas usando la estructura de 2 fases:
 * - Página 1: Índice de Categorías Generales y Sub-categorías
 * - Páginas 2+: Extracción de Categorías Específicas (sin duplicar XXXXX-0000)
 */
function procesarEstructuraPorFases(paginasRawItems) {
  const numPages = paginasRawItems.length;
  const descartadasMuestra = [];
  let totalDescartadas = 0;
  let totalLineasRaw = 0;
  let autoDepurados = 0;

  const maestroPorCodigo = new Map();
  const listaEspecificas = [];

  const registrarDescarte = (txt) => {
    totalDescartadas++;
    if (descartadasMuestra.length < 40 && !descartadasMuestra.includes(txt)) {
      descartadasMuestra.push(txt);
    }
  };

  // Calcular frecuencia de líneas sin código entre páginas 2+ para filtrar cabeceras/pies repetidos
  const colEspX = numPages > 1 ? detectarColumnaEspecificaX(paginasRawItems.slice(1)) : null;
  const frecuenciaLineas = new Map();
  for (let i = 0; i < paginasRawItems.length; i++) {
    const pag = paginasRawItems[i];
    const lineas = (i > 0 && colEspX !== null)
      ? [
          ...agruparEnLineasPorCoordenadas(pag.items.filter(it => it.x < colEspX)),
          ...agruparEnLineasPorCoordenadas(pag.items.filter(it => it.x >= colEspX))
        ]
      : agruparEnLineasPorCoordenadas(pag.items);

    const vistas = new Set();
    for (const l of lineas) {
      if (!REGEX_CODIGO_INICIO.test(l.texto)) {
        const key = l.texto.toUpperCase();
        if (!vistas.has(key)) {
          vistas.add(key);
          frecuenciaLineas.set(key, (frecuenciaLineas.get(key) || 0) + 1);
        }
      }
    }
  }

  const esRuido = (txt) => {
    const upper = txt.toUpperCase();
    const repetida = numPages > 1 && (frecuenciaLineas.get(upper) || 0) >= 2;
    return repetida || REGEX_RUIDO_INSTITUCIONAL.test(txt);
  };

  // --------------------------------------------------------------------------
  // FASE 1: PÁGINA 1 (Categoría General y Sub-categoría)
  // --------------------------------------------------------------------------
  const pag1 = paginasRawItems[0];
  if (pag1) {
    const splitPag1X = detectarSeparadorColumnasEnPagina1(pag1.items);
    const bloquesPag1 = splitPag1X !== null
      ? [
          agruparEnLineasPorCoordenadas(pag1.items.filter(it => it.x < splitPag1X)),
          agruparEnLineasPorCoordenadas(pag1.items.filter(it => it.x >= splitPag1X))
        ]
      : [agruparEnLineasPorCoordenadas(pag1.items)];

    for (const lineas of bloquesPag1) {
      totalLineasRaw += lineas.length;
      let ultimoP1 = null;
      for (const l of lineas) {
        const m = l.texto.match(REGEX_CODIGO_INICIO);
        if (m) {
          const codigo = normalizarCodigoCapturado(m);
          const descripcion = normalizarTexto(m[6] || '');
          if (maestroPorCodigo.has(codigo)) {
            const ex = maestroPorCodigo.get(codigo);
            if (descripcion.length > ex.descripcion.length) ex.descripcion = descripcion;
            ultimoP1 = ex;
            autoDepurados++;
          } else {
            const nuevo = { codigo, descripcion, pagina: 1, advertencia: null };
            maestroPorCodigo.set(codigo, nuevo);
            ultimoP1 = nuevo;
          }
        } else if (esRuido(l.texto)) {
          registrarDescarte(l.texto);
          ultimoP1 = null;
        } else if (ultimoP1) {
          ultimoP1.descripcion = normalizarTexto(`${ultimoP1.descripcion} ${l.texto}`);
        } else {
          registrarDescarte(l.texto);
        }
      }
    }
  }

  // --------------------------------------------------------------------------
  // FASE 2: PÁGINAS 2 EN ADELANTE (Priorizar Categoría Específica)
  // --------------------------------------------------------------------------
  for (let pIdx = 1; pIdx < paginasRawItems.length; pIdx++) {
    const pag = paginasRawItems[pIdx];

    const colEspXPagina = detectarColumnaEspecificaX([pag]) ?? colEspX;
    if (colEspXPagina !== null) {
      const rawIzq = pag.items.filter(it => it.x < colEspXPagina);
      const rawDer = pag.items.filter(it => it.x >= colEspXPagina);

      const lineasIzq = agruparEnLineasPorCoordenadas(rawIzq);
      const lineasDer = agruparEnLineasPorCoordenadas(rawDer);
      totalLineasRaw += lineasIzq.length + lineasDer.length;

      // Lado izquierdo: solo registra XXXXX-0000 si NO existía ya en Página 1 (nunca duplica)
      let ultimoIzq = null;
      for (const l of lineasIzq) {
        const m = l.texto.match(REGEX_CODIGO_INICIO);
        if (m) {
          const codigo = normalizarCodigoCapturado(m);
          let restoTexto = m[6] || '';
          // Si pdf.js fusionó la columna izquierda y derecha en un mismo ítem de texto, separar el código específico derecho
          const matchEmbebido = restoTexto.match(/^(.*?)\s+(\d{5})\s*[-–—]\s*(\d{4})\s*(.*)$/);
          if (matchEmbebido) {
            restoTexto = matchEmbebido[1] || '';
            const codDer = `${matchEmbebido[2]}-${matchEmbebido[3]}`;
            const descDer = normalizarTexto(matchEmbebido[4] || '');
            if (!codDer.endsWith('-0000')) {
              listaEspecificas.push({ codigo: codDer, descripcion: descDer, pagina: pag.pagina, advertencia: null });
            }
          }
          const descripcion = normalizarTexto(restoTexto);
          if (maestroPorCodigo.has(codigo)) {
            // Ya existe desde Página 1 (o página anterior): solo usar como contexto, NO duplicar
            ultimoIzq = null;
            autoDepurados++;
          } else if (codigo.endsWith('-0000')) {
            const nuevo = { codigo, descripcion, pagina: pag.pagina, advertencia: null };
            maestroPorCodigo.set(codigo, nuevo);
            ultimoIzq = nuevo;
          } else {
            // Si un código específico cayó en la columna izquierda, no descartarlo silenciosamente
            const esp = { codigo, descripcion, pagina: pag.pagina, advertencia: null };
            listaEspecificas.push(esp);
            ultimoIzq = null;
          }
        } else if (esRuido(l.texto)) {
          registrarDescarte(l.texto);
          ultimoIzq = null;
        } else if (ultimoIzq) {
          ultimoIzq.descripcion = normalizarTexto(`${ultimoIzq.descripcion} ${l.texto}`);
        } else {
          registrarDescarte(l.texto);
        }
      }

      // Lado derecho: extraer EXCLUSIVAMENTE las Categorías Específicas (XXXXX-YYYY)
      let ultimoDer = null;
      for (const l of lineasDer) {
        const m = l.texto.match(REGEX_CODIGO_INICIO);
        if (m) {
          const codigo = normalizarCodigoCapturado(m);
          const descripcion = normalizarTexto(m[6] || '');

          if (codigo.endsWith('-0000')) {
            // Si un encabezado de subcategoría/general cayó en X >= colEspX, NO crear registro duplicado
            if (!maestroPorCodigo.has(codigo)) {
              maestroPorCodigo.set(codigo, { codigo, descripcion, pagina: pag.pagina, advertencia: null });
            } else {
              autoDepurados++;
            }
            ultimoDer = null;
            continue;
          }

          const esp = { codigo, descripcion, pagina: pag.pagina, advertencia: null };
          listaEspecificas.push(esp);
          ultimoDer = esp;
        } else if (esRuido(l.texto)) {
          registrarDescarte(l.texto);
          ultimoDer = null;
        } else if (ultimoDer) {
          // Continuación multilínea dentro de la columna de Categoría Específica
          ultimoDer.descripcion = normalizarTexto(`${ultimoDer.descripcion} ${l.texto}`);
        } else {
          registrarDescarte(l.texto);
        }
      }
    } else {
      // Fallback si las páginas 2+ no tienen separación clara por X
      const lineas = agruparEnLineasPorCoordenadas(pag.items);
      totalLineasRaw += lineas.length;
      let ultimo = null;
      for (const l of lineas) {
        const m = l.texto.match(REGEX_CODIGO_INICIO);
        if (m) {
          const codigo = normalizarCodigoCapturado(m);
          const descripcion = normalizarTexto(m[6] || '');
          if (codigo.endsWith('-0000')) {
            if (!maestroPorCodigo.has(codigo)) {
              const nuevo = { codigo, descripcion, pagina: pag.pagina, advertencia: null };
              maestroPorCodigo.set(codigo, nuevo);
              ultimo = nuevo;
            } else {
              autoDepurados++;
              ultimo = null;
            }
          } else {
            const esp = { codigo, descripcion, pagina: pag.pagina, advertencia: null };
            listaEspecificas.push(esp);
            ultimo = esp;
          }
        } else if (esRuido(l.texto)) {
          registrarDescarte(l.texto);
          ultimo = null;
        } else if (ultimo) {
          ultimo.descripcion = normalizarTexto(`${ultimo.descripcion} ${l.texto}`);
        } else {
          registrarDescarte(l.texto);
        }
      }
    }
  }

  return {
    itemsCrudos: [...Array.from(maestroPorCodigo.values()), ...listaEspecificas],
    colEspX,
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
    const textContent = await page.getTextContent();

    const rawItems = (textContent.items || [])
      .map(it => ({
        str: it.str || '',
        x: it.transform ? it.transform[4] : 0,
        y: it.transform ? it.transform[5] : 0,
        w: it.width || 0
      }))
      .filter(it => it.str.trim().length > 0);

    paginasRawItems.push({ pagina: p, items: rawItems });
  }

  const resultado = procesarEstructuraPorFases(paginasRawItems);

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

  itemsDepurados.sort((a, b) => a.codigo.localeCompare(b.codigo));

  const items = asignarJerarquia(itemsDepurados);
  const advertenciasCount = items.filter(i => Boolean(i.advertencia)).length;

  return {
    items,
    diagnostico: {
      paginas_procesadas: numPages,
      modo_columnas: resultado.colEspX !== null ? 'Índice Pág. 1 + Específicas por X (Págs. 2+)' : 'Listado estándar',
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
  procesarEstructuraPorFases
};
