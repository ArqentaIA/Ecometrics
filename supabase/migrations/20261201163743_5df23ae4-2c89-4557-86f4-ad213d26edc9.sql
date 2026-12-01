ALTER TABLE public.material_captures DISABLE TRIGGER USER;

UPDATE public.material_captures mc
SET status_previo = mc.status,
    confirmado_previo = mc.is_confirmed,
    status = 'anulado',
    is_confirmed = false,
    anulado_at = now(),
    anulado_motivo = 'Operación de cliente de prueba (limpieza de datos, 1 dic 2026)'
FROM public.clientes c
WHERE c.id = mc.cliente_id
  AND c.nombre = 'CLIENTE PRUEBA FASE2'
  AND mc.status <> 'anulado';

UPDATE public.material_captures
SET status_previo = status,
    confirmado_previo = is_confirmed,
    status = 'anulado',
    is_confirmed = false,
    anulado_at = now(),
    anulado_motivo = 'Importación Excel de marzo sin confirmar que repite capturas confirmadas (limpieza de datos, 1 dic 2026)'
WHERE capture_origin = 'excel_upload'
  AND is_confirmed = false
  AND status = 'pendiente'
  AND month = 3 AND year = 2026;

UPDATE public.material_captures
SET status_previo = status,
    confirmado_previo = is_confirmed,
    status = 'anulado',
    is_confirmed = false,
    anulado_at = now(),
    anulado_motivo = 'Duplicado de Archivo muerto 7,770 kg guardado 21 s después; se conserva la operación a $2.75 (limpieza de datos, 1 dic 2026)'
WHERE id = 'a91bd5e4-710a-4bcf-99b3-e697f5d7563c'
  AND status <> 'anulado';

ALTER TABLE public.material_captures ENABLE TRIGGER USER;