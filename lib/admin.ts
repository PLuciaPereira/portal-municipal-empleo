import { crearNotificacionDeduplicada, notificarAdmins, notificarPostulantesPorNuevaOferta } from '@/lib/notifications';
import { createClient } from '@/lib/supabase/client';
import { addDaysArgentinaISO, getTodayArgentinaISO, isFechaLimiteVencida } from '@/lib/dates';
import {
  Empresa,
  EstadoEmpresa,
  Oferta,
  JobStatus,
  Rubro,
  Perfil,
  Curriculum,
  ApplicationStatus,
  Curso,
  PostulanteCurso,
  EstadoPostulanteCurso,
} from '@/types/database';

export interface GetEmpresasAdminParams {
  estado?: EstadoEmpresa | 'todas';
  query?: string;
}

export type AdminOfertaFilter = JobStatus | 'todas' | 'bajas' | 'vencidas';

export interface GetOfertasAdminParams {
  filtro?: AdminOfertaFilter;
  query?: string;
}

export interface GetPostulantesAdminParams {
  localidad?: string;
  nivelEducativo?: string;
  situacionLaboral?: string;
  query?: string;
}

export type PostulanteAdminItem = Perfil & {
  curriculums?: Curriculum[];
  total_postulaciones?: number;
  total_rechazos?: number;
};

export type PostulanteHistorialAdminItem = {
  postulacion_id: string;
  oferta_id: string;
  oferta_titulo: string;
  empresa_id: string;
  empresa_nombre: string;
  empresa_localidad?: string | null;
  estado: ApplicationStatus;
  mensaje_postulante?: string | null;
  notas_oficina_empleo?: string | null;
  fecha_derivacion?: string | null;
  fecha_entrevista?: string | null;
  modalidad_entrevista?: string | null;
  lugar_entrevista?: string | null;
  motivo_rechazo_empresa?: string | null;
  fecha_rechazo_empresa?: string | null;
  fecha_respuesta_empresa?: string | null;
  created_at: string;
  updated_at: string;
};

export type PostulacionAdminItem = {
  id: string;
  oferta_id: string;
  postulante_id: string;
  cv_id: string | null;
  cv_url_snapshot: string | null;
  estado: ApplicationStatus;
  mensaje_postulante: string | null;
  notas_oficina_empleo: string | null;
  derivado_por: string | null;
  fecha_derivacion: string | null;
  observaciones_derivacion: string | null;
  motivo_rechazo_empresa: string | null;
  fecha_rechazo_empresa: string | null;
  fecha_respuesta_empresa: string | null;
  created_at: string;
  updated_at: string;
  postulante: Pick<
    Perfil,
    | 'id'
    | 'nombre'
    | 'apellido'
    | 'dni'
    | 'telefono'
    | 'direccion'
    | 'localidad'
    | 'nivel_educativo'
    | 'habilidades'
    | 'experiencia_resumen'
  > | null;
  cv: Curriculum | null;
  oferta?: (Oferta & {
    empresa: Pick<Empresa, 'id' | 'nombre_fantasia' | 'razon_social' | 'localidad' | 'verificada' | 'telefono' | 'email_contacto'> | null;
  }) | null;
};

export interface AdminCounts {
  empresasPendientes: number;
  ofertasPendientes: number;
  postulantesActivos: number;
  intermediacionesActivas: number;
  postulacionesNuevas: number;
}

export type OfertaAdminItem = Oferta & {
  empresa: Pick<Empresa, 'id' | 'nombre_fantasia' | 'razon_social' | 'localidad' | 'verificada' | 'telefono' | 'email_contacto'> | null;
  rubro: Rubro | null;
  postulaciones_count?: number;
  postulaciones_nuevas_count?: number;
};

/**
 * Obtener listado de empresas para la Oficina de Empleo
 */
export async function getEmpresasAdmin(
  params?: GetEmpresasAdminParams
): Promise<{ data: Empresa[] | null; error: string | null }> {
  try {
    const supabase = createClient();

    let query = supabase
      .from('empresas')
      .select('*')
      .order('created_at', { ascending: false });

    if (params?.estado && params.estado !== 'todas') {
      query = query.eq('estado', params.estado);
    }

    if (params?.query && params.query.trim()) {
      const q = `%${params.query.trim()}%`;
      query = query.or(
        `razon_social.ilike.${q},nombre_fantasia.ilike.${q},cuit.ilike.${q},localidad.ilike.${q},rubro.ilike.${q}`
      );
    }

    const { data, error } = await query;

    if (error) {
      console.error('Error al obtener empresas para admin:', error);
      return { data: null, error: error.message };
    }

    return { data: (data as Empresa[]) || [], error: null };
  } catch (err: unknown) {
    console.error('Error inesperado en getEmpresasAdmin:', err);
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Error inesperado al cargar empresas.',
    };
  }
}

/**
 * Aprobar una empresa registrada
 */
export async function aprobarEmpresa(
  empresaId: string
): Promise<{ success: boolean; error: string | null }> {
  try {
    const supabase = createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: 'Sesión administrativa no válida.' };
    }

    const { error } = await supabase
      .from('empresas')
      .update({
        estado: 'aprobada',
        verificada: true,
        motivo_rechazo: null,
        revisado_por: user.id,
        fecha_revision: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', empresaId);

    if (error) {
      console.error('Error al aprobar empresa:', error);
      return { success: false, error: error.message };
    }

        // Notificar a la empresa
    try {
      const { data: emp } = await supabase.from('empresas').select('user_id').eq('id', empresaId).single();
      if (emp?.user_id) {
        await crearNotificacionDeduplicada({
          userId: emp.user_id,
          titulo: 'Empresa aprobada y verificada',
          mensaje: 'Tu empresa ha sido verificada y aprobada por la Oficina de Empleo. Ya podés publicar búsquedas laborales.',
          tipo: 'empresa',
          link: '/empresa',
          agrupadorKey: 'empresa_aprobada_' + empresaId,
        });
      }
    } catch (e) {
      console.warn('Aviso: no se pudo emitir notificación de empresa aprobada:', e);
    }

    return { success: true, error: null };
  } catch (err: unknown) {
    console.error('Error inesperado en aprobarEmpresa:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Error al procesar la aprobación.',
    };
  }
}

/**
 * Rechazar una empresa con motivo obligatorio
 */
export async function rechazarEmpresa(
  empresaId: string,
  motivo: string
): Promise<{ success: boolean; error: string | null }> {
  try {
    if (!motivo || !motivo.trim()) {
      return { success: false, error: 'El motivo de rechazo es obligatorio.' };
    }

    const supabase = createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: 'Sesión administrativa no válida.' };
    }

    const { error } = await supabase
      .from('empresas')
      .update({
        estado: 'rechazada',
        verificada: false,
        motivo_rechazo: motivo.trim(),
        revisado_por: user.id,
        fecha_revision: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', empresaId);

    if (error) {
      console.error('Error al rechazar empresa:', error);
      return { success: false, error: error.message };
    }

        // Notificar a la empresa con motivo
    try {
      const { data: emp } = await supabase.from('empresas').select('user_id').eq('id', empresaId).single();
      if (emp?.user_id) {
        await crearNotificacionDeduplicada({
          userId: emp.user_id,
          titulo: 'Solicitud de empresa observada / rechazada',
          mensaje: 'La Oficina de Empleo revisó tu solicitud y requiere atención: ' + motivo.trim(),
          tipo: 'empresa',
          link: '/empresa',
          metadata: { motivo: motivo.trim() },
          agrupadorKey: 'empresa_rechazada_' + empresaId,
        });
      }
    } catch (e) {
      console.warn('Aviso: no se pudo emitir notificación de empresa rechazada:', e);
    }

    return { success: true, error: null };
  } catch (err: unknown) {
    console.error('Error inesperado en rechazarEmpresa:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Error al procesar el rechazo.',
    };
  }
}

/**
 * Obtener listado de ofertas laborales para la Oficina de Empleo
 */
