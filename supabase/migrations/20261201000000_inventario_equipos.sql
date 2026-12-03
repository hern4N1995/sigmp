-- Inventario de equipos (PC, notebooks, impresoras, escáneres, routers, etc.)
-- con historial automático de cambios. Solo los administradores pueden verlo
-- y modificarlo.

CREATE TABLE IF NOT EXISTS public.equipos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  numero INTEGER GENERATED ALWAYS AS IDENTITY UNIQUE,
  tipo TEXT NOT NULL CHECK (
    tipo IN ('pc', 'notebook', 'impresora', 'escaner', 'router', 'ups', 'monitor', 'otro')
  ),
  codigo TEXT,
  modelo TEXT,
  procesador TEXT,
  ram TEXT,
  almacenamiento TEXT,
  sistema_operativo TEXT,
  otros_componentes TEXT,
  unidad_id UUID REFERENCES public.unidades(id) ON DELETE SET NULL,
  -- Nombre del sector tal como venía en la planilla, por si no se pudo vincular.
  sector_original TEXT,
  usuario_asignado TEXT,
  alquilado BOOLEAN NOT NULL DEFAULT false,
  ip TEXT,
  observaciones TEXT,
  activo BOOLEAN NOT NULL DEFAULT true,
  origen TEXT NOT NULL DEFAULT 'manual' CHECK (origen IN ('manual', 'importacion')),
  -- Columnas transitorias: quien modifica el equipo puede indicar una nota y la
  -- solicitud que originó el cambio. El trigger las pasa al historial y las
  -- vuelve a dejar vacías, así que nunca quedan guardadas en el equipo.
  nota_cambio TEXT,
  cambio_solicitud_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid()
);

CREATE INDEX IF NOT EXISTS equipos_unidad_idx ON public.equipos (unidad_id);
CREATE INDEX IF NOT EXISTS equipos_codigo_idx ON public.equipos (lower(codigo));

