/**
 * Address and phone formatting helpers, ported from the `title()`,
 * `splitAddress()` and `fmtPhone()` helpers of legacy/BuskPlu_v11.html
 * so card text keeps parity with v11.
 */

const CONNECTORS = /\s(De|Del|La|El|Les|Los|Las|Dels|I|Y)(?=\s)/g;
const ROMAN = /(^|\s)(i{2,3}|iv|vi{1,3})(?=\s|$)/gi;
const WORD_START = /(^|[\s\-/.'\u2019\u00B4(])(\p{L})/gu;

/** Title-case display text; `spaced` normalizes spacing around , . ; */
export function titleCase(text: string, spaced = false): string {
  let out = text.toLowerCase().replace(/\s+/g, ' ').trim();
  if (spaced) out = out.replace(/\s+([,.;])/g, '$1').replace(/([,.;])(?=\S)/g, '$1 ');
  out = out.replace(
    WORD_START,
    (_match, prefix: string, letter: string): string => prefix + letter.toUpperCase(),
  );
  out = out.replace(
    ROMAN,
    (_match, prefix: string, numeral: string): string => prefix + numeral.toUpperCase(),
  );
  out = out.replace(CONNECTORS, (match: string): string => match.toLowerCase());
  return out;
}

export interface AddressParts {
  readonly street: string;
  readonly city: string;
}

/** Splits the raw multi-line address into street and "City · Province". */
export function splitAddress(raw: string): AddressParts {
  const lines = raw
    .split(/\r\n|\n|\r/)
    .map((line) => line.trim())
    .filter(Boolean);
  const province = (lines.pop() ?? '').replace(/\s*espa[ñn]a$/i, '');
  const cityLine = lines.pop() ?? '';
  const postal = cityLine.match(/^(\d+)\s*(.*)$/);
  const cityPart = postal ? (postal[2] ?? '') : cityLine;
  const city =
    titleCase(cityPart) +
    (province.trim() && normalize(province) !== normalize(cityPart)
      ? ' · ' + titleCase(province)
      : '');
  return { street: titleCase(lines.join(', '), true), city };
}

/** Groups 9-digit national phone numbers as "### ## ## ##"; others pass through. */
export function formatPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits.length === 9 && !phone.includes('+')
    ? digits.replace(/(\d{3})(\d{2})(\d{2})(\d{2})/, '$1 $2 $3 $4')
    : phone;
}

/** Lowercases, strips diacritics and collapses separators to single spaces. */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