export async function getOfertasAdmin(
  params?: GetOfertasAdminParams
): Promise<{ data: OfertaAdminItem[] | null; error: string | null }> {
  try {
    const supabase = createClient();

    // Columnas de empresas no ambiguas usando la FK explícita ofertas_empresa_id_fkey
    const empresaFields =
      'id, nombre_fantasia, razon_social, localidad, rubro, descripcion, sitio_web, verificada, estado';

    let query = supabase
      .from('ofertas')
      .select(`
        *,
        empresa:empresas!ofertas_empresa_id_fkey (${empresaFields}),
        rubro:rubros!jobs_rubro_id_fkey (*)
      `)
      .neq('estado', 'borrador')
      .order('created_at', { ascending: false });

    const filtro = params?.filtro || 'todas';

    if (filtro === 'bajas') {
      // Solo mostrar ofertas que hayan estado en circuito municipal (no borradores privados)
      query = query.not('deleted_at', 'is', null).neq('estado', 'borrador');
    } else if (filtro === 'vencidas') {
      query = query
        .eq('estado', 'publicada')
        .is('deleted_at', null)
        .lt('fecha_limite', getTodayArgentinaISO());
    } else if (filtro !== 'todas') {
      query = query.eq('estado', filtro).is('deleted_at', null);
    } else {
      // En vista "todas" del admin, tampoco mostrar borradores dados de baja que nunca llegaron a revisión
      query = query.or('deleted_at.is.null,and(deleted_at.not.is.null,estado.neq.borrador)');
    }

    if (params?.query && params.query.trim()) {
      const q = `%${params.query.trim()}%`;
      query = query.or(
        `titulo.ilike.${q},descripcion.ilike.${q},ubicacion.ilike.${q}`
      );
    }

    const { data: ofertasData, error: ofertasError } = await query;

    if (ofertasError) {
      console.error('Error al obtener ofertas para admin:', ofertasError);
      return { data: null, error: ofertasError.message };
    }

    // Intentar obtener conteo de postulaciones de forma segura sin romper la consulta de ofertas
    const postulacionesCounts: Record<string, number> = {};
    const postulacionesNuevasCounts: Record<string, number> = {};
    try {
      const { data: postData } = await supabase
        .from('postulaciones')
        .select('oferta_id, estado');

      if (postData && Array.isArray(postData)) {
        postData.forEach((curr: any) => {
          if (curr.oferta_id) {
            postulacionesCounts[curr.oferta_id] = (postulacionesCounts[curr.oferta_id] || 0) + 1;
            if (curr.estado === 'postulado') {
              postulacionesNuevasCounts[curr.oferta_id] = (postulacionesNuevasCounts[curr.oferta_id] || 0) + 1;
            }
          }
        });
      }
    } catch {
      // Si la sesión no tiene acceso aún, mantener conteo en 0
    }

    const formattedData: OfertaAdminItem[] = ((ofertasData || []) as unknown[]).map((rawItem) => {
      const item = rawItem as Record<string, unknown>;
      const ofertaId = item.id as string;
      return {
        ...(item as unknown as Oferta),
        empresa: (item.empresa as OfertaAdminItem['empresa']) || null,
        rubro: (item.rubro as Rubro) || null,
        postulaciones_count: postulacionesCounts[ofertaId] || 0,
        postulaciones_nuevas_count: postulacionesNuevasCounts[ofertaId] || 0,
      };
    });

    const filteredByEmpresa = formattedData.filter((of) => {
      if (of.estado === 'borrador') return false;
      const empEstado = (of.empresa as any)?.estado;
      if (empEstado === 'rechazada') return false;
      return true;
    });

    return { data: filteredByEmpresa, error: null };
  } catch (err: unknown) {
    console.error('Error inesperado en getOfertasAdmin:', err);
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Error inesperado al cargar ofertas.',
    };
  }
}

/**
 * Aprobar y Publicar una oferta laboral.
 * Si su fecha_limite ya se encuentra vencida al momento de la aprobación,
 * la extiende automáticamente +30 días en horario de Argentina para evitar que nazca oculta.
 */
export async function aprobarOfertaAdmin(
  ofertaId: string
): Promise<{ success: boolean; error: string | null; nuevaFechaLimite?: string | null }> {
  try {
    const supabase = createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: 'Sesión administrativa no válida.' };
    }

    const { data: ofertaActual } = await supabase
      .from('ofertas')
      .select('fecha_limite')
      .eq('id', ofertaId)
      .maybeSingle();

    const nuevaFechaLimite = isFechaLimiteVencida(ofertaActual?.fecha_limite)
      ? addDaysArgentinaISO(30)
      : undefined;

    const { error } = await supabase
      .from('ofertas')
      .update({
        estado: 'publicada' as JobStatus,
        motivo_rechazo: null,
        revisado_por: user.id,
        fecha_revision: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ...(nuevaFechaLimite ? { fecha_limite: nuevaFechaLimite } : {}),
      })
      .eq('id', ofertaId);

    if (error) {
      console.error('Error al aprobar oferta:', error);
      return { success: false, error: error.message };
    }

    // Notificar a la empresa y a postulantes
    try {
      const { data: ofData } = await supabase
        .from('ofertas')
        .select('titulo, empresa:empresas(user_id)')
        .eq('id', ofertaId)
        .single();

      const empresaUserId = (ofData?.empresa as any)?.user_id;
      if (empresaUserId) {
        await crearNotificacionDeduplicada({
          userId: empresaUserId,
          titulo: 'Tu oferta laboral ha sido publicada',
          mensaje: 'Tu búsqueda "' + (ofData?.titulo || '') + '" fue aprobada y ya se encuentra visible públicamente.',
          tipo: 'oferta',
          link: '/empresa',
          agrupadorKey: 'oferta_aprobada_' + ofertaId,
        });
      }

      // Notificar a postulantes con rubros coincidentes
      void notificarPostulantesPorNuevaOferta(ofertaId);
    } catch (e) {
      console.warn('Aviso: no se pudo emitir notificación de oferta aprobada:', e);
    }

    return { success: true, error: null, nuevaFechaLimite: nuevaFechaLimite ?? null };
  } catch (err: unknown) {
    console.error('Error inesperado en aprobarOfertaAdmin:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Error al procesar la aprobación de la oferta.',
    };
  }
}

/**
 * Renueva una oferta laboral por 30 días corridos desde el panel administrativo.
 * Reutiliza la RPC segura renovar_oferta_empresa (habilitada para rol admin) con fallback controlado.
 */
export async function renovarOfertaAdmin(
  ofertaId: string
): Promise<{ success: boolean; nuevaFechaLimite?: string; error: string | null }> {
  try {
    const supabase = createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: 'Sesión administrativa no válida.' };
    }

    const { data: rpcData, error: rpcError } = await (supabase.rpc as any)('renovar_oferta_empresa', {
      p_oferta_id: ofertaId,
    });

    if (!rpcError && rpcData) {
      const res = rpcData as unknown as {
        success: boolean;
        nueva_fecha_limite?: string;
        error?: string;
      };
      if (res.success) {
        return { success: true, nuevaFechaLimite: res.nueva_fecha_limite, error: null };
      }
    }

    // Fallback directo para administradores con cálculo en horario de Argentina
    const { data: oferta, error: fetchErr } = await supabase
      .from('ofertas')
      .select('id, fecha_limite, estado')
      .eq('id', ofertaId)
      .single();

    if (fetchErr || !oferta) {
      return { success: false, error: fetchErr?.message || 'Oferta no encontrada.' };
    }

    const hoyStr = getTodayArgentinaISO();
    const baseIso =
      oferta.fecha_limite && oferta.fecha_limite > hoyStr
        ? oferta.fecha_limite
        : hoyStr;
    const nuevaFechaLimite = addDaysArgentinaISO(30, baseIso);

    const { error: updateErr } = await supabase
      .from('ofertas')
      .update({
        fecha_limite: nuevaFechaLimite,
        estado: oferta.estado === 'finalizada' || oferta.estado === 'pausada' ? 'publicada' : oferta.estado,
        deleted_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', ofertaId);

    if (updateErr) {
      return { success: false, error: updateErr.message };
    }

    return { success: true, nuevaFechaLimite, error: null };
  } catch (err: unknown) {
    console.error('Error inesperado en renovarOfertaAdmin:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Error al renovar la oferta laboral.',
    };
  }
}

