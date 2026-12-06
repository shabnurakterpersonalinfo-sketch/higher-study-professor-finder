/**
 * Polite HTTP for importers: timeouts, retries with backoff on 429/5xx, and a
 * minimum gap between requests so we stay inside each provider's limits.
 */
export interface HttpOptions {
  minGapMs?: number;
  retries?: number;
  timeoutMs?: number;
  userAgent?: string;
}

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

export class PoliteHttp {
  private last = 0;
  constructor(
    private readonly opts: HttpOptions = {},
    private readonly fetcher: Fetcher = (u, i) => fetch(u, i),
  ) {}

  private async gap() {
    const wait = this.last + (this.opts.minGapMs ?? 120) - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.last = Date.now();
  }

  async get(url: string): Promise<Response> {
    const retries = this.opts.retries ?? 4;
    let lastErr: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      await this.gap();
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), this.opts.timeoutMs ?? 60_000);
      try {
        const res = await this.fetcher(url, {
          signal: ctrl.signal,
          headers: { 'User-Agent': this.opts.userAgent ?? 'HigherStudy-directory-sync/1.0', Accept: '*/*' },
        });
        if (res.ok) return res;
        if (res.status === 429 || res.status >= 500) {
          lastErr = new Error(`HTTP ${res.status} for ${redact(url)}`);
          const ra = Number(res.headers.get('retry-after'));
          await new Promise((r) => setTimeout(r, (Number.isFinite(ra) && ra > 0 ? ra * 1000 : 0) || 1000 * 2 ** attempt));
          continue;
        }
        throw new Error(`HTTP ${res.status} for ${redact(url)}: ${(await res.text()).slice(0, 300)}`);
      } catch (e) {
        lastErr = e;
        if (e instanceof Error && /^HTTP 4\d\d/.test(e.message) && !/^HTTP 429/.test(e.message)) throw e;
        await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
      } finally {
        clearTimeout(t);
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  }

  async json<T>(url: string): Promise<T> {
    return (await this.get(url)).json() as Promise<T>;
  }

  async text(url: string): Promise<string> {
    return (await this.get(url)).text();
  }
}

/** Never log API keys. */
export const redact = (url: string) => url.replace(/(api_key|mailto)=[^&]+/gi, '$1=…');
