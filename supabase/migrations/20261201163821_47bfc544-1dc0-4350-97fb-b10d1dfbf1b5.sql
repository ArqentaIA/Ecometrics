ALTER TABLE public.material_captures DISABLE TRIGGER USER;

UPDATE public.material_captures
SET status_previo = status,
    confirmado_previo = is_confirmed,
    status = 'anulado',
    is_confirmed = false,
    anulado_at = now(),
    anulado_motivo = 'Duplicado de Archivo muerto 8,890 kg; se conserva la operación del 9 de septiembre (limpieza de datos, 1 dic 2026)'
WHERE id = 'e8b6eefb-8d69-4e41-8d12-419509576d8f'
  AND status <> 'anulado';

ALTER TABLE public.material_captures ENABLE TRIGGER USER;