/**
 * Rechazar una oferta laboral con motivo obligatorio
 */
export async function rechazarOfertaAdmin(
  ofertaId: string,
  motivo: string
): Promise<{ success: boolean; error: string | null }> {
  try {
    if (!motivo || !motivo.trim()) {
      return { success: false, error: 'El motivo de rechazo es obligatorio.' };
    }

    const supabase = createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: 'Sesión administrativa no válida.' };
    }

    const { error } = await supabase
      .from('ofertas')
      .update({
        estado: 'rechazada',
        motivo_rechazo: motivo.trim(),
        revisado_por: user.id,
        fecha_revision: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', ofertaId);

    if (error) {
      console.error('Error al rechazar oferta:', error);
      return { success: false, error: error.message };
    }

        // Notificar a la empresa con motivo
    try {
      const { data: ofData } = await supabase
        .from('ofertas')
        .select('titulo, empresa:empresas(user_id)')
        .eq('id', ofertaId)
        .single();

      const empresaUserId = (ofData?.empresa as any)?.user_id;
      if (empresaUserId) {
        await crearNotificacionDeduplicada({
          userId: empresaUserId,
          titulo: 'Oferta laboral observada / rechazada',
          mensaje: 'La búsqueda "' + (ofData?.titulo || '') + '" requiere correcciones antes de publicarse.',
          tipo: 'oferta',
          link: '/empresa',
          metadata: { motivo: motivo.trim() },
          agrupadorKey: 'oferta_rechazada_' + ofertaId,
        });
      }
    } catch (e) {
      console.warn('Aviso: no se pudo emitir notificación de oferta rechazada:', e);
    }

    return { success: true, error: null };
  } catch (err: unknown) {
    console.error('Error inesperado en rechazarOfertaAdmin:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Error al procesar el rechazo de la oferta.',
    };
  }
}

/**
 * Dar de baja una oferta laboral con motivo obligatorio (baja lógica)
 */
