-- ==============================================================================
-- MIGRACIÓN 025: BLINDAJE DE VISIBILIDAD DE OFERTAS PÚBLICAS Y ZONA HORARIA ARG
-- ==============================================================================
-- Portal Municipal de Empleo - Municipalidad de Funes
-- Estado: PENDIENTE DE EJECUCIÓN MANUAL EN SUPABASE SQL EDITOR
--
-- Contenido y Justificación Técnica:
-- 1. Reforzar RLS "ofertas_public_select_published" para que las ofertas de
--    empresas no aprobadas (pendientes o rechazadas) nunca sean legibles
--    públicamente por anon ni postulantes.
--    Nota: intencionalmente NO se restringe fecha_limite en SELECT para que los
--    postulantes conserven el detalle de ofertas vencidas en "Mis Postulaciones".
-- 2. Reforzar RLS "postulaciones_postulante_insert" para bloquear nuevas
--    postulaciones sobre ofertas vencidas (en horario de Argentina) o cuya
--    empresa no esté en estado 'aprobada'.
-- 3. Alinear a zona horaria America/Argentina/Buenos_Aires las funciones
--    set_default_fecha_limite_oferta(), renovar_oferta_empresa() y
--    verificar_vencimientos_notificaciones().
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- 1. POLÍTICA RLS DE LECTURA PÚBLICA DE OFERTAS (EXIGIR EMPRESA APROBADA)
-- ==============================================================================
DROP POLICY IF EXISTS "ofertas_public_select_published" ON public.ofertas;

CREATE POLICY "ofertas_public_select_published"
    ON public.ofertas FOR SELECT
    USING (
        (
            estado = 'publicada'::public.job_status
            AND deleted_at IS NULL
            AND EXISTS (
                SELECT 1
                FROM public.empresas e
                WHERE e.id = empresa_id
                  AND e.estado = 'aprobada'
            )
        )
        OR empresa_id = public.get_user_empresa_id()
        OR public.is_admin()
    );

-- ==============================================================================
-- 2. POLÍTICA RLS DE INSERCIÓN DE POSTULACIONES (EXIGIR VIGENCIA Y EMPRESA APROBADA)
-- ==============================================================================
DROP POLICY IF EXISTS "postulaciones_postulante_insert" ON public.postulaciones;

CREATE POLICY "postulaciones_postulante_insert"
    ON public.postulaciones FOR INSERT
    TO authenticated
    WITH CHECK (
        postulante_id = auth.uid()
        AND estado = 'postulado'::public.application_status
        AND EXISTS (
            SELECT 1
            FROM public.perfil p
            WHERE p.id = auth.uid()
              AND p.rol = 'postulante'::public.user_role
              AND p.activo = true
              AND p.deleted_at IS NULL
        )
        AND EXISTS (
            SELECT 1
            FROM public.ofertas o
            JOIN public.empresas e ON e.id = o.empresa_id
            WHERE o.id = oferta_id
              AND o.estado = 'publicada'::public.job_status
              AND o.deleted_at IS NULL
              AND e.estado = 'aprobada'
              AND (
                  o.fecha_limite IS NULL
                  OR o.fecha_limite >= (timezone('America/Argentina/Buenos_Aires', now()))::date
              )
        )
        AND (
            cv_id IS NULL
            OR EXISTS (
                SELECT 1
                FROM public.curriculums c
                WHERE c.id = cv_id
                  AND c.postulante_id = auth.uid()
                  AND c.activo = true
                  AND c.deleted_at IS NULL
            )
        )
    );

-- ==============================================================================
-- 3. TRIGGER DE FECHA LÍMITE POR DEFECTO EN HORARIO DE ARGENTINA
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.set_default_fecha_limite_oferta()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_hoy DATE := (timezone('America/Argentina/Buenos_Aires', now()))::date;
BEGIN
    IF NEW.fecha_limite IS NULL THEN
        NEW.fecha_limite := (v_hoy + INTERVAL '30 days')::date;
    END IF;
    RETURN NEW;
END;
$$;

-- ==============================================================================
-- 4. RPC DE RENOVACIÓN DE OFERTAS EN HORARIO DE ARGENTINA
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.renovar_oferta_empresa(p_oferta_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id UUID;
    v_empresa_id UUID;
    v_oferta_record RECORD;
    v_hoy DATE := (timezone('America/Argentina/Buenos_Aires', now()))::date;
    v_nueva_fecha DATE;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'No autenticado');
    END IF;

    -- Obtener la empresa del usuario
    SELECT id INTO v_empresa_id
    FROM public.empresas
    WHERE user_id = v_user_id
    LIMIT 1;

    IF v_empresa_id IS NULL THEN
        -- Verificar si es admin activo
        IF NOT EXISTS (
            SELECT 1
            FROM public.perfil
            WHERE id = v_user_id
              AND rol = 'admin'
              AND activo = true
        ) THEN
            RETURN jsonb_build_object('success', false, 'error', 'Empresa no encontrada o no autorizada');
        END IF;
    END IF;

    -- Obtener y validar la oferta
    SELECT * INTO v_oferta_record
    FROM public.ofertas
    WHERE id = p_oferta_id;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Oferta no encontrada');
    END IF;

    -- Si no es admin, validar que la oferta pertenezca a la empresa
    IF v_empresa_id IS NOT NULL AND v_oferta_record.empresa_id <> v_empresa_id THEN
        RETURN jsonb_build_object('success', false, 'error', 'No tienes permiso para renovar esta oferta');
    END IF;

    -- Calcular nueva fecha en horario de Argentina:
    -- si la fecha límite actual es futura, sumar 30 días a esa fecha; si ya venció o es hoy, sumar 30 días desde hoy
    IF v_oferta_record.fecha_limite IS NOT NULL AND v_oferta_record.fecha_limite > v_hoy THEN
        v_nueva_fecha := (v_oferta_record.fecha_limite + INTERVAL '30 days')::date;
    ELSE
        v_nueva_fecha := (v_hoy + INTERVAL '30 days')::date;
    END IF;

    UPDATE public.ofertas
    SET
        fecha_limite = v_nueva_fecha,
        estado = CASE WHEN estado IN ('finalizada', 'pausada') THEN 'publicada' ELSE estado END,
        deleted_at = NULL,
        updated_at = timezone('utc'::text, now())
    WHERE id = p_oferta_id;

    RETURN jsonb_build_object(
        'success', true,
        'nueva_fecha_limite', v_nueva_fecha,
        'mensaje', 'Oferta renovada exitosamente por 30 días'
    );
