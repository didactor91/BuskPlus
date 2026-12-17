import { describe, expect, it } from 'vitest';
import { isAppleLikePlatform, mapsUrl, telHref } from './maps-url.js';

describe('maps-url', () => {
  it('builds a Google Maps directions URL off Apple platforms', () => {
    expect(mapsUrl(41.617016, 0.628293, false)).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=' +
        encodeURIComponent('41.617016,0.628293'),
    );
  });

  it('builds an Apple Maps directions URL on Apple platforms', () => {
    expect(mapsUrl(41.617016, 0.628293, true)).toBe(
      'https://maps.apple.com/?dirflg=d&daddr=' + encodeURIComponent('41.617016,0.628293'),
    );
  });

  it('encodes the coordinate pair so commas survive URL contexts', () => {
    expect(mapsUrl(-3.7038, 40.4168, false)).toContain(encodeURIComponent('-3.7038,40.4168'));
  });
});

describe('telHref', () => {
  it('keeps only digits and the plus sign', () => {
    expect(telHref('973 241 053')).toBe('tel:973241053');
    expect(telHref('+34 973-241-053')).toBe('tel:+34973241053');
  });
});

describe('isAppleLikePlatform', () => {
  const cases: readonly [string, string, number, boolean][] = [
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X)', 'iPhone', 3, true],
    ['Mozilla/5.0 (iPad; CPU OS 16_0)', 'iPad', 5, true],
    ['Mozilla/5.0 (iPod touch)', 'iPod', 5, true],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 5, true],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 0, false],
    ['Mozilla/5.0 (X11; Linux x86_64)', 'Linux x86_64', 5, false],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Win32', 0, false],
  ];
  for (const [userAgent, platform, maxTouchPoints, expected] of cases) {
    it(`detects ${expected ? 'Apple' : 'non-Apple'} for ${platform}`, () => {
      expect(isAppleLikePlatform(userAgent, platform, maxTouchPoints)).toBe(expected);
    });
  }
});
