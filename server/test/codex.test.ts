import { describe, expect, it } from 'vitest';
// @ts-expect-error a plain script that also runs inside the agent container
import { dropNulls, listCost, strictSchema } from '../src/providers/openai/codex-run.mjs';
import { schemaFor } from '../src/workflow/schemas.ts';

describe('the Codex adapter', () => {
  it('lists every property as required and lets the optional ones be null, at every depth', () => {
    const strict = strictSchema({
      type: 'object',
      properties: { a: { type: 'string' }, b: { type: 'string', enum: ['x', 'y'] }, c: { type: 'array', items: { type: 'object', properties: { d: { type: 'integer' }, e: { type: 'string' } }, required: ['e'] } } },
      required: ['a'],
    });
    expect(strict.required).toEqual(['a', 'b', 'c']);
    expect(strict.additionalProperties).toBe(false);
    expect(strict.properties.a.type).toBe('string');
    expect(strict.properties.b).toMatchObject({ type: ['string', 'null'], enum: ['x', 'y', null] });
    expect(strict.properties.c.type).toEqual(['array', 'null']);
    expect(strict.properties.c.items).toMatchObject({ required: ['d', 'e'], properties: { d: { type: ['integer', 'null'] }, e: { type: 'string' } } });
  });

  it("leaves no optional property in Workshop's own schemas", () => {
    const optional = (s: any): string[] => {
      if (Array.isArray(s)) return s.flatMap(optional);
      if (!s || typeof s !== 'object') return [];
      const own = s.type === 'object' && s.properties ? Object.keys(s.properties).filter((k) => !s.required?.includes(k)) : [];
      return [...own, ...Object.values(s).flatMap(optional)];
    };
    for (const agent of ['classifier', 'design', 'design-review', 'implement', 'code-review', 'merge'] as const) {
      const schema = schemaFor(agent, { noticed: true, blockers: true });
      expect(optional(strictSchema(schema))).toEqual([]);
    }
  });

  it('prices a run at the list prices it is given: cached input at its own rate, and nothing without prices', () => {
    const prices = { CODEX_PRICE_INPUT: '2', CODEX_PRICE_CACHED: '0.2', CODEX_PRICE_OUTPUT: '10' };
    expect(listCost({ input_tokens: 4_767_080, cached_input_tokens: 4_624_512, output_tokens: 18_907 }, prices)).toBeCloseTo(1.3991, 4);
    expect(listCost({ input_tokens: 10, output_tokens: 10 }, {})).toBeUndefined();
  });

  it('drops the nulls from a result', () => {
    expect(dropNulls({ a: 1, b: null, c: [{ d: null, e: 'x' }], f: { g: null } })).toEqual({ a: 1, c: [{ e: 'x' }], f: {} });
  });
});
