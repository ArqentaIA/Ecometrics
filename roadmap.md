# Roadmap — Etapa de corrección de datos (nov 2026)

Alcance: solo datos. Sin rediseño, sin Tracking (apartado 12 omitido).

- [x] Migración aditiva: unidad explícita, anulación reversible, contenido canónico de reportes, corrección de trigger de kg netos
- [x] Motor único basado en los valores aplicados de cada operación (kg vs piezas, merma, rendimiento, precio cero vs pendiente)
- [x] Captura: nueva operación con identidad estable, sin arrastre entre cliente/periodo, anti-duplicado, errores visibles
- [x] Registros: totales del periodo completos (>100), CO₂e en kg/t correctos, anular/recuperar/confirmar por identidad
- [x] Dashboard y vistas públicas: mismos cálculos, estados de carga/error, etiquetas de unidad
- [x] Reportes: vista previa ≠ emisión, hash canónico completo, verificación en 3 niveles
- [x] Pruebas automáticas de los casos de aceptación (src/test/datos.test.ts)
- [x] Importación Excel/CSV: archivo → validación → vista previa → incidencias → borrador → confirmación
- [x] Exportar CSV y reporte PDF solo para Administrador y Dirección

## Abierto (requiere decisión o acceso del usuario)
- [ ] Probar con sesión iniciada Captura, Registros, Reportes e Importación (no hay acceso automático a cuentas de este backend)
- [ ] Decidir permisos: rol "administrador" no tiene lectura global ni puede anular operaciones de otros usuarios (RLS)
- [ ] Decidir qué hacer con las 5 capturas de prueba y el cliente "CLIENTE PRUEBA FASE2" (incluye las 3 coincidencias de aluminio bote)
- [ ] Triggers de la Fase 2 (cliente obligatorio / inmutable) siguen sin aplicarse
- [ ] Edición de cantidades de una operación ya guardada (hoy: anular y volver a capturar)
- [ ] Revisar etiquetas de variación porcentual y participaciones (periodos y denominadores)
