/**
 * BaseElement: shared plumbing for BuskPlu web components (TDD §5.1).
 * - Reflects observed attributes (attribute ⇄ camelCase property).
 * - Schedules render() with queueMicrotask, once per frame of changes.
 * - Listeners registered via listen() are removed in disconnectedCallback.
 * Subclasses must override render() and use onAttribute() for parse steps.
 */

interface ListenerEntry {
  target: EventTarget;
  type: string;
  fn: EventListenerOrEventListenerObject;
  options?: AddEventListenerOptions;
}

const camelizeFunc = (name: string): string =>
  name.replace(/-([a-z])/g, (_, letter: string): string => letter.toUpperCase());

export class BaseElement extends HTMLElement {
  static get observedAttributes(): readonly string[] {
    return [];
  }

  #listeners: ListenerEntry[] = [];
  #renderQueued = false;

  constructor() {
    super();
    const ctor = this.constructor as typeof BaseElement;
    const observed = ctor.observedAttributes;
    for (const attribute of observed) {
      const prop = camelizeFunc(attribute);
      if (Object.getOwnPropertyDescriptor(this, prop) !== undefined) continue;
      Object.defineProperty(this, prop, {
        configurable: true,
        get: () => this.getAttribute(attribute),
        set: (value: string): void => {
          if (value === null || value === undefined) {
            this.removeAttribute(attribute);
          } else {
            this.setAttribute(attribute, String(value));
          }
        },
      });
    }
  }

  connectedCallback(): void {
    this.requestRender();
  }

  disconnectedCallback(): void {
    this.#clearListeners();
  }

  attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null): void {
    this.onAttribute(name, oldValue, newValue);
    this.requestRender();
  }

  /** Register a listener that is removed automatically on disconnect. */
  listen(
    target: EventTarget,
    type: string,
    fn: EventListenerOrEventListenerObject,
    options?: AddEventListenerOptions,
  ): void {
    if (this.#listeners.some((e) => e.target === target && e.type === type && e.fn === fn)) {
      return;
    }
    this.#listeners.push({ target, type, fn, options });
    target.addEventListener(type, fn, options);
  }

  /** Parse a JSON attribute safely; `as` is the single validation boundary here. */
  protected parseJsonAttribute<T>(name: string, fallback: T): T {
    const raw = this.getAttribute(name);
    if (raw === null || raw.trim() === '') return fallback;
    try {
      const parsed = JSON.parse(raw) as T;
      return parsed === null || parsed === undefined ? fallback : parsed;
    } catch {
      return fallback;
    }
  }

  /** Hook for subclasses; runs before the render scheduled by the change. */
  protected onAttribute(name: string, oldValue: string | null, newValue: string | null): void {
    void name;
    void oldValue;
    void newValue;
  }

  /** Render now (synchronous), for subclasses that need an immediate pass. */
  protected renderNow(): void {
    this.render();
  }

  render(): void {
    /* Default: no-op. Subclasses draw their output here. */
  }

  requestRender(): void {
    if (this.#renderQueued) return;
    this.#renderQueued = true;
    queueMicrotask(() => {
      this.#renderQueued = false;
      this.render();
    });
  }

  #clearListeners(): void {
    for (const entry of this.#listeners) {
      entry.target.removeEventListener(entry.type, entry.fn, entry.options);
    }
    this.#listeners = [];
  }
}