export async function darDeBajaOfertaAdmin(
  ofertaId: string,
  motivo: string
): Promise<{ success: boolean; error: string | null }> {
  try {
    if (!motivo || !motivo.trim()) {
      return { success: false, error: 'El motivo de la baja es obligatorio.' };
    }

    const supabase = createClient();

    const { error } = await supabase
      .from('ofertas')
      .update({
        deleted_at: new Date().toISOString(),
        motivo_baja: motivo.trim(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', ofertaId);

    if (error) {
      console.error('Error al dar de baja oferta:', error);
      return { success: false, error: error.message };
    }

        // Notificar a la empresa con motivo
    try {
      const { data: ofData } = await supabase
        .from('ofertas')
        .select('titulo, empresa:empresas(user_id)')
        .eq('id', ofertaId)
        .single();

      const empresaUserId = (ofData?.empresa as any)?.user_id;
      if (empresaUserId) {
        await crearNotificacionDeduplicada({
          userId: empresaUserId,
          titulo: 'Oferta dada de baja por administración',
          mensaje: 'Tu búsqueda "' + (ofData?.titulo || '') + '" fue dada de baja por la Oficina de Empleo.',
          tipo: 'oferta',
          link: '/empresa',
          metadata: { motivo: motivo.trim() },
          agrupadorKey: 'oferta_baja_admin_' + ofertaId,
        });
      }
    } catch (e) {
      console.warn('Aviso: no se pudo emitir notificación de baja de oferta:', e);
    }

    return { success: true, error: null };
  } catch (err: unknown) {
    console.error('Error inesperado en darDeBajaOfertaAdmin:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Error al procesar la baja de la oferta.',
    };
  }
}

/**
 * Alternar destaque de una oferta laboral (destacada = true/false)
 */
export async function toggleDestacadaOfertaAdmin(
  ofertaId: string,
  destacada: boolean
): Promise<{ success: boolean; error: string | null }> {
  try {
    const supabase = createClient();

    const { error } = await supabase
      .from('ofertas')
      .update({
        destacada: destacada,
        updated_at: new Date().toISOString(),
      })
      .eq('id', ofertaId);

    if (error) {
      console.error('Error al alternar destaque de oferta:', error);
      return { success: false, error: error.message };
    }

    return { success: true, error: null };
  } catch (err: unknown) {
    console.error('Error inesperado en toggleDestacadaOfertaAdmin:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Error al alternar destaque de la oferta.',
    };
  }
}

/**
 * Obtener listado de postulantes para la Oficina de Empleo
 */
export async function getPostulantesAdmin(
  params?: GetPostulantesAdminParams
): Promise<{ data: PostulanteAdminItem[] | null; error: string | null }> {
  try {
    const supabase = createClient();

    let query = supabase
      .from('perfil')
      .select(`
        *,
        curriculums:curriculums!curriculums_postulante_id_fkey (*)
      `)
      .eq('rol', 'postulante')
      .eq('activo', true)
      .is('deleted_at', null)
      .order('created_at', { ascending: false });

    if (params?.localidad && params.localidad !== 'todas') {
      query = query.ilike('localidad', `%${params.localidad.trim()}%`);
    }

    if (params?.nivelEducativo && params.nivelEducativo !== 'todos') {
      query = query.ilike('nivel_educativo', `%${params.nivelEducativo.trim()}%`);
    }

    if (params?.situacionLaboral && params.situacionLaboral !== 'todas') {
      query = query.ilike('situacion_laboral_actual', `%${params.situacionLaboral.trim()}%`);
    }

    if (params?.query && params.query.trim()) {
      const q = `%${params.query.trim()}%`;
      query = query.or(
        `nombre.ilike.${q},apellido.ilike.${q},dni.ilike.${q},experiencia_resumen.ilike.${q}`
      );
    }

    const { data, error } = await query;

    if (error) {
      console.error('Error al obtener postulantes para admin:', error);
      return { data: null, error: error.message };
    }

    // Consultar estadísticas de postulaciones y rechazos para cada postulante
    let statsMap: Record<string, { total: number; rechazos: number }> = {};
    try {
      const { data: postStats } = await supabase
        .from('postulaciones')
        .select('postulante_id, estado');
      if (postStats) {
        statsMap = postStats.reduce((acc, curr) => {
          const pid = curr.postulante_id;
          if (!acc[pid]) acc[pid] = { total: 0, rechazos: 0 };
          acc[pid].total += 1;
          if (curr.estado === 'rechazado_por_empresa') {
            acc[pid].rechazos += 1;
          }
          return acc;
        }, {} as Record<string, { total: number; rechazos: number }>);
      }
    } catch (e) {
      console.warn('Aviso al calcular conteo de postulaciones:', e);
    }

    const formatted: PostulanteAdminItem[] = ((data || []) as unknown[]).map((raw) => {
      const item = raw as Record<string, unknown>;
      const rawCvs = item.curriculums;
      const cvs = Array.isArray(rawCvs)
        ? (rawCvs as Curriculum[]).filter((c) => c.activo && !c.deleted_at)
        : [];
      const pid = String(item.id);
      const s = statsMap[pid] || { total: 0, rechazos: 0 };
      return {
        ...(item as unknown as Perfil),
        curriculums: cvs,
        total_postulaciones: s.total,
        total_rechazos: s.rechazos,
      };
    });

    return { data: formatted, error: null };
  } catch (err: unknown) {
    console.error('Error inesperado en getPostulantesAdmin:', err);
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Error inesperado al cargar postulantes.',
    };
  }
}

/**
 * Obtener URL firmada para visualización de CV desde la sesión de administrador
 */
export async function getCurriculumSignedUrlAdmin(
  archivoUrl: string
): Promise<{ url: string | null; error: string | null }> {
  try {
    const supabase = createClient();
    const cleanPath = archivoUrl.replace(/^postulantes-cvs\//, '');

    const { data, error } = await supabase.storage
      .from('postulantes-cvs')
      .createSignedUrl(cleanPath, 3600); // 1 hora de vigencia

    if (error) {
      console.error('Error al generar URL firmada de CV para admin:', error);
      return { url: null, error: error.message };
    }

    return { url: data.signedUrl, error: null };
  } catch (err: unknown) {
    console.error('Error inesperado en getCurriculumSignedUrlAdmin:', err);
    return {
      url: null,
      error: err instanceof Error ? err.message : 'Error al generar enlace seguro de CV.',
    };
  }
}

/**
 * Obtener postulaciones registradas en una oferta laboral
 */
export async function getPostulacionesPorOfertaAdmin(
  ofertaId: string
): Promise<{ data: PostulacionAdminItem[] | null; error: string | null }> {
  try {
    const supabase = createClient();

    const { data, error } = await supabase
      .from('postulaciones')
      .select(`
        *,
        postulante:perfil!applications_postulante_id_fkey (
          id,
          nombre,
          apellido,
          dni,
          telefono,
          direccion,
          localidad,
          nivel_educativo,
          habilidades,
          experiencia_resumen
        ),
        cv:curriculums!postulaciones_cv_id_fkey (
          id,
          postulante_id,
          nombre_cv,
          archivo_url,
          es_principal,
          activo,
          created_at,
          updated_at,
          deleted_at
        )
      `)
      .eq('oferta_id', ofertaId)
      .order('created_at', { ascending: true });

    if (error) {
      console.error('Error al obtener postulaciones por oferta para admin:', error);
      return { data: null, error: error.message };
    }

    const formatted: PostulacionAdminItem[] = ((data || []) as unknown[]).map((raw) => {
      const item = raw as Record<string, unknown>;
      return {
        ...(item as unknown as PostulacionAdminItem),
        postulante: (item.postulante as PostulacionAdminItem['postulante']) || null,
        cv: (item.cv as Curriculum) || null,
      };
    });

    return { data: formatted, error: null };
  } catch (err: unknown) {
    console.error('Error inesperado en getPostulacionesPorOfertaAdmin:', err);
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Error al cargar las postulaciones.',
    };
  }
}

/**
 * Obtener postulaciones para la gestión transversal municipal
 * Permite filtrar por todas las activas, solo nuevas o en revisión técnica.
 */
export async function getPostulacionesGestionAdmin(params?: {
  filtro?: 'todas' | 'nuevas' | 'en_revision' | 'entrevista';
  query?: string;
  localidad?: string;
}): Promise<{ data: PostulacionAdminItem[] | null; error: string | null }> {
  try {
    const supabase = createClient();

    let query = supabase
      .from('postulaciones')
      .select(`
        *,
        postulante:perfil!applications_postulante_id_fkey (
          id,
          nombre,
          apellido,
          dni,
          telefono,
          direccion,
          localidad,
          nivel_educativo,
          habilidades,
          experiencia_resumen
        ),
        cv:curriculums!postulaciones_cv_id_fkey (
          id,
          postulante_id,
          nombre_cv,
          archivo_url,
          es_principal,
          activo,
          created_at,
          updated_at,
          deleted_at
        ),
        oferta:ofertas!postulaciones_oferta_id_fkey (
          *,
          empresa:empresas!ofertas_empresa_id_fkey (
            id,
            nombre_fantasia,
            razon_social,
            localidad,
            verificada,
            telefono,
            email_contacto
          )
        )
      `)
      .order('created_at', { ascending: false });

    // Filtrar por estados del embudo previo municipal
    if (params?.filtro === 'nuevas') {
      query = query.eq('estado', 'postulado');
    } else if (params?.filtro === 'en_revision') {
      query = query.in('estado', ['en_revision', 'preseleccionado']);
    } else if (params?.filtro === 'entrevista') {
      query = query.eq('estado', 'entrevista');
    } else {
      // 'todas': incluir postulaciones en circuito de selección previa municipal
      query = query.in('estado', [
        'postulado',
        'en_revision',
        'preseleccionado',
        'entrevista',
        'presentado_a_empresa',
      ]);
    }

    const { data, error } = await query;

    if (error) {
      console.error('Error al obtener postulaciones para gestión admin:', error);
      return { data: null, error: error.message };
    }

    const formatted: PostulacionAdminItem[] = ((data || []) as unknown[]).map((raw) => {
      const item = raw as Record<string, unknown>;
      return {
        ...(item as unknown as PostulacionAdminItem),
        postulante: (item.postulante as PostulacionAdminItem['postulante']) || null,
        cv: (item.cv as Curriculum) || null,
        oferta: (item.oferta as PostulacionAdminItem['oferta']) || null,
      };
    });

    return { data: formatted, error: null };
  } catch (err: unknown) {
    console.error('Error inesperado en getPostulacionesGestionAdmin:', err);
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Error al cargar las postulaciones.',
    };
  }
}

/**
 * Cambiar estado de una postulación en el embudo de intermediación municipal
 */
export async function cambiarEstadoPostulacionAdmin(
  postulacionId: string,
  nuevoEstado: ApplicationStatus,
  payload?: {
    notasOficina?: string;
    observacionesDerivacion?: string;
  }
): Promise<{ success: boolean; error: string | null }> {
  try {
    const supabase = createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: 'Sesión administrativa no válida.' };
    }

    const updateFields: {
      estado: ApplicationStatus;
      updated_at: string;
      notas_oficina_empleo?: string | null;
      fecha_derivacion?: string | null;
      derivado_por?: string | null;
      observaciones_derivacion?: string | null;
    } = {
      estado: nuevoEstado,
      updated_at: new Date().toISOString(),
    };

    if (payload?.notasOficina !== undefined) {
      updateFields.notas_oficina_empleo = payload.notasOficina?.trim() || null;
    }

    if (nuevoEstado === 'presentado_a_empresa') {
      updateFields.fecha_derivacion = new Date().toISOString();
      updateFields.derivado_por = user.id;
      if (payload?.observacionesDerivacion !== undefined) {
        updateFields.observaciones_derivacion = payload.observacionesDerivacion?.trim() || null;
      }
    }

    const { error } = await supabase
      .from('postulaciones')
      .update(updateFields)
      .eq('id', postulacionId);

    if (error) {
      console.error('Error al actualizar estado de postulación:', error);
      return { success: false, error: error.message };
    }

    // Registrar en historial_postulacion
    try {
      await supabase.from('historial_postulacion').insert({
        postulacion_id: postulacionId,
        estado_anterior: null,
        estado_nuevo: nuevoEstado,
        cambiado_por: user.id,
        observaciones:
          nuevoEstado === 'presentado_a_empresa'
            ? 'Candidato formalmente derivado a la empresa por la Oficina de Empleo.'
            : nuevoEstado === 'no_seleccionado'
            ? payload?.notasOficina || 'Proceso finalizado por la Oficina de Empleo.'
            : `Estado actualizado a ${nuevoEstado} por la Oficina de Empleo.`,
      });
    } catch (histErr) {
      console.warn('Aviso: no se pudo registrar fila en historial_postulacion:', histErr);
    }

        // Notificaciones según cambio de estado
    try {
      const { data: postInfo } = await supabase
        .from('postulaciones')
        .select('postulante_id, oferta:ofertas(id, titulo, empresa:empresas(user_id, nombre_fantasia, razon_social))')
        .eq('id', postulacionId)
        .single();

      if (postInfo) {
        const postulanteId = postInfo.postulante_id;
        const ofertaTitulo = (postInfo.oferta as any)?.titulo || 'la oferta laboral';
        const empresaUser = (postInfo.oferta as any)?.empresa?.user_id;
        const empresaNombre = (postInfo.oferta as any)?.empresa?.nombre_fantasia || (postInfo.oferta as any)?.empresa?.razon_social || 'la empresa';

        if (nuevoEstado === 'presentado_a_empresa') {
          // Regla de intermediación: no se notifica al postulante sobre la derivación intermedia.
          // Notificar únicamente a la empresa sobre el nuevo candidato presentado con link directo a la pestaña de candidatos.
          if (empresaUser) {
            await crearNotificacionDeduplicada({
              userId: empresaUser,
              titulo: 'Nuevos candidatos derivados',
              mensaje: 'La Oficina de Empleo presentó nuevos candidatos para tu búsqueda "' + ofertaTitulo + '".',
              tipo: 'postulacion',
              link: '/empresa?tab=candidatos&candidatoId=' + postulacionId,
              agrupadorKey: 'candidatos_derivados_' + ((postInfo.oferta as any)?.id || '') + '_' + getTodayArgentinaISO(),
              diasVentana: 1,
            });
          }
        } else if (nuevoEstado === 'no_seleccionado') {
          // Notificar al postulante de forma neutral e institucional cuando su proceso finaliza sin ser seleccionado
          await crearNotificacionDeduplicada({
            userId: postulanteId,
            titulo: 'Actualización sobre tu postulación',
            mensaje: 'El proceso de selección para la búsqueda "' + ofertaTitulo + '" ha finalizado en esta oportunidad. Agradecemos tu participación y te invitamos a postularte a nuevas ofertas disponibles.',
            tipo: 'postulacion',
            link: '/postulante?tab=postulaciones',
            agrupadorKey: 'no_seleccionado_' + postulacionId,
          });
        }
      }
    } catch (e) {
      console.warn('Aviso: no se pudo emitir notificación en cambiarEstadoPostulacionAdmin:', e);
    }

    return { success: true, error: null };
  } catch (err: unknown) {
    console.error('Error inesperado en cambiarEstadoPostulacionAdmin:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Error al procesar el cambio de estado.',
    };
  }
}

