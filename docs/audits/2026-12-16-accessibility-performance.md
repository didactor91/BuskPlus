# Auditoría de accesibilidad y rendimiento · T-026

Fecha: 2026-12-16 · Rama: `feat/buskplu-platform` · Tarea: T-026 (a11y-perf, S2)
Referencias: `docs/02-TDD.md` §5.4 y §10, `docs/01-RFC.md` §3 O2 y §4.2.

## Comandos de reproducción

```bash
npm run audit:a11y        # build web + axe-core vía Playwright (6 rutas)
npm run audit:lighthouse  # build web + Lighthouse CI (5 rutas, 1 pasada)
```

En local, si el binario del registro de Playwright 1.66 no está instalado, exporta
`A11Y_CHROMIUM_PATH=$(ls ~/.cache/ms-playwright/chromium-*/chrome-linux*/chrome | sort -V | tail -1)`.
En CI el job `audit` de `.github/workflows/check.yml` ejecuta `npx playwright install --with-deps chromium` primero.

## Rendimiento · Lighthouse CI ≥ 95 (TDD §5.4)

Configuración: `lighthouserc.json` (servidor estático de LHCI con `isSinglePageApplication`,
rutas `/`, `/ruta`, `/plan`, `/guardadas`, `/carga`, emulación móvil por defecto).

Observado (exit 0, todas las aserciones en verde):

| Ruta          | Rendimiento | Accesibilidad | Mejores prácticas | LCP     | CLS | TBT  |
| ------------- | ----------- | ------------- | ----------------- | ------- | --- | ---- |
| `/` (Tiendas) | 100         | 100           | 100               | 1046 ms | 0   | 0 ms |
| `/ruta`       | 100         | 100           | 96                | 1031 ms | 0   | 0 ms |
| `/plan`       | 100         | 100           | 96                | 1129 ms | 0   | 4 ms |
| `/guardadas`  | 100         | 100           | 96                | 1035 ms | 0   | 6 ms |
| `/carga`      | 100         | 100           | 96                | 1043 ms | 0   | 0 ms |

Presupuestos verificados por aserciones (`lhci assert`, umbral error):
categorías ≥ 0,95 · LCP ≤ 2500 ms (O2/RFC §4.2) · CLS ≤ 0,1 · TBT ≤ 200 ms
(proxy de laboratorio para INP ≤ 200 ms; INP es de campo, no medible en lab) ·
`resource-summary:script.size` ≤ 71 680 bytes.

## JS inicial ≤ 70 kB gzip

Del build de Vite: entrada `main-*.js` = 4,80 kB gzip (la mayor parte del shell) y CSS 0,95 kB gzip.
Transferencia real de scripts en la carga de `/` (resource-summary de Lighthouse, compresión
activa en el servidor estático): **12 581 bytes ≈ 12,6 kB gzip** — muy por debajo de los 70 kB.

Cada chunk perezoso individual está ≤ 30 kB gzip (TDD §5.4); el mayor es
`trips-adapter-*.js` = 29,91 kB gzip, compartido por las rutas de Carga.

## Accesibilidad · axe-core (WCAG 2.2 AA)

Configuración: `tests/a11y/playwright.config.ts` (Chromium móvil 390×844 contra el build
servido por `vite preview`, puerto 4174) · Test: `tests/a11y/a11y.spec.ts`.
Reglas filtradas por etiquetas `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`;
el test falla con violaciones de impacto `serious` o `critical`.

Observado: **6/6 tests verdes, 0 violaciones serious/critical** en `/` (Tiendas),
`/ruta` (Mi Ruta), `/plan` (Plan), `/guardadas` (Guardadas), `/carga` (Carga) y
`/bienvenida` (Landing, T-230). Control negativo verificado: una imagen sin `alt`
inyectada en la página produce la violación `image-alt` (critical) y el filtro del
test la detecta, es decir, la auditoría falla cuando debe.

## Hallazgos residuales

1. **Error de consola en `/carga`** (Lighthouse `errors-in-console`, score 0 →
   mejores prácticas 96 en `/ruta`, `/plan`, `/guardadas` y `/carga`; sigue pasando el
   umbral ≥ 95). Causa exacta: `NotSupportedError: Failed to execute 'createElement' on
'Document': The result must not have children`, lanzada por
   `document.createElement('bp-load-home')` en el chunk `carga-view-*.js`. El constructor
   de `bp-load-home` (`apps/web/src/features/load/load-home.ts:50-54`) añade un `<style>`
   en el constructor; la plataforma prohibe que un elemento creado con `createElement`
   tenga hijos tras la construcción. **No se corrige aquí**: fichero fuera de las
   superficies de edición autorizadas de T-026; se informa para el worker propietario.
2. **Cadena de la ruta Carga**: si el presupuesto "cada ruta perezosa ≤ 30 kB" se mide por
   cadena completa (chunk de vista + chunks compartidos), `/carga` suma ≈ 37,4 kB gzip
   (0,49 + 6,98 + 29,91) por el chunk compartido `trips-adapter`. Por chunk individual
   el presupuesto se cumple. Queda anotado como decisión de medición pendiente.
3. `INP` no es medible en laboratorio; se cubre con TBT ≤ 200 ms y quedará verificado en
   campo con el e2e móvil (T-027) o RUM.

## Estado

- Lighthouse ≥ 95: **cumplido** (100/100/96-100).
- axe sin violaciones serias: **cumplido** (0 serious/critical en 6 rutas).
- JS inicial ≤ 70 kB gzip: **cumplido** (≈ 12,6 kB transferidos, entrada 4,80 kB gzip).
