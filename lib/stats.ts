import { createClient } from '@/lib/supabase/client';
import { isFechaLimiteVencida } from '@/lib/dates';

export interface MunicipalStats {
  postulantes: {
    total: number;
    residentesFunes: number;
    otrasLocalidades: number;
    porcentajeFunes: number;
  };
  ofertas: {
    total: number;
    publicadas: number;
    vencidas: number;
    pendientesRevision: number;
    borradores: number;
    finalizadas: number;
    dadasDeBaja: number;
  };
  intermediacion: {
    totalPostulaciones: number;
    postuladasNuevas: number;
    enRevision: number;
    preseleccionados: number;
    entrevistasRegistradas: number;
    presentadosAEmpresa: number;
    rechazadosPorEmpresa: number;
    contratados: number;
    retiradosPorPostulante: number;
  };
  capacitacion: {
    totalCursos: number;
    cursosActivos: number;
    postulantesDerivadosACursos: number;
  };
  empresas: {
    total: number;
    aprobadas: number;
    pendientes: number;
    rechazadas: number;
  };
}

export interface RubroDistributionStat {
  rubroId: number;
  nombreRubro: string;
  totalOfertas: number;
  totalContratados: number;
}

/**
 * Obtiene las estadísticas cuantitativas consolidadas para la Oficina de Empleo de Funes
 */
export async function getMunicipalStats(): Promise<MunicipalStats> {
  const supabase = createClient();

  const emptyStats: MunicipalStats = {
    postulantes: { total: 0, residentesFunes: 0, otrasLocalidades: 0, porcentajeFunes: 0 },
    ofertas: { total: 0, publicadas: 0, vencidas: 0, pendientesRevision: 0, borradores: 0, finalizadas: 0, dadasDeBaja: 0 },
    intermediacion: {
      totalPostulaciones: 0,
      postuladasNuevas: 0,
      enRevision: 0,
      preseleccionados: 0,
      entrevistasRegistradas: 0,
      presentadosAEmpresa: 0,
      rechazadosPorEmpresa: 0,
      contratados: 0,
      retiradosPorPostulante: 0,
    },
    capacitacion: { totalCursos: 0, cursosActivos: 0, postulantesDerivadosACursos: 0 },
    empresas: { total: 0, aprobadas: 0, pendientes: 0, rechazadas: 0 },
  };

  try {
    // 1. Postulantes (alineado con padrón activo de admin)
    const { data: perfiles } = await supabase
      .from('perfil')
      .select('es_residente_funes, localidad, deleted_at, activo')
      .eq('rol', 'postulante')
      .eq('activo', true)
      .is('deleted_at', null);

    const postulantesList = perfiles || [];
    const totalPostulantes = postulantesList.length;
    const residentesFunes = postulantesList.filter(
      (p) => p.es_residente_funes || (p.localidad && p.localidad.trim().toLowerCase() === 'funes')
    ).length;
    const otrasLocalidades = totalPostulantes - residentesFunes;
    const porcentajeFunes = totalPostulantes > 0 ? Math.round((residentesFunes / totalPostulantes) * 100) : 0;

    // 2. Empresas (tabla empresas no tiene deleted_at según schema)
    const { data: empresasData } = await supabase
      .from('empresas')
      .select('estado, verificada');

    const empresasList = empresasData || [];
    const totalEmpresas = empresasList.length;
    const empresasAprobadas = empresasList.filter((e) => e.estado === 'aprobada' || e.verificada).length;
    const empresasPendientes = empresasList.filter((e) => e.estado === 'pendiente' && !e.verificada).length;
    const empresasRechazadas = empresasList.filter((e) => e.estado === 'rechazada').length;

    // 3. Ofertas (diferenciando publicadas vigentes de empresas aprobadas vs vencidas)
    const { data: ofertasData } = await supabase
      .from('ofertas')
      .select('id, estado, deleted_at, fecha_limite, empresa:empresas!ofertas_empresa_id_fkey(estado)');

    const ofertasList = (ofertasData || []) as Array<{
      id: string;
      estado: string;
      deleted_at: string | null;
      fecha_limite: string | null;
      empresa?: { estado?: string } | Array<{ estado?: string }> | null;
    }>;
    const getEmpEstado = (o: (typeof ofertasList)[number]): string | null => {
      if (!o.empresa) return null;
      const emp = Array.isArray(o.empresa) ? o.empresa[0] : o.empresa;
      return emp?.estado ?? null;
    };

    const totalOfertas = ofertasList.length;
    const publicadas = ofertasList.filter(
      (o) =>
        o.estado === 'publicada' &&
        !o.deleted_at &&
        getEmpEstado(o) === 'aprobada' &&
        !isFechaLimiteVencida(o.fecha_limite)
    ).length;
    const vencidas = ofertasList.filter(
      (o) =>
        o.estado === 'publicada' &&
        !o.deleted_at &&
        getEmpEstado(o) !== 'rechazada' &&
        isFechaLimiteVencida(o.fecha_limite)
    ).length;
    const pendientesRevision = ofertasList.filter((o) => o.estado === 'pendiente_revision' && !o.deleted_at).length;
    const borradores = ofertasList.filter((o) => o.estado === 'borrador' && !o.deleted_at).length;
    const dadasDeBaja = ofertasList.filter((o) => o.deleted_at !== null).length;

    // 4. Intermediación y Postulaciones
    const { data: postulacionesData } = await supabase
      .from('postulaciones')
      .select('oferta_id, estado, fecha_entrevista');

    const postulacionesList = postulacionesData || [];
    const ofertasConContratados = new Set(
      postulacionesList
        .filter((p) => p.estado === 'contratado' && Boolean(p.oferta_id))
        .map((p) => p.oferta_id)
    );
    const finalizadas = ofertasList.filter((o) => ofertasConContratados.has(o.id)).length;
    const totalPostulaciones = postulacionesList.length;
    const postuladasNuevas = postulacionesList.filter((p) => p.estado === 'postulado').length;
    const enRevision = postulacionesList.filter((p) => p.estado === 'en_revision').length;
    const preseleccionados = postulacionesList.filter((p) => p.estado === 'preseleccionado').length;
    // Entrevistas: postulaciones en estado 'entrevista' o con fecha formal de entrevista coordinada
    const entrevistasRegistradas = postulacionesList.filter(
      (p) => p.estado === 'entrevista' || Boolean(p.fecha_entrevista)
    ).length;
    const presentadosAEmpresa = postulacionesList.filter(
      (p) => p.estado === 'presentado_a_empresa' || p.estado === 'seleccionado' || p.estado === 'contratado' || p.estado === 'rechazado_por_empresa'
    ).length;
    const rechazadosPorEmpresa = postulacionesList.filter((p) => p.estado === 'rechazado_por_empresa').length;
    const contratados = postulacionesList.filter((p) => p.estado === 'contratado').length;
    const retiradosPorPostulante = postulacionesList.filter((p) => p.estado === 'retirado_por_postulante').length;

    // 5. Cursos y Capacitaciones
    const { data: cursosData } = await supabase
      .from('cursos')
      .select('activo');

    const cursosList = cursosData || [];
    const totalCursos = cursosList.length;
    const cursosActivos = cursosList.filter((c) => c.activo).length;

    const { count: countPostulanteCursos } = await supabase
      .from('postulante_cursos')
      .select('*', { count: 'exact', head: true });

    return {
      postulantes: {
        total: totalPostulantes,
        residentesFunes,
        otrasLocalidades,
        porcentajeFunes,
      },
      ofertas: {
        total: totalOfertas,
        publicadas,
        vencidas,
        pendientesRevision,
        borradores,
        finalizadas,
        dadasDeBaja,
      },
      intermediacion: {
        totalPostulaciones,
        postuladasNuevas,
        enRevision,
        preseleccionados,
        entrevistasRegistradas,
        presentadosAEmpresa,
        rechazadosPorEmpresa,
        contratados,
        retiradosPorPostulante,
      },
      capacitacion: {
        totalCursos,
        cursosActivos,
        postulantesDerivadosACursos: countPostulanteCursos || 0,
      },
      empresas: {
        total: totalEmpresas,
        aprobadas: empresasAprobadas,
        pendientes: empresasPendientes,
        rechazadas: empresasRechazadas,
      },
    };
  } catch (err) {
    console.error('Error al obtener estadísticas municipales:', err);
    return emptyStats;
  }
}

