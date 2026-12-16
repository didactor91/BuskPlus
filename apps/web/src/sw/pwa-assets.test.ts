import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const webRoot = new URL('../../', import.meta.url);
const publicRoot = new URL('public/', webRoot);

interface ManifestIcon {
  readonly src: string;
  readonly sizes: string;
  readonly type: string;
  readonly purpose?: string;
}

interface WebManifest {
  readonly name: string;
  readonly short_name: string;
  readonly start_url: string;
  readonly scope?: string;
  readonly display: string;
  readonly theme_color: string;
  readonly background_color: string;
  readonly lang?: string;
  readonly icons: readonly ManifestIcon[];
}

const readManifest = (): WebManifest =>
  JSON.parse(readFileSync(new URL('manifest.webmanifest', publicRoot), 'utf8')) as WebManifest;

const readIndexHtml = (): string => readFileSync(new URL('index.html', webRoot), 'utf8');

const pngSignature = (path: string): boolean => {
  const bytes = readFileSync(new URL(path, publicRoot));
  return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
};

describe('PWA manifest (apps/web/public/manifest.webmanifest)', () => {
  it('declares the installable identity fields', () => {
    const manifest = readManifest();
    expect(manifest.name).toBe('BuskPlu');
    expect(manifest.short_name).toBe('BuskPlu');
    expect(manifest.start_url).toBe('/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(manifest.background_color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(manifest.lang).toBe('es');
  });

  it('ships any-size SVG and PNG icons plus a maskable variant', () => {
    const manifest = readManifest();
    const svg = manifest.icons.find((icon) => icon.type === 'image/svg+xml');
    expect(svg?.purpose).toBe('any');
    const pngSizes = manifest.icons
      .filter((icon) => icon.type === 'image/png')
      .map((icon) => icon.sizes);
    expect(pngSizes).toContain('192x192');
    expect(pngSizes).toContain('512x512');
    expect(manifest.icons.some((icon) => icon.purpose === 'maskable')).toBe(true);
  });

  it('references icon files that exist on disk as real PNG/SVG assets', () => {
    const manifest = readManifest();
    for (const icon of manifest.icons) {
      const path = icon.src.replace(/^\//, '');
      expect(existsSync(new URL(path, publicRoot))).toBe(true);
      if (icon.type === 'image/png') expect(pngSignature(path)).toBe(true);
      if (icon.type === 'image/svg+xml') {
        expect(readFileSync(new URL(path, publicRoot), 'utf8').startsWith('<svg')).toBe(true);
      }
    }
  });

  it('provides the 180px apple-touch-icon for iOS home screens', () => {
    expect(existsSync(new URL('icons/apple-touch-icon.png', publicRoot))).toBe(true);
    expect(pngSignature('icons/apple-touch-icon.png')).toBe(true);
  });
});

describe('iOS/PWA meta tags (apps/web/index.html)', () => {
  const html = readIndexHtml();

  it('links the web manifest and the icon set', () => {
    expect(html).toContain('rel="manifest"');
    expect(html).toContain('/manifest.webmanifest');
    expect(html).toContain('rel="apple-touch-icon"');
    expect(html).toContain('/icons/apple-touch-icon.png');
  });

  it('keeps the iOS standalone, theme-color and viewport-fit declarations', () => {
    expect(html).toMatch(/apple-mobile-web-app-capable["'\s]+content=["'][^"']*yes/i);
    expect(html).toContain('name="apple-mobile-web-app-title"');
    expect(html).toContain('name="theme-color"');
    expect(html).toContain('viewport-fit=cover');
    expect(html).toContain('name="apple-mobile-web-app-status-bar-style"');
  });
});
