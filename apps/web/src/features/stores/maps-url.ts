/**
 * Link builders for store cards (legacy/BuskPlu_v11.html parity).
 * Maps open Apple Maps on Apple platforms and Google Maps elsewhere;
 * call links strip everything but digits and the plus sign.
 */

const IOS_UA = /iP(hone|ad|od)/;

export function isAppleLikePlatform(
  userAgent: string,
  platform: string,
  maxTouchPoints: number,
): boolean {
  return IOS_UA.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1);
}

export function mapsUrl(lat: number, lng: number, isApple: boolean): string {
  const base = isApple
    ? 'https://maps.apple.com/?dirflg=d&daddr='
    : 'https://www.google.com/maps/dir/?api=1&destination=';
  return base + encodeURIComponent(`${lat},${lng}`);
}

export function telHref(phone: string): string {
  return 'tel:' + phone.replace(/[^\d+]/g, '');
}
