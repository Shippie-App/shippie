import { describe, expect, it } from 'vitest';
import { buildDeleteRequest, DELETE_TOKEN_HEADER } from './delete-request';

describe('buildDeleteRequest', () => {
  it('targets DELETE /api/drops/[id] with the id encoded', () => {
    const req = buildDeleteRequest('drp-abc');
    expect(req.method).toBe('DELETE');
    expect(req.path).toBe('/api/drops/drp-abc');
  });

  it('encodes the id', () => {
    expect(buildDeleteRequest('a/b?c').path).toBe('/api/drops/a%2Fb%3Fc');
  });

  it('sends no delete-token header when none is stored (owner-cookie path)', () => {
    expect(buildDeleteRequest('drp-abc').headers).toEqual({});
    expect(buildDeleteRequest('drp-abc', null).headers).toEqual({});
    expect(buildDeleteRequest('drp-abc', '').headers).toEqual({});
  });

  it('sends the delete-token header for an anon drop', () => {
    const req = buildDeleteRequest('drp-abc', 'tok-123');
    expect(req.headers[DELETE_TOKEN_HEADER]).toBe('tok-123');
  });
});
