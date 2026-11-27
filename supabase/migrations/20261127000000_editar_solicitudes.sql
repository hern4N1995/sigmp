-- Permite que quien envió una solicitud corrija el motivo, la descripción y la
-- urgencia mientras la solicitud siga "en espera" (nadie de Sistemas la tomó).
-- Al editarla se registra la fecha de edición y vuelve a quedar "sin revisar",
-- para que los administradores la vean resaltada otra vez en el listado.
ALTER TABLE public.solicitudes
  ADD COLUMN IF NOT EXISTS editada_en TIMESTAMPTZ;

DROP POLICY IF EXISTS "Employees edit own solicitudes en espera" ON public.solicitudes;
CREATE POLICY "Employees edit own solicitudes en espera"
ON public.solicitudes
FOR UPDATE
TO authenticated
USING (auth.uid() = usuario_id AND estado::text = 'en_espera')
WITH CHECK (auth.uid() = usuario_id AND estado::text = 'en_espera');

CREATE OR REPLACE FUNCTION public.restringir_solicitud_no_admin()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  unidad_usuario UUID;
  columnas_cancelacion TEXT[] := ARRAY['estado', 'motivo_cancelacion', 'asignado_a'];
  columnas_edicion TEXT[] := ARRAY[
    'motivo', 'descripcion', 'urgencia', 'editada_en', 'revisada_en', 'revisada_por'
  ];
BEGIN
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'administrador') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.estado::text <> 'en_espera' THEN
      RAISE EXCEPTION 'Las solicitudes nuevas deben crearse en espera'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.asignado_a IS NOT NULL
      OR NEW.colaborador_id IS NOT NULL
      OR NEW.resolucion IS NOT NULL
      OR NEW.motivo_pausa_id IS NOT NULL
      OR NEW.motivo_pausa_detalle IS NOT NULL
      OR NEW.motivo_cancelacion IS NOT NULL
      OR NEW.fecha_finalizacion IS NOT NULL THEN
      RAISE EXCEPTION 'Solo un administrador puede cargar datos de gestión de la solicitud'
        USING ERRCODE = '42501';
    END IF;

    SELECT unidad_id INTO unidad_usuario FROM public.profiles WHERE id = auth.uid();
    IF NEW.unidad_id IS DISTINCT FROM unidad_usuario THEN
      RAISE EXCEPTION 'La solicitud debe corresponder a tu unidad'
        USING ERRCODE = '42501';
    END IF;

    IF char_length(btrim(NEW.motivo)) NOT BETWEEN 3 AND 120
      OR char_length(btrim(NEW.descripcion)) NOT BETWEEN 5 AND 1000 THEN
      RAISE EXCEPTION 'El motivo o la descripción no tienen una longitud válida'
        USING ERRCODE = '23514';
    END IF;

    NEW.fecha_creacion := now();
    NEW.editada_en := NULL;
    RETURN NEW;
  END IF;

  -- UPDATE (1): editar una solicitud propia que sigue en espera.
  IF OLD.estado::text = 'en_espera' AND NEW.estado::text = 'en_espera' THEN
    IF char_length(btrim(NEW.motivo)) NOT BETWEEN 3 AND 120
      OR char_length(btrim(NEW.descripcion)) NOT BETWEEN 5 AND 1000 THEN
      RAISE EXCEPTION 'El motivo o la descripción no tienen una longitud válida'
        USING ERRCODE = '23514';
    END IF;

    NEW.editada_en := now();
    NEW.revisada_en := NULL;
    NEW.revisada_por := NULL;

    IF (to_jsonb(NEW) - columnas_edicion) IS DISTINCT FROM (to_jsonb(OLD) - columnas_edicion) THEN
      RAISE EXCEPTION 'Solo podés modificar el motivo, la descripción y la urgencia'
        USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
  END IF;

  -- UPDATE (2): cancelar una solicitud en espera o en proceso.
  IF NEW.estado::text <> 'cancelado'
    OR OLD.estado::text NOT IN ('en_espera', 'en_proceso') THEN
    RAISE EXCEPTION 'Solo podés editar solicitudes en espera o cancelar solicitudes en espera o en proceso'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.motivo_cancelacion IS NULL
    OR char_length(btrim(NEW.motivo_cancelacion)) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'El motivo de cancelación no tiene una longitud válida'
      USING ERRCODE = '23514';
  END IF;

  -- El trigger de asignación toma como responsable a quien cambia el estado;
  -- al cancelar un empleado no corresponde, así que se conserva el anterior.
  NEW.asignado_a := OLD.asignado_a;

  IF (to_jsonb(NEW) - columnas_cancelacion) IS DISTINCT FROM (to_jsonb(OLD) - columnas_cancelacion) THEN
    RAISE EXCEPTION 'Al cancelar solo se puede indicar el motivo de cancelación'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.restringir_solicitud_no_admin() FROM PUBLIC, anon, authenticated;