/**
 * Contadores globales para el panel administrativo
 */
export async function getAdminCounts(): Promise<AdminCounts> {
  const counts: AdminCounts = {
    empresasPendientes: 0,
    ofertasPendientes: 0,
    postulantesActivos: 0,
    intermediacionesActivas: 0,
    postulacionesNuevas: 0,
  };

  try {
    const supabase = createClient();

    const [resEmpresas, resOfertas, resPostulantes, resIntermediaciones, resNuevas] = await Promise.all([
      supabase
        .from('empresas')
        .select('*', { count: 'exact', head: true })
        .eq('estado', 'pendiente'),
      supabase
        .from('ofertas')
        .select('*', { count: 'exact', head: true })
        .eq('estado', 'pendiente_revision')
        .is('deleted_at', null),
      supabase
        .from('perfil')
        .select('*', { count: 'exact', head: true })
        .eq('rol', 'postulante')
        .eq('activo', true)
        .is('deleted_at', null),
      supabase
        .from('postulaciones')
        .select('*', { count: 'exact', head: true })
        .in('estado', ['en_revision', 'preseleccionado', 'entrevista', 'presentado_a_empresa']),
      supabase
        .from('postulaciones')
        .select('*', { count: 'exact', head: true })
        .eq('estado', 'postulado'),
    ]);

    counts.empresasPendientes = resEmpresas.count || 0;
    counts.ofertasPendientes = resOfertas.count || 0;
    counts.postulantesActivos = resPostulantes.count || 0;
    counts.intermediacionesActivas = resIntermediaciones.count || 0;
    counts.postulacionesNuevas = resNuevas.count || 0;
  } catch (err) {
    console.error('Error al obtener contadores administrativos:', err);
  }

  return counts;
}

// ==============================================================================
// 5. CURSOS Y CAPACITACIONES (TAREA 7.5)
// ==============================================================================

export interface GetCursosAdminParams {
  filtro?: 'activos' | 'inactivos' | 'todos';
  query?: string;
}

export type PostulanteCursoAdminItem = PostulanteCurso & {
  curso?: Curso;
  postulante?: Pick<
    Perfil,
    'id' | 'nombre' | 'apellido' | 'dni' | 'telefono' | 'localidad'
  >;
};

/**
 * Obtiene el catálogo de cursos para la administración
 */
export async function getCursosAdmin(
  params: GetCursosAdminParams = {}
): Promise<Curso[]> {
  try {
    const supabase = createClient();
    let query = supabase.from('cursos').select('*').order('created_at', { ascending: false });

    if (params.filtro === 'activos') {
      query = query.eq('activo', true);
    } else if (params.filtro === 'inactivos') {
      query = query.eq('activo', false);
    }

    if (params.query && params.query.trim()) {
      const q = `%${params.query.trim()}%`;
      query = query.or(`titulo.ilike.${q},descripcion.ilike.${q},institucion.ilike.${q}`);
    }

    const { data, error } = await query;
    if (error) {
      console.error('Error al obtener cursos admin:', error);
      return [];
    }

    return (data || []) as Curso[];
  } catch (err) {
    console.error('Error inesperado al obtener cursos:', err);
    return [];
  }
}

/**
 * Transforma errores de Supabase/Postgrest en mensajes descriptivos y legibles para el usuario
 */
function traducirErrorSupabase(err: any, mensajePorDefecto: string): string {
  if (!err) return mensajePorDefecto;

  const code = err.code || err.status || '';
  const rawMessage = (err.message || '').toLowerCase();
  const rawDetails = (err.details || '').toLowerCase();

  // Errores de permisos o RLS
  if (
    code === '42501' ||
    rawMessage.includes('permission denied') ||
    rawMessage.includes('row-level security') ||
    rawMessage.includes('policy') ||
    rawDetails.includes('row-level security')
  ) {
    return 'No tenés permisos suficientes para realizar esta acción o tu sesión administrativa expiró.';
  }

  // Errores de duplicados (clave única)
  if (code === '23505' || rawMessage.includes('unique') || rawMessage.includes('duplicate')) {
    return 'Ya existe un registro con estos datos o título.';
  }

  // Errores de claves foráneas
  if (code === '23503' || rawMessage.includes('foreign key')) {
    return 'La operación hace referencia a un registro que no existe o fue eliminado.';
  }

  // Errores de conexión / red
  if (
    rawMessage.includes('failed to fetch') ||
    rawMessage.includes('network') ||
    rawMessage.includes('connection')
  ) {
    return 'No se pudo conectar con el servidor. Por favor, verificá tu conexión a internet e intentá nuevamente.';
  }

  // Si tiene un mensaje legible no técnico
  if (err.message && typeof err.message === 'string' && err.message.trim().length > 0) {
    return err.message;
  }

  return mensajePorDefecto;
}

/**
 * Crea un nuevo curso en el catálogo municipal
 */
export async function crearCursoAdmin(datos: {
  titulo: string;
  descripcion?: string | null;
  institucion?: string | null;
  duracion?: string | null;
  activo?: boolean;
}): Promise<{ success: boolean; curso?: Curso; error?: string }> {
  try {
    const supabase = createClient();

    const insertPayload = {
      titulo: datos.titulo.trim(),
      descripcion: datos.descripcion?.trim() || null,
      institucion: datos.institucion?.trim() || null,
      duracion: datos.duracion?.trim() || null,
      activo: datos.activo !== undefined ? datos.activo : true,
    };

    const { data, error } = await supabase
      .from('cursos')
      .insert(insertPayload)
      .select('*')
      .single();

    if (error) {
      console.error('Error al insertar curso en base de datos:', {
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint,
      });
      return {
        success: false,
        error: traducirErrorSupabase(error, 'No fue posible guardar el curso. Verificá los permisos o intentá nuevamente.'),
      };
    }

    return { success: true, curso: data as Curso };
  } catch (err) {
    console.error('Error inesperado al crear curso:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Error inesperado al crear el curso.',
    };
  }
}

/**
 * Actualiza la información de un curso existente
 */