CREATE TABLE IF NOT EXISTS public.equipo_movimientos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  equipo_id UUID NOT NULL REFERENCES public.equipos(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL CHECK (
    tipo IN (
      'alta', 'importacion', 'edicion', 'cambio_componente', 'traslado',
      'cambio_usuario', 'baja', 'reactivacion'
    )
  ),
  -- { "campo": { "antes": ..., "despues": ... } }
  cambios JSONB NOT NULL DEFAULT '{}'::jsonb,
  detalle TEXT,
  solicitud_id UUID REFERENCES public.solicitudes(id) ON DELETE SET NULL,
  realizado_por UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS equipo_movimientos_equipo_idx
  ON public.equipo_movimientos (equipo_id, created_at DESC);
CREATE INDEX IF NOT EXISTS equipo_movimientos_solicitud_idx
  ON public.equipo_movimientos (solicitud_id);

-- Alta: registra el ingreso del equipo (manual o por importación).
CREATE OR REPLACE FUNCTION public.equipo_registrar_alta()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.equipo_movimientos (equipo_id, tipo, detalle, solicitud_id, realizado_por)
  VALUES (
    NEW.id,
    CASE WHEN NEW.origen = 'importacion' THEN 'importacion' ELSE 'alta' END,
    COALESCE(
      NULLIF(btrim(NEW.nota_cambio), ''),
      CASE WHEN NEW.origen = 'importacion' THEN 'Importado desde la planilla de inventario' END
    ),
    NEW.cambio_solicitud_id,
    auth.uid()
  );
  RETURN NULL;
END;
$$;

-- Modificación: compara los campos relevantes y deja un movimiento con el
-- detalle de qué cambió.
CREATE OR REPLACE FUNCTION public.equipo_registrar_cambios()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  campos TEXT[] := ARRAY[
    'tipo', 'codigo', 'modelo', 'procesador', 'ram', 'almacenamiento',
    'sistema_operativo', 'otros_componentes', 'usuario_asignado', 'alquilado',
    'ip', 'observaciones', 'activo'
  ];
  componentes TEXT[] := ARRAY[
    'procesador', 'ram', 'almacenamiento', 'sistema_operativo', 'otros_componentes'
  ];
  campo TEXT;
  antes JSONB := to_jsonb(OLD);
  despues JSONB := to_jsonb(NEW);
  cambios JSONB := '{}'::jsonb;
  tipo_movimiento TEXT := 'edicion';
  nota TEXT := NULLIF(btrim(NEW.nota_cambio), '');
BEGIN
  NEW.updated_at := now();

  FOREACH campo IN ARRAY campos LOOP
    IF antes -> campo IS DISTINCT FROM despues -> campo THEN
      cambios := cambios || jsonb_build_object(
        campo, jsonb_build_object('antes', antes -> campo, 'despues', despues -> campo)
      );
    END IF;
  END LOOP;

  IF OLD.unidad_id IS DISTINCT FROM NEW.unidad_id THEN
    cambios := cambios || jsonb_build_object(
      'unidad',
      jsonb_build_object(
        'antes', COALESCE((SELECT nombre FROM public.unidades WHERE id = OLD.unidad_id), OLD.sector_original),
        'despues', (SELECT nombre FROM public.unidades WHERE id = NEW.unidad_id)
      )
    );
  END IF;

  IF cambios <> '{}'::jsonb OR nota IS NOT NULL THEN
    IF cambios ? 'activo' THEN
      tipo_movimiento := CASE WHEN NEW.activo THEN 'reactivacion' ELSE 'baja' END;
    ELSIF cambios ? 'unidad' THEN
      tipo_movimiento := 'traslado';
    ELSIF EXISTS (SELECT 1 FROM unnest(componentes) AS c WHERE cambios ? c) THEN
      tipo_movimiento := 'cambio_componente';
    ELSIF cambios ? 'usuario_asignado' THEN
      tipo_movimiento := 'cambio_usuario';
    END IF;

    INSERT INTO public.equipo_movimientos (
      equipo_id, tipo, cambios, detalle, solicitud_id, realizado_por
    )
    VALUES (NEW.id, tipo_movimiento, cambios, nota, NEW.cambio_solicitud_id, auth.uid());
  END IF;

  NEW.nota_cambio := NULL;
  NEW.cambio_solicitud_id := NULL;
  RETURN NEW;
END;
$$;

-- En el alta, el trigger AFTER necesita leer la nota; luego se vacía con un
-- UPDATE que no genera movimiento (no cambia ningún campo controlado).
-- Los triggers AFTER INSERT corren en orden alfabético: primero
-- equipos_registrar_alta y después equipos_vaciar_transitorios.
CREATE OR REPLACE FUNCTION public.equipo_vaciar_transitorios()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.nota_cambio IS NOT NULL OR NEW.cambio_solicitud_id IS NOT NULL THEN
    UPDATE public.equipos
    SET nota_cambio = NULL, cambio_solicitud_id = NULL
    WHERE id = NEW.id;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS equipos_registrar_alta ON public.equipos;
CREATE TRIGGER equipos_registrar_alta
AFTER INSERT ON public.equipos
FOR EACH ROW EXECUTE FUNCTION public.equipo_registrar_alta();

DROP TRIGGER IF EXISTS equipos_vaciar_transitorios ON public.equipos;
CREATE TRIGGER equipos_vaciar_transitorios
AFTER INSERT ON public.equipos
FOR EACH ROW EXECUTE FUNCTION public.equipo_vaciar_transitorios();

DROP TRIGGER IF EXISTS equipos_registrar_cambios ON public.equipos;
CREATE TRIGGER equipos_registrar_cambios
BEFORE UPDATE ON public.equipos
FOR EACH ROW EXECUTE FUNCTION public.equipo_registrar_cambios();

REVOKE EXECUTE ON FUNCTION public.equipo_registrar_alta() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.equipo_registrar_cambios() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.equipo_vaciar_transitorios() FROM PUBLIC, anon, authenticated;

-- Permisos: solo administradores.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.equipos TO authenticated;
GRANT SELECT ON public.equipo_movimientos TO authenticated;
GRANT ALL ON public.equipos, public.equipo_movimientos TO service_role;

ALTER TABLE public.equipos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.equipo_movimientos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage equipos" ON public.equipos;
CREATE POLICY "Admins manage equipos" ON public.equipos
FOR ALL TO authenticated
USING (public.has_role(auth.uid(), 'administrador'))
WITH CHECK (public.has_role(auth.uid(), 'administrador'));

-- El historial se escribe solo desde los triggers; los administradores lo leen.
DROP POLICY IF EXISTS "Admins view equipo_movimientos" ON public.equipo_movimientos;
CREATE POLICY "Admins view equipo_movimientos" ON public.equipo_movimientos
FOR SELECT TO authenticated
USING (public.has_role(auth.uid(), 'administrador'));