END;
$$;

REVOKE ALL ON FUNCTION public.renovar_oferta_empresa(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.renovar_oferta_empresa(UUID) TO authenticated, service_role;

-- ==============================================================================
-- 5. RPC DE NOTIFICACIONES DE VENCIMIENTO EN HORARIO DE ARGENTINA
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.verificar_vencimientos_notificaciones(p_user_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_rol TEXT;
    v_empresa_id UUID;
    v_count INTEGER := 0;
    r_oferta RECORD;
    v_hoy DATE := (timezone('America/Argentina/Buenos_Aires', now()))::date;
    v_limite_aviso DATE := v_hoy + 5;
    v_admins_notificados INTEGER := 0;
BEGIN
    IF p_user_id IS NULL THEN
        RETURN 0;
    END IF;

    SELECT rol INTO v_rol
    FROM public.perfil
    WHERE id = p_user_id;

    -- A) Caso Empresa: verificar ofertas propias
    IF v_rol = 'empresa' THEN
        SELECT id INTO v_empresa_id
        FROM public.empresas
        WHERE user_id = p_user_id;

        IF v_empresa_id IS NOT NULL THEN
            -- 1. Ofertas próximas a vencer (entre hoy y hoy + 5 días)
            FOR r_oferta IN
                SELECT id, titulo, fecha_limite
                FROM public.ofertas
                WHERE empresa_id = v_empresa_id
                  AND estado = 'publicada'
                  AND deleted_at IS NULL
                  AND fecha_limite IS NOT NULL
                  AND fecha_limite::DATE >= v_hoy
                  AND fecha_limite::DATE <= v_limite_aviso
            LOOP
                PERFORM public.crear_notificacion_deduplicada(
                    p_user_id,
                    'Oferta próxima a vencer',
                    'Tu oferta "' || r_oferta.titulo || '" vence el ' || to_char(r_oferta.fecha_limite::DATE, 'DD/MM/YYYY') || '. Podés renovarla por 30 días adicionales desde tu panel.',
                    'vencimiento',
                    '/empresa',
                    'vence_5d_' || r_oferta.id,
                    jsonb_build_object('oferta_id', r_oferta.id, 'fecha_limite', r_oferta.fecha_limite),
                    10
                );
                v_count := v_count + 1;
            END LOOP;

            -- 2. Ofertas vencidas (fecha_limite < hoy)
            FOR r_oferta IN
                SELECT id, titulo, fecha_limite
                FROM public.ofertas
                WHERE empresa_id = v_empresa_id
                  AND estado = 'publicada'
                  AND deleted_at IS NULL
                  AND fecha_limite IS NOT NULL
                  AND fecha_limite::DATE < v_hoy
            LOOP
                PERFORM public.crear_notificacion_deduplicada(
                    p_user_id,
                    'Oferta vencida',
                    'Tu búsqueda "' || r_oferta.titulo || '" ha cumplido su fecha límite (' || to_char(r_oferta.fecha_limite::DATE, 'DD/MM/YYYY') || '). Revisá los candidatos o renová la publicación.',
                    'vencimiento',
                    '/empresa',
                    'vencida_' || r_oferta.id,
                    jsonb_build_object('oferta_id', r_oferta.id, 'fecha_limite', r_oferta.fecha_limite),
                    30
                );
                v_count := v_count + 1;
            END LOOP;
        END IF;

    -- B) Caso Administrador: verificar resumen de ofertas por vencer de empresas aprobadas
    ELSIF v_rol = 'admin' THEN
        SELECT count(*) INTO v_admins_notificados
        FROM public.ofertas o
        JOIN public.empresas e ON e.id = o.empresa_id
        WHERE o.estado = 'publicada'
          AND o.deleted_at IS NULL
          AND e.estado = 'aprobada'
          AND o.fecha_limite IS NOT NULL
          AND o.fecha_limite::DATE >= v_hoy
          AND o.fecha_limite::DATE <= v_limite_aviso;

        IF v_admins_notificados > 0 THEN
            PERFORM public.crear_notificacion_deduplicada(
                p_user_id,
                'Ofertas próximas a vencer',
                'Hay ' || v_admins_notificados || ' oferta(s) laboral(es) que vencerán en los próximos 5 días.',
                'vencimiento',
                '/admin?tab=ofertas',
                'admin_resumen_vence_' || to_char(v_hoy, 'YYYY_MM_DD'),
                jsonb_build_object('cantidad', v_admins_notificados),
                1
            );
            v_count := v_count + 1;
        END IF;
    END IF;

    RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.verificar_vencimientos_notificaciones(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verificar_vencimientos_notificaciones(UUID) TO authenticated, service_role;

COMMIT;
