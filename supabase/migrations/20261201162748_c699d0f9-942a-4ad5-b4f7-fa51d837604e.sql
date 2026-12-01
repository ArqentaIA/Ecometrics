-- system_parameters: lectura solo para cuentas con rol de trabajo asignado
DROP POLICY IF EXISTS "Authenticated can read parameters" ON public.system_parameters;

CREATE POLICY "Assigned roles can read parameters"
ON public.system_parameters
FOR SELECT
TO authenticated
USING (
  (SELECT public.is_global_role((SELECT auth.uid())))
  OR (SELECT public.has_role((SELECT auth.uid()), 'operador'::public.app_role))
  OR (SELECT public.has_role((SELECT auth.uid()), 'supervisor'::public.app_role))
);

-- plantillas: la subida queda solo en la regla existente de Administrador/Dirección
DROP POLICY IF EXISTS "Authenticated upload to plantillas" ON storage.objects;