// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { BaseElement } from './base-element.js';

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

class EchoElement extends BaseElement {
  static override get observedAttributes(): readonly string[] {
    return ['code'];
  }

  log: string[] = [];
  renderCount = 0;

  protected override onAttribute(
    name: string,
    oldValue: string | null,
    value: string | null,
  ): void {
    this.log.push(`${name}:${oldValue}->${value}`);
  }

  override render(): void {
    this.renderCount += 1;
  }
}
customElements.define('test-echo', EchoElement);

class ListenerElement extends BaseElement {}

customElements.define('test-listener', ListenerElement);

describe('BaseElement', () => {
  it('calls render() asynchronously when connected', async () => {
    const el = document.createElement('test-echo') as EchoElement;
    expect(el.renderCount).toBe(0);
    document.body.append(el);
    await settled();
    expect(el.renderCount).toBe(1);
  });

  it('reflects observed attributes from properties', async () => {
    const el = document.createElement('test-echo') as EchoElement;
    document.body.append(el);
    await settled();
    (el as unknown as { code: string }).code = 'T127';
    expect(el.getAttribute('code')).toBe('T127');
  });

  it('reflects observed attributes into properties', async () => {
    const el = document.createElement('test-echo') as EchoElement;
    document.body.append(el);
    await settled();
    el.setAttribute('code', 'T128');
    expect((el as unknown as { code: string }).code).toBe('T128');
  });

  it('renders again after an attribute change', async () => {
    const el = document.createElement('test-echo') as EchoElement;
    document.body.append(el);
    await settled();
    el.setAttribute('code', 'T129');
    await settled();
    expect(el.renderCount).toBe(2);
  });

  it('reports attribute changes through onAttribute()', async () => {
    const el = document.createElement('test-echo') as EchoElement;
    document.body.append(el);
    await settled();
    el.setAttribute('code', 'T130');
    await settled();
    expect(el.log).toContain('code:null->T130');
  });

  it('removes listeners registered with listen() on disconnect', async () => {
    const el = document.createElement('test-listener') as ListenerElement & { hits: number };
    el.hits = 0;
    el.listen(document, 'test-ping', () => {
      el.hits += 1;
    });
    document.body.append(el);
    document.dispatchEvent(new Event('test-ping'));
    expect(el.hits).toBe(1);
    el.remove();
    document.dispatchEvent(new Event('test-ping'));
    expect(el.hits).toBe(1);
  });

  it('does not schedule render after disconnect', async () => {
    const el = document.createElement('test-echo') as EchoElement;
    el.remove();
    await settled();
    expect(el.renderCount).toBe(0);
  });
});
