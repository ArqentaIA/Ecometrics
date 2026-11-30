-- 1. Unidad explícita por material y por operación
ALTER TABLE public.material_catalog ADD COLUMN IF NOT EXISTS unidad text NOT NULL DEFAULT 'kg';
ALTER TABLE public.material_catalog DROP CONSTRAINT IF EXISTS material_catalog_unidad_chk;
ALTER TABLE public.material_catalog ADD CONSTRAINT material_catalog_unidad_chk CHECK (unidad IN ('kg','pza'));

ALTER TABLE public.material_captures
  ADD COLUMN IF NOT EXISTS unidad text NOT NULL DEFAULT 'kg',
  ADD COLUMN IF NOT EXISTS anulado_at timestamptz,
  ADD COLUMN IF NOT EXISTS anulado_por uuid,
  ADD COLUMN IF NOT EXISTS anulado_motivo text,
  ADD COLUMN IF NOT EXISTS status_previo text,
  ADD COLUMN IF NOT EXISTS confirmado_previo boolean;
ALTER TABLE public.material_captures DROP CONSTRAINT IF EXISTS material_captures_unidad_chk;
ALTER TABLE public.material_captures ADD CONSTRAINT material_captures_unidad_chk CHECK (unidad IN ('kg','pza'));

-- Clasificación inicial (sin disparar auditoría: no hay usuario autenticado en la migración)
ALTER TABLE public.material_catalog DISABLE TRIGGER USER;
UPDATE public.material_catalog SET unidad = 'pza' WHERE code = 'BATERIAS';
ALTER TABLE public.material_catalog ENABLE TRIGGER USER;

ALTER TABLE public.material_captures DISABLE TRIGGER USER;
UPDATE public.material_captures SET unidad = 'pza' WHERE material_code = 'BATERIAS';
ALTER TABLE public.material_captures ENABLE TRIGGER USER;

-- 2. Validación de captura: sin doble conversión porcentual, piezas sin masa neta,
--    históricos de materiales inactivos editables en estado (anular/recuperar)
CREATE OR REPLACE FUNCTION public.validate_material_capture()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  _unidad text;
  _activo boolean;
BEGIN
  IF NEW.kg_brutos < 0 THEN
    RAISE EXCEPTION 'La cantidad no puede ser negativa: %', NEW.kg_brutos;
  END IF;

  IF NEW.material_code IS NULL OR trim(NEW.material_code) = '' THEN
    RAISE EXCEPTION 'material_code no puede estar vacío';
  END IF;

  IF TG_OP = 'INSERT' OR NEW.material_code IS DISTINCT FROM OLD.material_code THEN
    SELECT unidad, is_active INTO _unidad, _activo
    FROM public.material_catalog WHERE code = NEW.material_code;
    IF NOT FOUND OR _activo IS NOT TRUE THEN
      RAISE EXCEPTION 'material_code inválido o inactivo: %', NEW.material_code;
    END IF;
    NEW.unidad := _unidad;
  END IF;

  IF NEW.unidad = 'pza' THEN
    IF NEW.kg_brutos <> trunc(NEW.kg_brutos) THEN
      RAISE EXCEPTION 'La cantidad en piezas debe ser un número entero: %', NEW.kg_brutos;
    END IF;
    NEW.kg_netos := 0;
  ELSIF NEW.yield_applied IS NOT NULL AND NEW.kg_netos IS NULL THEN
    -- yield_applied se guarda como fracción (0.93 = 93 %)
    NEW.kg_netos := NEW.kg_brutos * NEW.yield_applied;
  END IF;

  RETURN NEW;
END;
$function$;

