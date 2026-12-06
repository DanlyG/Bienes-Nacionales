/**
 * ==============================================================================
 * CONTROLADOR DE ESTADÍSTICAS Y DASHBOARD (statsController.js)
 * ==============================================================================
 * Calcula las métricas clave para el panel principal:
 * 1. Métricas globales: Total activos, OPERATIVOS e INOPERATIVOS (excluye DESINCORPORADO).
 * 2. Desglose por categorías SUDEBIP con soporte para subcategorías (ej. 20000-0000).
 * 3. Tarjetas dinámicas por Área (UNIDAD DE TRABAJO) para la interacción en dos toques
 *    (1er toque: resumen y desglose del área; 2do toque: filtro de bienes en esa área).
 */

const { db } = require('../../database/db');

/**
 * Obtener métricas consolidadas del Dashboard
 */
async function obtenerResumenDashboard(req, res) {
  try {
    // 1. Conteo global de bienes activos
    const globales = await db.get(`
      SELECT
        COUNT(*) as total_activos,
        SUM(CASE WHEN estado = 'OPERATIVO' THEN 1 ELSE 0 END) as total_operativos,
        SUM(CASE WHEN estado = 'INOPERATIVO' THEN 1 ELSE 0 END) as total_inoperativos,
        SUM(CASE WHEN inconsistencias IS NOT NULL AND inconsistencias != '' AND inconsistencias != '[]' THEN 1 ELSE 0 END) as total_inconsistencias
      FROM bienes
      WHERE estado != 'DESINCORPORADO'
    `);

    // 2. Conteo por Categoría General de Clasificación
    const categoriasGeneral = await db.query(`
      SELECT
        COALESCE(cs.descripcion, b.categoria_general, 'Otras Categorías') as categoria_nombre,
        COALESCE(cs.codigo, 'OTRAS') as codigo_general,
        COUNT(*) as total_bienes,
        SUM(CASE WHEN b.estado = 'OPERATIVO' THEN 1 ELSE 0 END) as operativos,
        SUM(CASE WHEN b.estado = 'INOPERATIVO' THEN 1 ELSE 0 END) as inoperativos
      FROM bienes b
      LEFT JOIN catalogo_sudebip cs ON (
        b.clasificacion_sudebip = cs.codigo OR
        (SUBSTR(b.clasificacion_sudebip, 1, 2) = SUBSTR(cs.codigo, 1, 2) AND cs.nivel = 'general')
      ) AND cs.nivel = 'general'
      WHERE b.estado != 'DESINCORPORADO'
      GROUP BY categoria_nombre, codigo_general
      ORDER BY total_bienes DESC
    `);

    // 3. Subcategorías específicas por niveles / capas
    const subcategorias = await db.query(`
      SELECT
        b.clasificacion_sudebip as codigo,
        COALESCE(cs.descripcion, b.subcategoria, b.clasificacion_sudebip) as subcat_desc,
        COALESCE(cs.codigo_padre, SUBSTR(b.clasificacion_sudebip, 1, 2) || '000-0000') as codigo_padre,
        COUNT(*) as total_bienes,
        SUM(CASE WHEN b.estado = 'OPERATIVO' THEN 1 ELSE 0 END) as operativos,
        SUM(CASE WHEN b.estado = 'INOPERATIVO' THEN 1 ELSE 0 END) as inoperativos
      FROM bienes b
      LEFT JOIN catalogo_sudebip cs ON b.clasificacion_sudebip = cs.codigo
      WHERE b.estado != 'DESINCORPORADO'
      GROUP BY b.clasificacion_sudebip, cs.descripcion, b.subcategoria, cs.codigo_padre
      ORDER BY total_bienes DESC
    `);

    // 4. Agrupación dinámica por Área / UNIDAD DE TRABAJO (para interacción de dos toques)
    const areas = await db.query(`
      SELECT
        b.unidad_trabajo as area,
        COUNT(*) as total_bienes,
        SUM(CASE WHEN b.estado = 'OPERATIVO' THEN 1 ELSE 0 END) as operativos,
        SUM(CASE WHEN b.estado = 'INOPERATIVO' THEN 1 ELSE 0 END) as inoperativos,
        STRING_AGG(DISTINCT b.clasificacion_sudebip, ',') as codigos_presentes
      FROM bienes b
      WHERE b.estado != 'DESINCORPORADO'
      GROUP BY b.unidad_trabajo
      ORDER BY total_bienes DESC
    `);

    return res.json({
      metricas: {
        total_activos: globales.total_activos || 0,
        total_operativos: globales.total_operativos || 0,
        total_inoperativos: globales.total_inoperativos || 0,
        total_inconsistencias: globales.total_inconsistencias || 0
      },
      categorias_general: categoriasGeneral,
      subcategorias: subcategorias.map(s => ({
        codigo: s.codigo,
        descripcion: s.subcat_desc,
        codigo_padre: s.codigo_padre,
        total_bienes: s.total_bienes,
        operativos: s.operativos,
        inoperativos: s.inoperativos
      })),
      areas: areas
    });
  } catch (error) {
    console.error('Error al obtener métricas del dashboard:', error);
    return res.status(500).json({ error: error.message });
  }
}

module.exports = {
  obtenerResumenDashboard
};
