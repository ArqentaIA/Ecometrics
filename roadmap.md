# Roadmap — Flujos de trabajo (nov 2026)

Alcance: recorrido Acceso → Captura → Registros → Dashboard → Reportes. Sin cambios en cálculos, datos guardados ni reportes emitidos.

- [x] Acceso y menú: operador entra a Captura; menú en orden de trabajo
- [x] Captura: un solo botón de guardar siempre visible, proveedor general visible, buscador, enlace a Registros
- [x] Registros: selector de estado con conteo, filtro por cliente, años según los datos
- [x] Dashboard: selector de cliente, «Año completo», «Solo con movimiento»
- [x] Reportes: preparar desde Reportes, abrir un reporte emitido, ocultar lo que el rol no puede usar

## Recuperar apariencia anterior a todos los rediseños
- [x] Restaurar fondos, colores, tipografía, navegación y distribución anteriores en todas las pantallas.
- [x] Conservar cálculos, permisos, guardado, filtros, trazabilidad y reproducción de reportes.
- [x] Comprobar pruebas y pantallas disponibles sin modificar datos reales: 26 pruebas pasan; revisión en 1236 y 390 px sin errores ni desbordamiento. Pantallas internas y vista previa del reporte comprobadas con ejemplos aislados, sin escrituras reales; sesión real no disponible.

## Contraste por material
- [x] Tonos suaves consistentes en Captura, Dashboard, Registros y Reportes; 26 pruebas pasan y revisión en 1236 y 390 px sin errores ni escrituras reales. Validación con cuenta real pendiente.

## Abierto (requiere decisión o acceso del usuario)
- [ ] Probar con una cuenta real Dashboard, Captura, Registros, Reportes, Tracking, Tokens e Importación (solo se probaron con datos de ejemplo simulados; no hay acceso automático a cuentas de este backend)
- [ ] Decidir si el rol Operador debe poder guardar capturas (hoy la pantalla se lo impide: canConfirmCapture = false)
- [ ] Decidir permisos: rol "administrador" no tiene lectura global ni puede anular operaciones de otros usuarios (RLS)
- [x] Anuladas las 4 operaciones de "CLIENTE PRUEBA FASE2" (1 dic 2026)
- [ ] Triggers de la Fase 2 (cliente obligatorio / inmutable) siguen sin aplicarse
- [ ] Edición de cantidades de una operación ya guardada (hoy: anular y volver a capturar)
- [ ] Revisar etiquetas de variación porcentual y participaciones (periodos y denominadores)

## Trasladar tabla a Registros
- [x] Mover detalle por material y exportación del Dashboard a Registros; conservar vista por operación y filtros.
- [x] 26 pruebas pasan; tabla comprobada en 1236 y 390 px con datos aislados, sin errores ni escrituras. Validación de Registros con sesión real pendiente por falta de acceso automático.

## Vista ejecutiva por cliente
- [x] Pantalla nueva «Vista ejecutiva» (solo Administrador y Dirección) con selección de cliente y los 5 puntos: identificación, resultados, evolución, conclusión y evidencia.
- [x] Botón para generar el reporte del cliente, personalizando período y materiales, secciones, conclusión y destinatario; el reporte emitido se abre de nuevo desde Reportes.
- [x] 32 pruebas pasan; pantalla, personalización, emisión simulada y PDF comprobados en 1280 y 390 px con datos de ejemplo, sin escrituras reales. Validación con cuenta real y reapertura desde Reportes en pantalla pendientes.

## Análisis de flujos y datos (1 dic 2026)
- [x] Cifras en pantallas: Registros, última operación del Dashboard, cliente del reporte, precio del CSV y grupos con pendientes.
- [x] Textos: «recuperadas» en lugar de «reincorporadas», base de cálculo pública, equivalencias de referencia, mensaje de verificación.
- [x] Limpieza: anuladas 25 importaciones pendientes de marzo, 4 de cliente de prueba, duplicado 7,770 kg a $0 y duplicado 8,890 kg del 10 sep. Precio $0 de Archivo muerto confirmado como correcto.
- [ ] Accesos y enlaces (no elegido): Administrador no ve capturas de Dirección; enlaces públicos sin separación por cliente; tabla pública usa rendimiento del catálogo.
- [ ] 44 reportes antiguos sin contenido guardado; 52 capturas sin cliente; formato de CO₂ distinto entre pantallas.
