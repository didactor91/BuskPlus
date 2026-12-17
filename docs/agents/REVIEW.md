# Guía de revisión adversarial

Cada cambio pasa por cuatro revisores. Ninguno edita código.

- **review-risk**: seguridad, privacidad, pérdida de datos, migraciones, permisos, secretos, cifrado.
- **review-reliability**: errores no tratados, bordes, offline y sincronización, idempotencia, concurrencia, rendimiento y presupuestos.
- **review-refuter**: intenta romper el cambio. Cada ataque es un caso reproducible (entrada, pasos, resultado esperado frente a real). Sin reproducción no hay hallazgo.
- **review-validator**: comprueba cada hallazgo contra el código y los tests, descarta falsos positivos y emite el veredicto.

## Formato de hallazgo

`[blocker|major|minor] archivo:línea · qué ocurre · reproducción · arreglo sugerido`

## Reglas

- Solo blocker y major impiden la integración. Los minor se registran en el informe.
- Un hallazgo sin evidencia se descarta.
- Revisar contra los criterios de la tarea, no contra preferencias de estilo.
- Veredicto: `approve` o `changes-requested` con la lista numerada de lo que falta.

## Lista de comprobación específica

- ¿Algún acceso a recurso sin comprobar propiedad del conductor?
- ¿Algún dato personal en logs, URLs o informes?
- ¿El cálculo de carga mantiene columnas equilibradas y G al final?
- ¿Se rompe algo sin red o al repetir la misma mutación?
- ¿Cada componente nuevo funciona solo con teclado y tiene nombre accesible?