export async function actualizarCursoAdmin(
  id: string,
  datos: {
    titulo?: string;
    descripcion?: string | null;
    institucion?: string | null;
    duracion?: string | null;
    activo?: boolean;
  }
): Promise<{ success: boolean; curso?: Curso; error?: string }> {
  try {
    const supabase = createClient();

    const updatePayload: Partial<Curso> = {};
    if (datos.titulo !== undefined) updatePayload.titulo = datos.titulo.trim();
    if (datos.descripcion !== undefined) updatePayload.descripcion = datos.descripcion?.trim() || null;
    if (datos.institucion !== undefined) updatePayload.institucion = datos.institucion?.trim() || null;
    if (datos.duracion !== undefined) updatePayload.duracion = datos.duracion?.trim() || null;
    if (datos.activo !== undefined) updatePayload.activo = datos.activo;

    const { data, error } = await supabase
      .from('cursos')
      .update(updatePayload)
      .eq('id', id)
      .select('*')
      .single();

    if (error) {
      console.error('Error al actualizar curso en base de datos:', {
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint,
      });
      return {
        success: false,
        error: traducirErrorSupabase(error, 'No fue posible actualizar el curso. Verificá los permisos o intentá nuevamente.'),
      };
    }

    return { success: true, curso: data as Curso };
  } catch (err) {
    console.error('Error inesperado al actualizar curso:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Error inesperado al actualizar el curso.',
    };
  }
}

/**
 * Activa o desactiva la disponibilidad de un curso
 */
export async function toggleEstadoCursoAdmin(
  id: string,
  activo: boolean
): Promise<{ success: boolean; error?: string }> {
  return actualizarCursoAdmin(id, { activo });
}

/**
 * Obtiene todas las asignaciones de cursos a postulantes, con datos del postulante y curso
 */
export async function getAsignacionesCursosAdmin(params: {
  cursoId?: string;
  postulanteId?: string;
  estado?: EstadoPostulanteCurso | 'todos';
  query?: string;
} = {}): Promise<PostulanteCursoAdminItem[]> {
  try {
    const supabase = createClient();
    let query = supabase
      .from('postulante_cursos')
      .select(`
        *,
        curso:cursos (
          id,
          titulo,
          descripcion,
          institucion,
          duracion,
          activo
        ),
        postulante:perfil (
          id,
          nombre,
          apellido,
          dni,
          telefono,
          localidad
        )
      `)
      .order('fecha_asignacion', { ascending: false });

    if (params.cursoId && params.cursoId !== 'todos') {
      query = query.eq('curso_id', params.cursoId);
    }

    if (params.postulanteId) {
      query = query.eq('postulante_id', params.postulanteId);
    }

    if (params.estado && params.estado !== 'todos') {
      query = query.eq('estado', params.estado);
    }

    const { data, error } = await query;
    if (error) {
      console.error('Error al consultar asignaciones de cursos:', error);
      return [];
    }

    let items = (data || []) as unknown as PostulanteCursoAdminItem[];

    if (params.query && params.query.trim()) {
      const q = params.query.toLowerCase().trim();
      items = items.filter((item) => {
        const nombre = `${item.postulante?.nombre || ''} ${item.postulante?.apellido || ''}`.toLowerCase();
        const dni = item.postulante?.dni?.toLowerCase() || '';
        const cursoTitulo = item.curso?.titulo?.toLowerCase() || '';
        const institucion = item.curso?.institucion?.toLowerCase() || '';
        return nombre.includes(q) || dni.includes(q) || cursoTitulo.includes(q) || institucion.includes(q);
      });
    }

    return items;
  } catch (err) {
    console.error('Error inesperado al consultar asignaciones de cursos:', err);
    return [];
  }
}

/**
 * Deriva / Asigna un postulante a un curso específico
 */
export async function asignarPostulanteACursoAdmin(params: {
  postulante_id: string;
  curso_id: string;
  observaciones?: string;
}): Promise<{ success: boolean; asignacion?: PostulanteCurso; error?: string }> {
  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    // Validar si ya está asignado a ese curso y no fue cancelado ni abandonado
    const { data: existente } = await supabase
      .from('postulante_cursos')
      .select('id, estado')
      .eq('postulante_id', params.postulante_id)
      .eq('curso_id', params.curso_id)
      .in('estado', ['asignado', 'en_curso', 'completado'])
      .maybeSingle();

    if (existente) {
      return {
        success: false,
        error: `El postulante ya se encuentra registrado en este curso (estado: ${existente.estado}).`,
      };
    }

    const insertPayload = {
      postulante_id: params.postulante_id,
      curso_id: params.curso_id,
      asignado_por: user?.id || null,
      estado: 'asignado' as EstadoPostulanteCurso,
      observaciones: params.observaciones?.trim() || null,
    };

    const { data, error } = await supabase
      .from('postulante_cursos')
      .insert(insertPayload)
      .select('*')
      .single();

    if (error) {
      console.error('Error al derivar postulante a curso:', error);
      return { success: false, error: error.message };
    }

        // Notificar al postulante sobre el curso asignado
    try {
      const { data: curso } = await supabase.from('cursos').select('titulo').eq('id', params.curso_id).single();
      await crearNotificacionDeduplicada({
        userId: params.postulante_id,
        titulo: 'Nueva capacitación asignada',
        mensaje: 'La Oficina de Empleo te asignó al curso: "' + (curso?.titulo || 'Capacitación Municipal') + '". Consultá fechas y detalles en tu panel.',
        tipo: 'curso',
        link: '/postulante?tab=cursos',
        agrupadorKey: 'curso_asignado_' + params.curso_id + '_' + params.postulante_id,
      });
    } catch (e) {
      console.warn('Aviso: no se pudo notificar asignación de curso:', e);
    }

    return { success: true, asignacion: data as PostulanteCurso };
  } catch (err) {
    console.error('Error inesperado al derivar a curso:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Error inesperado al derivar al postulante.',
    };
  }
}

/**
 * Actualiza el estado de una asignación de curso (ej. en_curso, completado, etc.)
 */
export async function actualizarEstadoAsignacionCursoAdmin(
  asignacionId: string,
  nuevoEstado: EstadoPostulanteCurso,
  observaciones?: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const supabase = createClient();

    const updatePayload: { estado: EstadoPostulanteCurso; observaciones?: string | null } = {
      estado: nuevoEstado,
    };

    if (observaciones !== undefined) {
      updatePayload.observaciones = observaciones?.trim() || null;
    }

    const { error } = await supabase
      .from('postulante_cursos')
      .update(updatePayload)
      .eq('id', asignacionId);

    if (error) {
      console.error('Error al actualizar estado de asignación de curso:', error);
      return { success: false, error: error.message };
    }

        // Notificar al postulante sobre actualización de curso
    try {
      const { data: asig } = await supabase
        .from('postulante_cursos')
        .select('postulante_id, curso:cursos(titulo)')
        .eq('id', asignacionId)
        .single();

      if (asig?.postulante_id) {
        const nomCurso = (asig.curso as any)?.titulo || 'la capacitación';
        const msgEstado = nuevoEstado === 'en_curso' ? 'ha comenzado' : nuevoEstado === 'completado' ? 'fue marcada como completada con éxito' : 'cambió de estado a ' + nuevoEstado;
        await crearNotificacionDeduplicada({
          userId: asig.postulante_id,
          titulo: 'Actualización en tu curso municipal',
          mensaje: 'Tu inscripción en "' + nomCurso + '" ' + msgEstado + '.',
          tipo: 'curso',
          link: '/postulante?tab=cursos',
          agrupadorKey: 'curso_update_' + asignacionId + '_' + nuevoEstado,
        });
      }
    } catch (e) {
      console.warn('Aviso: no se pudo notificar actualización de curso:', e);
    }

    return { success: true };
  } catch (err) {
    console.error('Error inesperado al actualizar asignación:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Error inesperado.',
    };
  }
}

// ==============================================================================
// 6. GESTIÓN DEL EQUIPO DE ADMINISTRADORES (TAREA 7.6)
// ==============================================================================

