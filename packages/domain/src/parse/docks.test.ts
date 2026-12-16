import { describe, expect, expectTypeOf, it } from 'vitest';
import { CH_DOCK_WARNING, docksFor } from './index';
import type { DockCode } from '../types';

describe('docksFor (spec §1 table)', () => {
  it('S needs docks A and B, always both', () => {
    expect(docksFor(['S'])).toEqual(['A', 'B']);
  });

  it('V needs dock E', () => {
    expect(docksFor(['V'])).toEqual(['E']);
  });

  it('C needs dock F', () => {
    expect(docksFor(['C'])).toEqual(['F']);
  });

  it('P needs dock C', () => {
    expect(docksFor(['P'])).toEqual(['C']);
  });

  it('RC needs no dock', () => {
    expect(docksFor(['RC'])).toEqual([]);
  });

  it('accepts abbreviations T and F', () => {
    expect(docksFor(['T'])).toEqual(['A', 'B', 'C', 'E', 'F']);
    expect(docksFor(['F'])).toEqual(['C', 'E', 'F']);
  });

  it('returns docks in canonical DOCK_CODES order, deduplicated', () => {
    expect(docksFor(['C', 'V', 'P', 'S'])).toEqual(['A', 'B', 'C', 'E', 'F']);
    expect(docksFor(['S', 'S'])).toEqual(['A', 'B']);
  });

  it('ignores CH and warns through the optional out-param', () => {
    const warnings: string[] = [];
    expect(docksFor(['CH'], warnings)).toEqual([]);
    expect(warnings).toEqual([CH_DOCK_WARNING]);
  });

  it('warns once per call even with several CH tokens', () => {
    const warnings: string[] = [];
    expect(docksFor(['S', 'CH', 'V', 'CH'], warnings)).toEqual(['A', 'B', 'E']);
    expect(warnings).toEqual([CH_DOCK_WARNING]);
  });

  it('ignores CH silently when no out-param is given', () => {
    expect(docksFor(['CH'])).toEqual([]);
  });

  it('is deterministic', () => {
    expect(docksFor(['T', 'RC'])).toEqual(docksFor(['T', 'RC']));
  });

  it('returns dock codes', () => {
    expectTypeOf(docksFor(['S'])).toEqualTypeOf<DockCode[]>();
  });
});
