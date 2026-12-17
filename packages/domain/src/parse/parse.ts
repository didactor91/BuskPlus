import type { LoadType, LoadTypeToken } from '../types';
import { expandTypes } from './expand';
import type { IgnoredToken, ParseResult, ParsedStop, StoreCatalog } from './types';

/** Punctuation separators of the delivery-note grammar (spec §3, like the legacy notation). */
const SEPARATORS = new Set([',', ';', '+', '(', ')', '-']);

type Lexeme = { kind: 'word'; text: string } | { kind: 'group'; text: string };

/** Splits the text into bare words and `(group)` lexemes; separators are dropped. */
function lex(text: string): Lexeme[] {
  const lexemes: Lexeme[] = [];
  let buffer = '';
  let inGroup = false;
  const flushWord = (): void => {
    if (buffer !== '') {
      lexemes.push({ kind: 'word', text: buffer });
      buffer = '';
    }
  };
  for (const char of text) {
    if (inGroup) {
      if (char === ')') {
        lexemes.push({ kind: 'group', text: buffer });
        buffer = '';
        inGroup = false;
      } else {
        buffer += char;
      }
      continue;
    }
    if (char === '(') {
      flushWord();
      inGroup = true;
    } else if (char === ')' || SEPARATORS.has(char) || /\s/.test(char)) {
      flushWord();
    } else {
      buffer += char;
    }
  }
  if (inGroup) {
    // Unclosed group: apply what was written (lenient, deterministic).
    lexemes.push({ kind: 'group', text: buffer });
  } else {
    flushWord();
  }
  return lexemes;
}

/** Legacy-compatible normalization: accents stripped, case folded. */
const normalize = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();

/** Canonical lookup key: a single digit equals its zero-padded form (`9` ≡ `09`, spec §3). */
const idKey = (id: string): string => {
  const key = normalize(id);
  return /^0\d$/.test(key) ? key.slice(1) : key;
};

function catalogIndex(catalog: StoreCatalog): Map<string, string> {
  const byKey = new Map<string, string>();
  for (const id of catalog) {
    const key = idKey(id);
    if (!byKey.has(key)) byKey.set(key, id);
  }
  return byKey;
}

/** Types written inside a group, expanded, deduplicated and in order. */
function groupTypes(content: string, ignored: IgnoredToken[]): LoadType[] {
  const types: LoadType[] = [];
  for (const part of content.split(/[+,;\s-]+/)) {
    if (part === '') continue;
    const token = normalize(part);
    if (token === 'CH') {
      ignored.push({ token: part, reason: 'unsupported-type' });
      continue;
    }
    const known = token === 'T' || token === 'F' || token === 'RC' || /^[SVCP]$/.test(token);
    if (!known) {
      ignored.push({ token: part, reason: 'unknown-token' });
      continue;
    }
    for (const base of expandTypes([token as LoadTypeToken])) {
      if (!types.includes(base)) types.push(base);
    }
  }
  return types;
}

const isIdShape = (token: string): boolean => /^[A-Z0-9]{1,2}$/.test(token);

/**
 * Parses a trip description into ordered stops with expanded base types.
 * A `(tipos)` group applies to every preceding stop that still has no type;
 * `RC` marks the next ID as recogida; IDs missing from the catalog and unknown
 * tokens are discarded and reported in `ignored` (spec §3). Pure and deterministic.
 */
export function parseTrip(text: string, catalog: StoreCatalog): ParseResult {
  const byKey = catalogIndex(catalog);
  const stops: ParsedStop[] = [];
  const seen = new Map<string, ParsedStop>();
  const ignored: IgnoredToken[] = [];
  let pendingRecogida = false;

  const stopOf = (id: string): ParsedStop => {
    let stop = seen.get(id);
    if (!stop) {
      stop = { id, types: [] };
      seen.set(id, stop);
      stops.push(stop);
    }
    return stop;
  };

  for (const lexeme of lex(text)) {
    if (lexeme.kind === 'group') {
      const types = groupTypes(lexeme.text, ignored);
      if (types.length > 0) {
        for (const stop of stops) {
          if (stop.types.length === 0) stop.types.push(...types);
        }
      }
      continue;
    }
    const token = normalize(lexeme.text);
    if (token === 'RC') {
      pendingRecogida = true;
      continue;
    }
    if (!isIdShape(token)) {
      ignored.push({ token: lexeme.text, reason: 'unknown-token' });
      continue;
    }
    // The RC mark is consumed by the next ID-shaped token, even if it is discarded.
    const marked = pendingRecogida;
    pendingRecogida = false;
    const canonical = byKey.get(idKey(token));
    if (canonical === undefined) {
      ignored.push({ token: lexeme.text, reason: 'unknown-id' });
      continue;
    }
    if (marked) {
      const stop = stopOf(canonical);
      if (!stop.types.includes('RC')) stop.types.push('RC');
    } else {
      stopOf(canonical);
    }
  }
  return { stops, ignored };
}
