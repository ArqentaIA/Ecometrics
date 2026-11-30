# Roadmap — Rediseño UX/UI industrial (nov 2026)

Alcance: presentación e interacción. Sin cambios en datos, permisos, rutas ni cálculos.

- [x] Sistema visual (paleta, tipografía, radios, tablas, botones, estados) y navegación
- [x] Dashboard — Balance de materiales
- [x] Captura — Recepción de materiales
- [x] Registros
- [x] Reportes (historial, preparación, vista previa)
- [x] Tracking — Control de rutas
- [x] Tokens, acceso y vistas públicas
- [x] Verificación a 1440 / 1280 / 1024 / 768 / 390 px de las pantallas sin sesión (acceso, verificación, operador, acceso público)
- [ ] Verificación con sesión de Dashboard, Captura, Registros, Reportes, Tracking y Tokens en los cinco anchos (no hay acceso automático a cuentas de este backend)
- [ ] Dependencia de datos: filtro por cliente en Dashboard (hoy solo al preparar reporte); fecha de señal GPS real en Tracking
- [ ] Ajustar composición con las imágenes de referencia (Dashboard, Captura, Tracking) cuando el usuario las adjunte

## Abierto (requiere decisión o acceso del usuario)
- [ ] Probar con sesión iniciada Captura, Registros, Reportes e Importación (no hay acceso automático a cuentas de este backend)
- [ ] Decidir permisos: rol "administrador" no tiene lectura global ni puede anular operaciones de otros usuarios (RLS)
- [ ] Decidir qué hacer con las 5 capturas de prueba y el cliente "CLIENTE PRUEBA FASE2" (incluye las 3 coincidencias de aluminio bote)
- [ ] Triggers de la Fase 2 (cliente obligatorio / inmutable) siguen sin aplicarse
- [ ] Edición de cantidades de una operación ya guardada (hoy: anular y volver a capturar)
- [ ] Revisar etiquetas de variación porcentual y participaciones (periodos y denominadores)