-- 3. Resumen público: calculado con los valores aplicados de cada operación
CREATE OR REPLACE FUNCTION public.get_confirmed_captures_summary(_year integer, _token text)
 RETURNS TABLE(material_code text, month integer, kg_brutos numeric, kg_netos numeric, result_arboles numeric, result_co2 numeric, result_energia numeric, result_agua numeric, result_economic_impact numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT
    mc.material_code,
    mc.month,
    SUM(mc.kg_brutos)::numeric,
    SUM(CASE WHEN mc.unidad = 'pza' THEN 0 ELSE mc.kg_brutos * COALESCE(mc.yield_applied, 0) END)::numeric,
    SUM(CASE WHEN mc.unidad = 'pza' OR mc.impacto_pendiente OR NOT COALESCE(mc.uses_arboles, false) THEN 0
             ELSE mc.kg_brutos * COALESCE(mc.yield_applied, 0) * COALESCE(mc.factor_arboles_applied, 0) END)::numeric,
    SUM(CASE WHEN mc.unidad = 'pza' OR mc.impacto_pendiente OR NOT COALESCE(mc.uses_co2, false) THEN 0
             ELSE mc.kg_brutos * COALESCE(mc.yield_applied, 0) * COALESCE(mc.factor_co2_applied, 0) END)::numeric,
    SUM(CASE WHEN mc.unidad = 'pza' OR mc.impacto_pendiente OR NOT COALESCE(mc.uses_energia, false) THEN 0
             ELSE mc.kg_brutos * COALESCE(mc.yield_applied, 0) * COALESCE(mc.factor_energia_applied, 0) END)::numeric,
    SUM(CASE WHEN mc.unidad = 'pza' OR mc.impacto_pendiente OR NOT COALESCE(mc.uses_agua, false) THEN 0
             ELSE mc.kg_brutos * COALESCE(mc.yield_applied, 0) * COALESCE(mc.factor_agua_applied, 0) END)::numeric,
    SUM(mc.kg_brutos * COALESCE(mc.cost_per_kg_applied, 0))::numeric
  FROM public.material_captures mc
  WHERE mc.is_confirmed = true
    AND mc.status <> 'anulado'
    AND mc.year = _year
    AND EXISTS (
      SELECT 1 FROM public.public_tokens pt
      WHERE pt.token = _token
        AND pt.activo = true
        AND (pt.fecha_vencimiento IS NULL OR pt.fecha_vencimiento > CURRENT_DATE)
    )
  GROUP BY mc.material_code, mc.month
$function$;

-- 4. Catálogo público con unidad
DROP FUNCTION IF EXISTS public.get_public_material_catalog(text);
CREATE FUNCTION public.get_public_material_catalog(_token text)
 RETURNS TABLE(code text, name text, family text, default_yield numeric, yield_min numeric, yield_max numeric, yield_loss_reason text, factor_arboles numeric, factor_co2 numeric, factor_energia numeric, factor_agua numeric, uses_arboles boolean, uses_co2 boolean, uses_energia boolean, uses_agua boolean, is_active boolean, display_order integer, yield_source text, factors_source text, unidad text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT
    mc.code, mc.name, mc.family, mc.default_yield,
    mc.yield_min, mc.yield_max, mc.yield_loss_reason,
    mc.factor_arboles, mc.factor_co2, mc.factor_energia, mc.factor_agua,
    mc.uses_arboles, mc.uses_co2, mc.uses_energia, mc.uses_agua,
    mc.is_active, mc.display_order, mc.yield_source, mc.factors_source, mc.unidad
  FROM public.material_catalog mc
  WHERE mc.is_active = true
    AND EXISTS (
      SELECT 1 FROM public.public_tokens pt
      WHERE pt.token = _token
        AND pt.activo = true
        AND (pt.fecha_vencimiento IS NULL OR pt.fecha_vencimiento > CURRENT_DATE)
    )
  ORDER BY mc.display_order
$function$;
GRANT EXECUTE ON FUNCTION public.get_public_material_catalog(text) TO anon, authenticated, service_role;

-- 5. Reportes: contenido reconstruible y versión de hash
ALTER TABLE public.report_audit_log
  ADD COLUMN IF NOT EXISTS contenido_canonico text,
  ADD COLUMN IF NOT EXISTS hash_version integer NOT NULL DEFAULT 1;

CREATE OR REPLACE FUNCTION public.verify_report_integrity(_folio text)
 RETURNS TABLE(hash_version integer, contenido_disponible boolean, datos_integros boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT
    r.hash_version,
    r.contenido_canonico IS NOT NULL,
    CASE WHEN r.contenido_canonico IS NULL THEN NULL
         ELSE encode(sha256(convert_to(r.contenido_canonico, 'UTF8')), 'hex') = r.hash_sha256 END
  FROM public.report_audit_log r
  WHERE r.folio = _folio
  LIMIT 1
$function$;
GRANT EXECUTE ON FUNCTION public.verify_report_integrity(text) TO anon, authenticated, service_role;