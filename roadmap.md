# Roadmap — Flujos de trabajo (nov 2026)

Alcance: recorrido Acceso → Captura → Registros → Dashboard → Reportes. Sin cambios en cálculos, datos guardados ni reportes emitidos.

- [x] Acceso y menú: operador entra a Captura; menú en orden de trabajo
- [x] Captura: un solo botón de guardar siempre visible, proveedor general visible, buscador, enlace a Registros
- [x] Registros: pestañas con conteo, filtro por cliente, años según los datos
- [x] Dashboard: selector de cliente, «Año completo», «Solo con movimiento»
- [x] Reportes: preparar desde Reportes, abrir un reporte emitido, ocultar lo que el rol no puede usar

## Rediseño «sala de control oscura» (nov 2026)
- [x] Tema oscuro en toda la plataforma (logotipos sobre placa clara; reportes y PDF siguen en blanco)
- [x] Dashboard con indicadores clave grandes y gráficas (mensual, ranking de materiales, valor económico)
- [x] Ajustar Dashboard a la referencia «Panel ejecutivo de inteligencia industrial»: jerarquía compacta, tendencias y verificación visual con ejemplos temporales (sin sesión real)
- [ ] Llevar Captura, Registros, Reportes y enlaces públicos al mismo nivel (indicadores y gráficas) cuando el usuario apruebe el Dashboard

## Abierto (requiere decisión o acceso del usuario)
- [ ] Probar con una cuenta real Dashboard, Captura, Registros, Reportes, Tracking, Tokens e Importación (solo se probaron con datos de ejemplo simulados; no hay acceso automático a cuentas de este backend)
- [ ] Decidir si el rol Operador debe poder guardar capturas (hoy la pantalla se lo impide: canConfirmCapture = false)
- [ ] Decidir permisos: rol "administrador" no tiene lectura global ni puede anular operaciones de otros usuarios (RLS)
- [ ] Decidir qué hacer con las 5 capturas de prueba y el cliente "CLIENTE PRUEBA FASE2" (incluye las 3 coincidencias de aluminio bote)
- [ ] Triggers de la Fase 2 (cliente obligatorio / inmutable) siguen sin aplicarse
- [ ] Edición de cantidades de una operación ya guardada (hoy: anular y volver a capturar)
- [ ] Revisar etiquetas de variación porcentual y participaciones (periodos y denominadores)
- [ ] Ajustar composición de Captura y Tracking cuando el usuario adjunte sus referencias y confirme el alcance
- [ ] Fecha de señal GPS real en Tracking