export interface AdminUserItem {
  id: string;
  nombre: string;
  apellido: string | null;
  dni: string | null;
  telefono: string | null;
  activo: boolean;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface GetAdministradoresAdminParams {
  filtro?: 'todos' | 'activos' | 'inactivos';
  query?: string;
}

/**
 * Obtiene el listado de administradores municipales registrados
 */
export async function getAdministradoresAdmin(
  params: GetAdministradoresAdminParams = {}
): Promise<AdminUserItem[]> {
  try {
    const supabase = createClient();

    let query = supabase
      .from('perfil')
      .select('id, nombre, apellido, dni, telefono, activo, deleted_at, created_at, updated_at')
      .eq('rol', 'admin')
      .order('created_at', { ascending: true });

    if (params.filtro === 'activos') {
      query = query.eq('activo', true).is('deleted_at', null);
    } else if (params.filtro === 'inactivos') {
      query = query.or('activo.eq.false,deleted_at.not.is.null');
    }

    const { data, error } = await query;
    if (error) {
      console.error('Error al obtener administradores:', error);
      return [];
    }

    let items = (data || []) as AdminUserItem[];

    if (params.query && params.query.trim()) {
      const q = params.query.toLowerCase().trim();
      items = items.filter((admin) => {
        const full = `${admin.nombre || ''} ${admin.apellido || ''}`.toLowerCase();
        const dni = admin.dni?.toLowerCase() || '';
        return full.includes(q) || dni.includes(q);
      });
    }

    return items;
  } catch (err) {
    console.error('Error inesperado al consultar administradores:', err);
    return [];
  }
}

/**
 * Desactiva a un administrador (baja lógica ejecutada entre pares).
 * Llama a la función PostgreSQL `desactivar_admin(p_admin_id)` protegida por RLS.
 */
export async function desactivarAdmin(adminId: string): Promise<{ success: boolean; error?: string }> {
  try {
    const supabase = createClient();
    const { error } = await supabase.rpc('desactivar_admin', {
      p_admin_id: adminId,
    });

    if (error) {
      console.error('Error en RPC desactivar_admin:', error);
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (err) {
    console.error('Error inesperado al desactivar administrador:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Error inesperado al desactivar administrador.',
    };
  }
}

/**
 * Reactiva a un administrador previamente dado de baja lógica.
 * Llama a la función PostgreSQL `reactivar_admin(p_admin_id)`.
 */
export async function reactivarAdmin(adminId: string): Promise<{ success: boolean; error?: string }> {
  try {
    const supabase = createClient();
    const { error } = await supabase.rpc('reactivar_admin', {
      p_admin_id: adminId,
    });

    if (error) {
      console.error('Error en RPC reactivar_admin:', error);
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (err) {
    console.error('Error inesperado al reactivar administrador:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Error inesperado al reactivar administrador.',
    };
  }
}


/**
 * Registra un postulante de forma manual asistida desde el panel de administración
 * (pensado para adultos mayores o personas sin acceso digital).
 */
export async function registrarPostulanteAsistido(data: {
  nombre: string;
  apellido: string;
  dni: string;
  email?: string;
  telefono: string;
  fecha_nacimiento?: string | null;
  direccion?: string | null;
  localidad: string;
  es_residente_funes: boolean;
  nivel_educativo: string;
  situacion_laboral_actual: string;
  disponibilidad_horaria: string;
  movilidad_propia: boolean;
  experiencia_resumen?: string | null;
  habilidades: string[];
  rubroIds: number[];
  avatar_url?: string | null;
  cvFile?: File;
}): Promise<{ success: boolean; message: string; perfilId?: string }> {
  const supabase = createClient();

  try {
    const { data: { user: adminUser } } = await supabase.auth.getUser();

    // Generar un id nuevo si no cuenta con auth directa
    const nuevoPerfilId = crypto.randomUUID();

    const insertPayload: Record<string, unknown> = {
      id: nuevoPerfilId,
      rol: 'postulante',
      nombre: data.nombre.trim(),
      apellido: data.apellido.trim(),
      dni: data.dni.trim(),
      telefono: data.telefono.trim(),
      fecha_nacimiento: data.fecha_nacimiento || null,
      direccion: data.direccion ? data.direccion.trim() : null,
      localidad: data.localidad.trim(),
      es_residente_funes: data.es_residente_funes,
      nivel_educativo: data.nivel_educativo,
      situacion_laboral_actual: data.situacion_laboral_actual,
      disponibilidad_horaria: data.disponibilidad_horaria,
      movilidad_propia: data.movilidad_propia,
      experiencia_resumen: data.experiencia_resumen ? data.experiencia_resumen.trim() : null,
      habilidades: data.habilidades,
      avatar_url: data.avatar_url || null,
      registro_asistido: true,
      creado_por_admin: adminUser?.id || null,
      activo: true,
    };

    const { error: insertError } = await supabase.from('perfil').insert(insertPayload as any);
    if (insertError) {
      console.error('Error insertando perfil asistido:', insertError);
      return { success: false, message: 'No se pudo registrar el legajo: ' + insertError.message };
    }

    // Insertar rubros de interés si se seleccionaron
    if (data.rubroIds && data.rubroIds.length > 0) {
      const rubroRows = data.rubroIds.map((rId) => ({
        perfil_id: nuevoPerfilId,
        rubro_id: rId,
      }));
      await supabase.from('perfil_rubros').insert(rubroRows);
    }

    // Si se adjuntó archivo de CV, subirlo a storage si está configurado
    if (data.cvFile) {
      try {
        const fileExt = data.cvFile.name.split('.').pop();
        const filePath = `${nuevoPerfilId}/cv_asistido_${Date.now()}.${fileExt}`;
        const { error: uploadErr } = await supabase.storage
          .from('postulantes-cvs')
          .upload(filePath, data.cvFile, { upsert: true });

        if (!uploadErr) {
          const { data: publicUrlData } = supabase.storage
            .from('postulantes-cvs')
            .getPublicUrl(filePath);

          await supabase.from('curriculums').insert({
            postulante_id: nuevoPerfilId,
            nombre_cv: 'CV Legajo Asistido',
            archivo_url: publicUrlData.publicUrl,
            es_principal: true,
            activo: true,
          });
        }
      } catch (cvErr) {
        console.warn('Advertencia al subir CV asistido:', cvErr);
      }
    }

    return { success: true, message: 'Legajo laboral registrado con éxito', perfilId: nuevoPerfilId };
  } catch (err) {
    console.error('Error inesperado en registrarPostulanteAsistido:', err);
    return { success: false, message: 'Error inesperado al crear el legajo.' };
  }
}

/**
 * Coordina una entrevista formal para una postulación y notifica al postulante
 */
export async function coordinarEntrevistaAdmin(params: {
  postulacionId: string;
  postulanteId: string;
  fecha: string;
  hora: string;
  modalidad: 'presencial' | 'virtual' | 'telefonica';
  lugar: string;
  entrevistador: string;
  notas: string;
}): Promise<{ success: boolean; message: string }> {
  const supabase = createClient();

  try {
    const fechaHoraIso = new Date(`${params.fecha}T${params.hora}:00`).toISOString();

    const { error } = await supabase
      .from('postulaciones')
      .update({
        estado: 'entrevista',
        fecha_entrevista: fechaHoraIso,
        modalidad_entrevista: params.modalidad,
        lugar_entrevista: params.lugar,
        entrevistador: params.entrevistador || null,
        notas_oficina_empleo: params.notas || null,
      })
      .eq('id', params.postulacionId);

    if (error) {
      return { success: false, message: 'Error actualizando postulación: ' + error.message };
    }

    // Crear notificación para el postulante con deduplicación
    try {
      await crearNotificacionDeduplicada({
        userId: params.postulanteId,
        titulo: 'Entrevista Municipal Coordinada',
        mensaje: `Fuiste citado a una entrevista (${params.modalidad.toUpperCase()}) para el ${params.fecha} a las ${params.hora}. Lugar/Contacto: ${params.lugar}.`,
        tipo: 'entrevista',
        link: '/postulante?tab=postulaciones&postulacionId=' + params.postulacionId,
        agrupadorKey: `entrevista_muni_${params.postulacionId}_${params.fecha}`,
      });
    } catch {
      // Ignorar si la tabla de notificaciones aún no fue migrada en el backend remoto
    }

    return { success: true, message: 'Entrevista agendada y registrada con éxito.' };
  } catch (err) {
    return { success: false, message: 'Error al coordinar entrevista.' };
  }
}

/**
 * Invita o sugiere a un postulante postularse a una oferta laboral activa
 */
export async function invitarPostulanteAOferta(params: {
  postulanteId: string;
  ofertaId: string;
  mensaje: string;
}): Promise<{ success: boolean; message: string }> {
  const supabase = createClient();

  try {
    // Obtener título de la oferta
    const { data: oferta } = await supabase
      .from('ofertas')
      .select('titulo')
      .eq('id', params.ofertaId)
      .single();

    const ofertaTitulo = oferta?.titulo || 'Oferta laboral activa';

    // Crear notificación deduplicada para el postulante
    const ok = await crearNotificacionDeduplicada({
      userId: params.postulanteId,
      titulo: 'Sugerencia de Empleo de la Oficina de Empleo',
      mensaje: `La Oficina de Empleo te invita a postularte a la búsqueda: "${ofertaTitulo}". Mensaje: ${params.mensaje}`,
      tipo: 'oferta',
      link: `/empleos/${params.ofertaId}`,
      agrupadorKey: `sugerencia_oferta_${params.postulanteId}_${params.ofertaId}`,
    });

    if (!ok) {
      console.warn('Aviso: no se pudo registrar la notificación de invitación.');
    }

    return { success: true, message: `Invitación enviada al postulante para la oferta "${ofertaTitulo}".` };
  } catch (err) {
    console.error('Error en invitarPostulanteAOferta:', err);
    return { success: false, message: 'Error al enviar la sugerencia.' };
  }
}

/**
 * Obtener historial detallado de todas las postulaciones de un postulante (exclusivo Admin)
 */
export async function getHistorialPostulanteAdmin(
  postulanteId: string
): Promise<{ data: PostulanteHistorialAdminItem[]; error: string | null }> {
  try {
    const supabase = createClient();

    // 1. Intentar RPC de la migración 015 si existe
    const { data: rpcData, error: rpcError } = await (supabase.rpc as any)(
      'obtener_historial_postulante_admin',
      { p_postulante_id: postulanteId }
    );

    if (!rpcError && rpcData) {
      return { data: (rpcData as unknown) as PostulanteHistorialAdminItem[], error: null };
    }

    // 2. Fallback estándar mediante SELECT con JOIN
    const { data, error } = await supabase
      .from('postulaciones')
      .select(`
        id,
        oferta_id,
        estado,
        mensaje_postulante,
        notas_oficina_empleo,
        fecha_derivacion,
        fecha_entrevista,
        modalidad_entrevista,
        lugar_entrevista,
        motivo_rechazo_empresa,
        fecha_rechazo_empresa,
        fecha_respuesta_empresa,
        created_at,
        updated_at,
        oferta:ofertas!postulaciones_oferta_id_fkey (
          id,
          titulo,
          empresa:empresas!ofertas_empresa_id_fkey (
            id,
            nombre_fantasia,
            razon_social,
            localidad
          )
        )
      `)
      .eq('postulante_id', postulanteId)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Error al obtener historial de postulaciones del admin:', error);
      return { data: [], error: error.message };
    }

    const formatted: PostulanteHistorialAdminItem[] = ((data || []) as any[]).map((p) => {
      const ofr = Array.isArray(p.oferta) ? p.oferta[0] : p.oferta;
      const emp = ofr?.empresa ? (Array.isArray(ofr.empresa) ? ofr.empresa[0] : ofr.empresa) : null;
      return {
        postulacion_id: p.id,
        oferta_id: p.oferta_id,
        oferta_titulo: ofr?.titulo || 'Oferta laboral',
        empresa_id: emp?.id || '',
        empresa_nombre: emp?.nombre_fantasia || emp?.razon_social || 'Empresa Empleadora',
        empresa_localidad: emp?.localidad || null,
        estado: p.estado,
        mensaje_postulante: p.mensaje_postulante,
        notas_oficina_empleo: p.notas_oficina_empleo,
        fecha_derivacion: p.fecha_derivacion,
        fecha_entrevista: p.fecha_entrevista,
        modalidad_entrevista: p.modalidad_entrevista,
        lugar_entrevista: p.lugar_entrevista,
        motivo_rechazo_empresa: p.motivo_rechazo_empresa,
        fecha_rechazo_empresa: p.fecha_rechazo_empresa,
        fecha_respuesta_empresa: p.fecha_respuesta_empresa,
        created_at: p.created_at,
        updated_at: p.updated_at,
      };
    });

    return { data: formatted, error: null };
  } catch (err: unknown) {
    console.error('Error inesperado en getHistorialPostulanteAdmin:', err);
    return {
      data: [],
      error: err instanceof Error ? err.message : 'Error al obtener el historial.',
    };
  }
}


export interface UpdateEmpresaAdminInput {
  id: string;
  cuit: string;
  razon_social: string;
  nombre_fantasia: string;
  persona_contacto: string;
  telefono: string;
  email_contacto: string;
  direccion?: string;
  localidad?: string;
  rubro?: string | null;
  sitio_web?: string | null;
  descripcion?: string | null;
}

/**
 * Actualiza la información fiscal y comercial de una empresa desde el panel administrativo.
 * Permite modificar campos bloqueados para la propia empresa (CUIT, Razón Social)
 * con validación de formato y unicidad de CUIT.
 */
export async function updateEmpresaAdmin(
  input: UpdateEmpresaAdminInput
): Promise<{ success: boolean; data?: Empresa; error?: string }> {
  try {
    const supabase = createClient();

    // 1. Sanitizaciones básicas
    const cleanCuit = input.cuit.trim().replace(/[-\s]/g, '');
    const cleanRazonSocial = input.razon_social.trim();
    const cleanNombreFantasia = input.nombre_fantasia.trim();
    const cleanPersonaContacto = input.persona_contacto.trim();
    const cleanTelefono = input.telefono.trim();
    const cleanEmail = input.email_contacto.trim().toLowerCase();

    if (!cleanCuit || !/^\d{11}$/.test(cleanCuit)) {
      return {
        success: false,
        error: 'El CUIT debe contener exactamente 11 dígitos numéricos.',
      };
    }

    if (!cleanRazonSocial) {
      return { success: false, error: 'La Razón Social es obligatoria.' };
    }

    if (!cleanNombreFantasia) {
      return { success: false, error: 'El Nombre de Fantasía o Comercial es obligatorio.' };
    }

    if (!cleanPersonaContacto) {
      return { success: false, error: 'La persona de contacto es obligatoria.' };
    }

    if (!cleanTelefono) {
      return { success: false, error: 'El teléfono de contacto es obligatorio.' };
    }

    if (!cleanEmail || !cleanEmail.includes('@')) {
      return { success: false, error: 'Debe ingresar un correo electrónico de contacto válido.' };
    }

    // 2. Validar que el CUIT no pertenezca a otra empresa distinta
    const { data: existingCuit, error: checkError } = await supabase
      .from('empresas')
      .select('id, cuit, razon_social')
      .eq('cuit', cleanCuit)
      .neq('id', input.id)
      .maybeSingle();

    if (checkError) {
      console.error('Error al verificar unicidad de CUIT:', checkError);
    } else if (existingCuit) {
      return {
        success: false,
        error: `El CUIT ${cleanCuit} ya se encuentra registrado por la empresa "${existingCuit.razon_social}".`,
      };
    }

    // 3. Ejecutar UPDATE sobre public.empresas
    const { data: updated, error: updateError } = await supabase
      .from('empresas')
      .update({
        cuit: cleanCuit,
        razon_social: cleanRazonSocial,
        nombre_fantasia: cleanNombreFantasia,
        persona_contacto: cleanPersonaContacto,
        telefono: cleanTelefono,
        email_contacto: cleanEmail,
        direccion: input.direccion?.trim() || 'Funes',
        localidad: input.localidad?.trim() || 'Funes',
        rubro: input.rubro?.trim() || null,
        sitio_web: input.sitio_web?.trim() || null,
        descripcion: input.descripcion?.trim() || null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', input.id)
      .select()
      .single();

    if (updateError) {
      console.error('Error al actualizar empresa desde admin:', updateError);
      return {
        success: false,
        error: updateError.message || 'Error al actualizar los datos de la empresa.',
      };
    }

    return {
      success: true,
      data: updated as Empresa,
    };
  } catch (err: unknown) {
    console.error('Error inesperado en updateEmpresaAdmin:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Error inesperado al guardar.',
    };
  }
}