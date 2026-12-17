# RFC-001 · BuskPlu Web

Estado: Borrador · Autor: Didac · Fecha: 2026-12-16

## 1. Resumen

Convertir BuskPlu (hoy un único HTML con datos en `localStorage`) en un proyecto web mantenible: TypeScript, Web Components nativos y JS puro, servido desde un servidor propio. Después se añade una API mínima y cifrado de campos sensibles, y por último la plataforma completa (roles, panel admin, publicación de viajes y repostajes).

## 2. Problema

- Un solo archivo de ~130 kB es difícil de testear y de evolucionar; no hay tipos ni pruebas.
- Los datos viven en el dispositivo: sin copia automática, sin sincronización, sin usuarios ni roles.
- Los visores de archivos de iOS bloquean `tel:` y mapas; hace falta servirlo por HTTPS y como PWA.
- La lógica de carga (muelles, columnas, vacíos) está mezclada con la interfaz y no se puede verificar de forma aislada.

## 3. Objetivos y no objetivos

Objetivos

- O1. Paridad funcional con BuskPlu v11 (incluida la pestaña Carga) sobre una base modular y testeada.
- O2. Despliegue en servidor propio con HTTPS, uso offline en el móvil.
- O3. API mínima para servir tiendas, instalaciones y plantillas, y guardar viajes.
- O4. Cifrado de la información sensible en reposo y copias de seguridad cifradas.
- O5. Desarrollo automatizado por un orquestador y subagentes, con puertas de calidad automáticas.

No objetivos: frameworks de UI (React, Vue…), app nativa, tiempo real/websockets, optimización matemática exacta del planificador, integración con tacógrafo.

## 4. Requisitos

### 4.1 Funcionales

| ID    | Rol       | Requisito                                                                                                | Fase |
| ----- | --------- | -------------------------------------------------------------------------------------------------------- | ---- |
| FR-D1 | Conductor | Buscar tiendas por nombre, ID o ciudad; llamar y abrir mapa                                              | F1   |
| FR-D2 | Conductor | Mi Ruta: viajes, paradas, tipos (S V C P RC), carros, hecha, km inicial/final                            | F1   |
| FR-D3 | Conductor | Plan semanal (lunes a sábado, mañana/tarde) y cargar el día en un toque                                  | F1   |
| FR-D4 | Conductor | Carga: orden de muelles, colocación en 3 columnas iguales, vacíos, viajes internos (hielo, neveras)      | F1   |
| FR-D5 | Conductor | Guardar, exportar e importar; exportación cifrada opcional                                               | F1   |
| FR-D6 | Conductor | Funcionar sin red y sincronizar después                                                                  | F2   |
| FR-D7 | Conductor | Publicar viaje en varios pasos y cerrarlo con km finales                                                 | F3   |
| FR-D8 | Conductor | Registrar repostajes (fecha, camión, km, litros)                                                         | F3   |
| FR-A1 | Admin     | CRUD de camiones, tiendas, usuarios y roles, clientes, repostajes y rutas, en tablas con filtros y orden | F3   |
| FR-A2 | Admin     | Gestionar instalaciones: muelles y posiciones para el cálculo de distancias                              | F2   |
| FR-P1 | Público   | Landing informativa                                                                                      | F3   |

Reglas del flujo de publicar viaje (F3): paso 1 fecha (hoy), camión (buscable; la primera opción es el predeterminado del conductor) y km iniciales; paso 2 tiendas y tipos de carga, lo que abre el viaje y lo envía; al cerrar se piden los km finales y se pregunta si abrir otro viaje o finalizar. El selector de cliente solo aparece si el conductor trabaja para más de uno.

### 4.2 No funcionales

- Rendimiento: LCP ≤ 2,5 s en 4G medio; INP ≤ 200 ms; JS inicial ≤ 70 kB gzip.
- Accesibilidad: WCAG 2.2 AA (teclado, contraste, objetivos táctiles de 44 px, no solo color).
- Offline: la app abre y permite trabajar sin red (service worker + IndexedDB).
- Compatibilidad: Safari iOS 16+ y Chrome Android reciente.
- Seguridad y privacidad: TLS, cifrado de campos sensibles, mínimo privilegio, RGPD para datos de conductores (no es asesoramiento legal: consulta a un profesional).
- Mantenibilidad: dominio puro con cobertura ≥ 90 %; contratos únicos en `packages/schema`.

## 5. Propuesta

