import type { SearchEngine, SearchEngineOptions, RawSearchResult } from '../../types.js';
import { createLogger } from '../../logger.js';
import { engineHttpError, engineJson } from '../core/engine-base.js';

const log = createLogger('search');

interface NpmPackage {
  name?: unknown;
  version?: unknown;
  description?: unknown;
}

interface NpmSearchObject {
  package?: NpmPackage;
}

interface NpmSearchResponse {
  objects?: NpmSearchObject[];
}

function asString(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

// npm registry search API: free, no key, returns name/version/description for
// matching packages, ranked by npm's own quality/popularity/maintenance score.
// Adds a canonical JavaScript-package-registry signal to the code vertical,
// mirroring the crates.io engine for Rust.
export class NpmRegistryEngine implements SearchEngine {
  name = 'npm-registry';

  async search(query: string, options: SearchEngineOptions = {}): Promise<RawSearchResult[]> {
    const timeoutMs = options.timeoutMs ?? 10000;
    const maxResults = options.maxResults ?? 10;

    const params = new URLSearchParams({
      text: query,
      size: String(maxResults),
    });

    const url = `https://registry.npmjs.org/-/v1/search?${params}`;
    log.debug('npm registry search', { query });

    const response = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'User-Agent': 'wigolo/0.1 (https://github.com/KnockOutEZ/wigolo)',
        Accept: 'application/json',
      },
    });

    if (!response.ok) throw engineHttpError('npm registry', response);

    const data = (await engineJson(response)) as NpmSearchResponse;
    return this.parsePackages(data.objects ?? []);
  }

  private parsePackages(objects: NpmSearchObject[]): RawSearchResult[] {
    const results: RawSearchResult[] = [];
    const total = objects.length;

    for (let i = 0; i < total; i++) {
      const pkg = objects[i]?.package;
      const name = asString(pkg?.name);
      if (!name) continue;

      const description = asString(pkg?.description) ?? '';
      const version = asString(pkg?.version);
      const snippet = version ? `${description} (v${version})` : description;

      results.push({
        title: name,
        url: `https://www.npmjs.com/package/${name}`,
        snippet,
        relevance_score: 1 - i / Math.max(total, 1),
        engine: 'npm-registry',
      });
    }

    return results;
  }
}
