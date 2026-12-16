# BuskPlu Web · kit de desarrollo con orquestador y subagentes

Nota: se interpretó "RDD" como **TDD** (Technical Design Document), el documento que pediste junto al RFC. Si querías un documento de requisitos, están en RFC §4.

## Contenido
| Archivo | Para qué |
|---|---|
| `AGENTS.md` | Reglas compactas (~900 tokens). Se inyectan siempre a todos los agentes |
| `docs/01-RFC.md` | Qué se construye y por qué; requisitos, decisiones, fases, riesgos |
| `docs/02-TDD.md` | Cómo se construye: arquitectura, BD, API, componentes, seguridad, tests, despliegue |
| `docs/03-DOMAIN-PLANNER-SPEC.md` | Especificación del parser y del planificador de carga, con tests de referencia |
| `docs/agents/ORCHESTRATION.md` | Protocolo del orquestador (pipeline SDD, delegación, puertas, revisión) |
| `docs/agents/ORCHESTRATOR_PROMPT.md` | Prompt para pegar en tu agente orquestador |
| `docs/agents/roles/*.md` | "Lentes" por tipo de tarea, se inyectan solo cuando toca |
| `docs/agents/REVIEW.md` | Guía para los revisores (risk, reliability, refuter, validator) |
| `tasks/backlog.yaml` | Backlog ejecutable por fases, con dependencias y criterios de aceptación |
| `tasks/_TEMPLATE.md` | Contrato de tarea que el orquestador entrega a cada subagente |
| `legacy/BuskPlu_v11.html` | Referencia de comportamiento (solo lectura). Contiene datos reales de tiendas del cliente: mantener el repositorio privado |

## Cómo arrancar
1. El contenido del kit ya está en la raíz de este repositorio.
2. Pega `docs/agents/ORCHESTRATOR_PROMPT.md` en tu agente orquestador. Los ejecutores son tus agentes existentes (worker, explore, verify, review-*); el orquestador les asigna el rol con la lente correspondiente.
3. Pide: "Ejecuta la fase F0 de `tasks/backlog.yaml`".
4. Revisa los puntos de control humanos (ORCHESTRATION §9) antes de avanzar de fase.
