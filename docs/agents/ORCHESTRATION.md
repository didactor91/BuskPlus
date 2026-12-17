# Protocolo de orquestación

Aplica al orquestador y a todos los subagentes. Los nombres de agente son los de tu configuración actual; si cambian, actualiza la tabla de §2.

## 1. Principios

- El orquestador no escribe código de producto: planifica, delega, verifica e integra.
- Contract-first: primero `packages/schema`, luego `api` y `web`.
- Tareas pequeñas (≤ ~300 líneas de diff, un PR). Lo que no cabe se parte.
- Evidencia antes que afirmaciones: "hecho" = salida de `npm run check` y informe.

## 2. Agentes

| Rol                    | Agente               | Permisos                                          | Uso                                                 |
| ---------------------- | -------------------- | ------------------------------------------------- | --------------------------------------------------- |
| Orquestador            | primario             | lee y edita `tasks/`, `reports/`; git y worktrees | Decide, delega, integra                             |
| Explorador             | `gentle-ai-explore`  | solo lectura                                      | Mapa de código, impacto, opciones                   |
| Ejecutor               | `gentle-ai-worker`   | edita solo en `owns`                              | Implementa con la lente del `role`                  |
| Verificador            | `gentle-ai-verify`   | ejecuta, no edita                                 | Corre puertas y e2e, informa                        |
| Revisión de riesgo     | `review-risk`        | solo lectura                                      | Seguridad, datos, privacidad, migraciones           |
| Revisión de fiabilidad | `review-reliability` | solo lectura                                      | Errores, bordes, offline, concurrencia, rendimiento |
| Refutador              | `review-refuter`     | ejecuta, no edita                                 | Intenta romper el cambio con casos concretos        |
| Validador              | `review-validator`   | solo lectura                                      | Confirma o descarta hallazgos con evidencia         |

Las lentes (`docs/agents/roles/*.md`) no son agentes nuevos: se inyectan al ejecutor según el `role` de la tarea.

## 3. Pipeline por tarea (SDD)

1. **Explore**: el explorador resume código afectado, contratos y riesgos (≤ 1 página).
2. **Spec**: el orquestador completa `tasks/active/T-xxx.md` con criterios de aceptación comprobables y la lista de tests a escribir.
3. **Test primero**: el ejecutor escribe los tests y comprueba que fallan.
4. **Apply**: el ejecutor implementa hasta verde, dentro de `owns`.
5. **Verify**: el verificador ejecuta las puertas aplicables (§6) y adjunta la salida.
6. **Review** (adversarial): `review-risk` y `review-reliability` en paralelo → `review-refuter` intenta romperlo → `review-validator` filtra falsos positivos y emite veredicto (ver `REVIEW.md`).
7. **Integrate**: el orquestador hace merge (squash), actualiza `backlog.yaml` y `reports/_log.md`.
8. **Archive**: el informe queda en `reports/T-xxx.md`.

## 4. Contrato de delegación

Cada subagente recibe solo: `AGENTS.md` completo, la lente de su `role` (≤ 400 tokens), las secciones citadas de RFC/TDD/SPEC y el archivo de tarea. Devuelve: cambios en la rama, salida de las puertas y `reports/T-xxx.md`. Si falta información, pregunta al orquestador; no inventa.

## 5. Paralelismo y propiedad

- Una rama y un `git worktree` por tarea (`wt-T-xxx`).
- Cada tarea declara `owns` (rutas que puede modificar). Dos tareas con rutas solapadas no corren a la vez.
- Los cambios en `packages/schema` y en `apps/api/migrations` se serializan: el orquestador integra primero esos y después lanza las tareas que dependen.
- Máximo 3 ejecutores simultáneos (ajustable).

## 6. Puertas de calidad

| Puerta                                                       | Contenido                                       | Aplica a             |
| ------------------------------------------------------------ | ----------------------------------------------- | -------------------- |
| G1                                                           | `lint` + `typecheck`                            | todas                |
| G2                                                           | tests unitarios + umbrales de cobertura         | todas con código     |
| G3                                                           | `build` + presupuesto de tamaño                 | web, api             |
| G4                                                           | e2e en móvil                                    | tareas `ui` y flujos |
| G5                                                           | axe sin violaciones serias o críticas           | tareas `ui`          |
| G6                                                           | revisión sin hallazgos blocker o major abiertos | todas                |
| G7                                                           | informe completo                                | todas                |
| Una tarea no pasa a `done` sin todas las puertas aplicables. |

## 7. Reintentos y escalado

Máximo 2 ciclos de reparación por tarea. Si el mismo fallo reaparece, el requisito es ambiguo o la tarea necesita salir de `owns`, pasa a `blocked` y el orquestador pregunta al humano con opciones y recomendación. Nunca se cambia un test para que pase salvo que se demuestre que el test es incorrecto; se justifica en el informe.

## 8. Critic Protocol

Un agente que detecte una instrucción que contradiga `AGENTS.md`, el RFC, el TDD o la SPEC, o que sea ambigua o insegura, no la ejecuta. Emite `CRITIC:` con (a) qué instrucción, (b) evidencia, (c) alternativa propuesta. El orquestador decide o escala.

## 9. Puntos de control humanos

Fin de cada fase (demo y lista de salida del RFC §6) · primer despliegue a producción · cualquier migración destructiva · generación, custodia o rotación de claves y secretos · decisiones marcadas ADR · cambios de requisitos.

## 10. Estado y registro

`tasks/backlog.yaml` es la verdad. Estados: `todo → active → verify → review → done`, o `blocked`. Solo el orquestador lo edita. `reports/_log.md` lleva una línea por evento (`fecha | tarea | evento | detalle`).

## 11. Coste y contexto

Modelos ligeros para explorar, verificar y refutar/validar; más razonamiento para el ejecutor en tareas `risk: high` (dominio, BD, seguridad). Lentes ≤ 400 tokens, inyección quirúrgica de secciones del TDD, nunca documentos enteros salvo que la tarea lo pida.

## 12. Formato del informe `reports/T-xxx.md`

Resumen (3 líneas) · cambios y archivos · decisiones y alternativas descartadas · salida de las puertas · riesgos y deuda · preguntas para el humano.
