import { describe, expect, it } from 'vitest';
import { formatPhone, splitAddress, titleCase } from './address-format.js';

describe('titleCase', () => {
  it('title-cases street text and normalizes punctuation spacing', () => {
    expect(titleCase('PLAÇA LA SAL, 4', true)).toBe('Plaça la Sal, 4');
  });

  it('keeps connectors lowercase and standalone roman numerals uppercase', () => {
    expect(titleCase('CARRER DE LES OLLES')).toBe('Carrer de les Olles');
    expect(titleCase('VIA AUGUSTA')).toBe('Via Augusta');
  });
});

describe('splitAddress', () => {
  it('splits street, city and province from the raw 3-line address', () => {
    const parts = splitAddress('PLAÇA LA SAL, 4\n25007 LLEIDA\nLLEIDA ESPAÑA');
    expect(parts.street).toBe('Plaça la Sal, 4');
    expect(parts.city).toBe('Lleida');
  });

  it('appends the province when it differs from the city', () => {
    const parts = splitAddress('BALEARS, 5\n43850 CAMBRILS\nTarragona España');
    expect(parts.street).toBe('Balears, 5');
    expect(parts.city).toBe('Cambrils · Tarragona');
  });

  it('collapses empty lines in 4-line addresses', () => {
    const parts = splitAddress('PAU CASALS , 2\n\n25170 TORRES DE SEGRE\nLLEIDA ESPAÑA');
    expect(parts.street).toBe('Pau Casals, 2');
    expect(parts.city).toBe('Torres de Segre · Lleida');
  });
});

describe('formatPhone', () => {
  it('groups 9-digit national numbers', () => {
    expect(formatPhone('973241053')).toBe('973 24 10 53');
  });

  it('leaves other formats untouched', () => {
    expect(formatPhone('+34 973 241 053')).toBe('+34 973 241 053');
  });
});