/**
 * Obtiene la distribución de ofertas e inserciones laborales agrupadas por rubro
 */
export async function getRubroDistributionStats(): Promise<RubroDistributionStat[]> {
  const supabase = createClient();

  try {
    const { data: rubrosData } = await supabase
      .from('rubros')
      .select('id, nombre')
      .eq('activo', true)
      .order('nombre');

    if (!rubrosData || rubrosData.length === 0) return [];

    // Obtener ofertas con su rubro_id
    const { data: ofertasData } = await supabase
      .from('ofertas')
      .select('id, rubro_id');

    // Obtener contrataciones vinculadas a cada oferta
    const { data: contratacionesData } = await supabase
      .from('postulaciones')
      .select('oferta_id')
      .eq('estado', 'contratado');

    const ofertaIdToRubroId = new Map<string, number>();
    (ofertasData || []).forEach((o) => {
      if (typeof o.rubro_id === 'number') {
        ofertaIdToRubroId.set(o.id, o.rubro_id);
      }
    });

    const contratacionesPorRubro = new Map<number, number>();
    (contratacionesData || []).forEach((c) => {
      const rubroId = ofertaIdToRubroId.get(c.oferta_id);
      if (typeof rubroId === 'number') {
        contratacionesPorRubro.set(rubroId, (contratacionesPorRubro.get(rubroId) || 0) + 1);
      }
    });

    const ofertasPorRubro = new Map<number, number>();
    (ofertasData || []).forEach((o) => {
      if (typeof o.rubro_id === 'number') {
        ofertasPorRubro.set(o.rubro_id, (ofertasPorRubro.get(o.rubro_id) || 0) + 1);
      }
    });

    return rubrosData
      .map((r) => ({
        rubroId: r.id,
        nombreRubro: r.nombre,
        totalOfertas: ofertasPorRubro.get(r.id) || 0,
        totalContratados: contratacionesPorRubro.get(r.id) || 0,
      }))
      .sort((a, b) => {
        // Ordenar primero por mayor inserciones, luego por ofertas y alfabético
        if (b.totalContratados !== a.totalContratados) {
          return b.totalContratados - a.totalContratados;
        }
        if (b.totalOfertas !== a.totalOfertas) {
          return b.totalOfertas - a.totalOfertas;
        }
        return a.nombreRubro.localeCompare(b.nombreRubro);
      });
  } catch (err) {
    console.error('Error al obtener distribución por rubros:', err);
    return [];
  }
}
