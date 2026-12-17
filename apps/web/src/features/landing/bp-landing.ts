/**
 * bp-landing: public informative landing (RFC FR-P1, T-230).
 * Static, semantic light-DOM content: no data, no events, no framework.
 * Sections carry role="region" + aria-labelledby so they are exposed as
 * landmarks, styles are namespaced under the tag (same pattern as
 * bp-store-list) using the shared tokens, and every target is ≥ 44 px.
 * The route module is lazily loaded by the router, so nothing here blocks
 * the initial shell JS.
 */

const TAG = 'bp-landing';

const STYLE = `
bp-landing { display: grid; gap: 14px; font: var(--font-body); }
bp-landing .lead { font-size: 1rem; line-height: 1.5; }
bp-landing h3 { font-size: 1.05rem; font-weight: 650; letter-spacing: -.01em; }
bp-landing ul { margin: 0; padding-left: 1.25rem; display: grid; gap: 8px; }
bp-landing li { line-height: 1.5; }
bp-landing .muted { color: var(--muted); font-size: .875rem; line-height: 1.5; }
bp-landing a {
  display: inline-flex; align-items: center; justify-content: center;
  min-height: 44px; min-width: 44px; padding: 10px 20px;
  border-radius: var(--r-m); background: var(--accent);
  color: var(--on-accent); font-weight: 700; text-decoration: none;
}
bp-landing .source a {
  background: none; color: var(--accent-text); padding: 10px 2px;
  text-decoration: underline; font-weight: 600;
}
bp-landing a:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
`;

const heading = (id: string, text: string): HTMLHeadingElement => {
  const h = document.createElement('h3');
  h.id = id;
  h.textContent = text;
  return h;
};

const section = (id: string, title: string, ...children: Node[]): HTMLElement => {
  const region = document.createElement('section');
  region.setAttribute('role', 'region');
  region.setAttribute('aria-labelledby', id);
  region.append(heading(id, title), ...children);
  return region;
};

const capability = (name: string, description: string): HTMLLIElement => {
  const item = document.createElement('li');
  const strong = document.createElement('strong');
  strong.textContent = `${name}: `;
  item.append(strong, document.createTextNode(description));
  return item;
};

const sourceLink = (): HTMLAnchorElement => {
  const link = document.createElement('a');
  link.href = 'https://www.plusfresc.cat/';
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = 'plusfresc.cat';
  return link;
};

export class BpLanding extends HTMLElement {
  #built = false;

  connectedCallback(): void {
    if (this.#built) return;
    this.#built = true;
    this.#build();
  }

  #build(): void {
    const style = document.createElement('style');
    style.textContent = STYLE;

    const lead = document.createElement('p');
    lead.className = 'lead';
    lead.textContent =
      'BuskPlu es una utilidad para conductores de camión que suministran a los supermercados PlusFresc: ' +
      'consulta las tiendas, organiza tu ruta, sigue el plan semanal y prepara la carga del camión ' +
      'desde el móvil, también sin conexión.';

    const capsList = document.createElement('ul');
    capsList.className = 'caps';
    capsList.append(
      capability(
        'Buscador de tiendas',
        'busca por nombre, identificador o ciudad, llama por teléfono y abre el mapa en un toque.',
      ),
      capability(
        'Mi Ruta',
        'organiza viajes y paradas con tipos de carga (S, V, C, P, RC), carros y kilómetros.',
      ),
      capability(
        'Plan semanal',
        'plantillas de lunes a sábado, mañana y tarde, con carga del día en un toque.',
      ),
      capability(
        'Carga',
        'orden de muelles, colocación en 3 columnas iguales, vacíos y viajes internos (hielo y neveras).',
      ),
    );

    const cta = document.createElement('a');
    cta.className = 'cta';
    cta.href = '/';
    cta.dataset.route = '';
    cta.textContent = 'Abrir la aplicación';

    const source = document.createElement('p');
    source.className = 'muted source';
    source.append(
      document.createTextNode(
        'La información de las tiendas es real y pública: procede de la web oficial de PlusFresc, ' +
          'consultada mediante su API pública de tiendas (por ejemplo, ' +
          '/wp-json/plusfresc-api/v1/shop-details/44). Fuente: ',
      ),
      sourceLink(),
      document.createTextNode('.'),
    );

    this.append(
      style,
      lead,
      section('bp-landing-caps', 'Qué puedes hacer', capsList),
      section('bp-landing-cta', 'Empieza ahora', cta),
      section('bp-landing-source', 'Datos reales de las tiendas', source),
    );
  }
}

if (customElements.get(TAG) === undefined) {
  customElements.define(TAG, BpLanding);
}