### 5.1 Arquitectura

```
 móvil / navegador (PWA)                servidor (VPS)
 ┌────────────────────────┐   HTTPS   ┌──────────────────────────────┐
 │ Web Components (TS)    │◄─────────►│ Caddy (TLS, estáticos, proxy)│
 │ packages/domain (puro) │           │   ├─ /        → apps/web     │
 │ IndexedDB + outbox     │           │   └─ /api/v1  → apps/api     │
 └────────────────────────┘           │ Fastify + zod ─► PostgreSQL  │
                                      │ cifrado de campos (AES-GCM)  │
                                      └──────────────────────────────┘
```

`packages/domain` y `packages/schema` se comparten entre web y API.

### 5.2 Decisiones y alternativas

| Decisión   | Elegida                                                   | Alternativas    | Motivo                                                                                               |
| ---------- | --------------------------------------------------------- | --------------- | ---------------------------------------------------------------------------------------------------- |
| UI         | Web Components nativos con un helper propio (≤150 líneas) | Lit, React      | Restricción de no usar frameworks; bundle mínimo. Escape: ADR para Lit si el código repetitivo crece |
| Build      | Vite                                                      | solo esbuild    | Servidor de desarrollo, HMR, plugin PWA                                                              |
| Lenguaje   | TypeScript estricto                                       | JS + JSDoc      | Contratos compartidos                                                                                |
| API        | Fastify                                                   | Hono, Express   | Esquemas, rendimiento, ecosistema                                                                    |
| BD         | PostgreSQL 16                                             | SQLite          | Concurrencia multiusuario, roles, copias                                                             |
| Datos      | postgres.js + SQL y migraciones SQL                       | Prisma, Drizzle | Control y sin capa mágica                                                                            |
| Validación | zod compartido                                            | ajv             | Un único esquema en web y API                                                                        |
| Auth       | Sesiones opacas en cookie httpOnly                        | JWT             | Revocación simple, sin tokens en JS                                                                  |
| Cifrado    | AES-256-GCM por campo + índice ciego                      | pgcrypto        | Las claves nunca entran en la BD                                                                     |
| Hosting    | VPS + Docker Compose + Caddy                              | PaaS            | Control, coste y TLS automático                                                                      |
| Offline    | IndexedDB + outbox                                        | localStorage    | Volumen y transacciones                                                                              |

## 6. Fases y criterios de salida

| Fase | Alcance                                                             | Salida                                                                                                                                              |
| ---- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| F0   | Bootstrap del monorepo, CI, compose vacío                           | `npm run check` verde en CI                                                                                                                         |
| F1   | Paridad con v11 + despliegue estático + PWA                         | Todos los flujos de v11 funcionan offline en iPhone/Safari; importa copias v11; Lighthouse ≥ 95 en accesibilidad y rendimiento; HTTPS en producción |
| F2   | Mini API, login, cifrado de campos, copias cifradas, sincronización | Tiendas y plantillas servidas por API; campos sensibles cifrados con rotación probada; backup restaurado en entorno limpio                          |
| F3   | Plataforma completa                                                 | Roles, CRUD admin, publicar viaje, repostajes, landing, revisión RGPD                                                                               |

## 7. Riesgos y mitigaciones

- Visores de iOS bloquean enlaces: servir por HTTPS y como PWA; probar en iPhone real.
- Distancias estimadas: configurables por instalación; calibrar con medidas reales.
- Planificador heurístico, no óptimo: métricas visibles, tests de propiedades y casos de referencia.
- Pérdida de la clave de cifrado: dos copias custodiadas y prueba de restauración trimestral.
- Alcance grande: fases con salida verificable; tareas pequeñas.
- Deriva de agentes con modelos económicos: puertas automáticas, revisión adversarial, informes por tarea.

## 8. Preguntas abiertas

1. Servidor: ¿proveedor, dominio o subdominio previsto?
2. ¿Qué campos son "cierta información" a cifrar? Propuesta inicial: email, teléfono y DNI de usuarios, notas de viaje.
3. Inicio de sesión de conductores: ¿email y contraseña, PIN corto o invitación por enlace?
4. Tamaño previsto en usuarios y clientes al empezar.
5. ¿Tienes permiso para alojar el listado de tiendas del cliente?
6. Modelo asignado a cada rol de agente.

## 9. Fuera de alcance

Facturación, nóminas, tacógrafo, notificaciones push, cualquier integración con sistemas del cliente.
