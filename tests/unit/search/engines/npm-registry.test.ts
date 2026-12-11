import { describe, it, expect, vi, afterEach } from 'vitest';
import { NpmRegistryEngine } from '../../../../src/search/engines/npm-registry.js';

interface FetchCall {
  url: string;
  init?: RequestInit;
}

function captureFetch(body: unknown, ok = true, status = 200): {
  calls: FetchCall[];
  restore: () => void;
} {
  const calls: FetchCall[] = [];
  const spy = vi.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, init });
    return {
      ok,
      status,
      json: async () => body,
      text: async () => JSON.stringify(body),
      arrayBuffer: async () => new TextEncoder().encode(JSON.stringify(body)).buffer,
    } as Response;
  });
  return { calls, restore: () => spy.mockRestore() };
}

describe('NpmRegistryEngine', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('has name set to npm-registry', () => {
    expect(new NpmRegistryEngine().name).toBe('npm-registry');
  });

  it('maps a successful response to RawSearchResult fields', async () => {
    const body = {
      objects: [
        { package: { name: 'express', version: '4.19.2', description: 'Fast, unopinionated web framework' } },
      ],
    };
    captureFetch(body);
    const engine = new NpmRegistryEngine();
    const results = await engine.search('express');

    expect(results).toHaveLength(1);
    expect(results[0].title).toBe('express');
    expect(results[0].url).toBe('https://www.npmjs.com/package/express');
    expect(results[0].engine).toBe('npm-registry');
    expect(results[0].snippet).toBe(
      'Fast, unopinionated web framework (v4.19.2)',
    );
    expect(results[0].relevance_score).toBe(1);
  });

  it('falls back to empty description when description is missing', async () => {
    const body = {
      objects: [{ package: { name: 'foo', description: null, version: '0.1.0' } }],
    };
    captureFetch(body);
    const results = await new NpmRegistryEngine().search('foo');
    expect(results[0].snippet).toBe(' (v0.1.0)');
  });

  it('skips packages without a name', async () => {
    const body = {
      objects: [
        { package: { name: null, description: 'no name', version: '1.0.0' } },
        { package: { name: 'valid', description: 'ok', version: '1.0.0' } },
      ],
    };
    captureFetch(body);
    const results = await new NpmRegistryEngine().search('q');
    expect(results).toHaveLength(1);
    expect(results[0].title).toBe('valid');
  });

  it('sets a descriptive User-Agent header', async () => {
    const { calls } = captureFetch({ objects: [] });
    await new NpmRegistryEngine().search('q');
    const headers = calls[0].init?.headers as Record<string, string>;
    expect(headers['User-Agent']).toContain('wigolo');
    expect(headers['User-Agent']).toContain('https://github.com/KnockOutEZ/wigolo');
  });

  it('passes size matching maxResults', async () => {
    const { calls } = captureFetch({ objects: [] });
    await new NpmRegistryEngine().search('q', { maxResults: 25 });
    expect(calls[0].url).toContain('size=25');
  });

  it('throws when HTTP response is not ok', async () => {
    captureFetch({}, false, 503);
    await expect(new NpmRegistryEngine().search('q')).rejects.toThrow(/npm registry returned 503/);
  });

  it('returns empty array on empty objects', async () => {
    captureFetch({ objects: [] });
    const results = await new NpmRegistryEngine().search('q');
    expect(results).toEqual([]);
  });

  it('returns empty array when objects field is absent', async () => {
    captureFetch({});
    const results = await new NpmRegistryEngine().search('q');
    expect(results).toEqual([]);
  });

  it('propagates fetch errors (timeout/network)', async () => {
    vi.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('aborted'));
    await expect(new NpmRegistryEngine().search('q')).rejects.toThrow(/aborted/);
  });
});
