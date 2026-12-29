import { z } from 'zod';
import { noopLogger, type Logger } from './logger.ts';

export type TokenProvider = { getToken(): Promise<string>; invalidate(): void };

type Options = {
  authUrl: string;
  clientId: string;
  clientSecret: string;
  fetch?: typeof globalThis.fetch;
  now?: () => number;
  logger?: Pick<Logger, 'debug' | 'warn'>;
  timeoutMs?: number;
};

const EXPIRY_MARGIN_MS = 60_000;
const TokenResponse = z.object({ access_token: z.string(), expires_in: z.number() });
const OAuthError = z.object({ error: z.string() });
const NetworkError = z.object({ cause: z.object({ code: z.string() }) });

/** OAuth2 client_credentials token provider with caching and in-flight request sharing. */
export function createTokenProvider({
  authUrl,
  clientId,
  clientSecret,
  fetch = globalThis.fetch,
  now = Date.now,
  logger = noopLogger,
  timeoutMs = 30_000,
}: Options): TokenProvider {
  let cached: { token: string; expiresAt: number } | undefined;
  let inFlight: Promise<string> | undefined;

  /** Logs why a token request failed. Codes only: no URL, body or free text. */
  function warn(cause: string, status?: number): void {
    logger.warn({ ...(status !== undefined && { status }), cause }, 'token request failed');
  }

  function timedOut(): Error {
    warn('timeout');
    const seconds = Math.ceil(timeoutMs / 1000);
    return new Error(`The Inio auth server did not respond within ${seconds} s (INIO_AUTH_URL).`);
  }

  async function fetchToken(): Promise<string> {
    let res: Response;
    try {
      res = await fetch(authUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: clientId,
          client_secret: clientSecret,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      if (isTimeout(err)) throw timedOut();
      warn(NetworkError.safeParse(err).data?.cause.code ?? 'network error');
      // oxlint-disable-next-line preserve-caught-error -- the cause may carry host/network details; keep it off the error.
      throw new Error('Cannot reach the Inio auth server (INIO_AUTH_URL).');
    }
    // The timeout also covers a body that stalls; other read failures mean an unparseable body.
    const body: unknown = await res.json().catch((err: unknown) => {
      if (isTimeout(err)) throw timedOut();
      return undefined;
    });
    if (!res.ok) {
      const code = OAuthError.safeParse(body).data?.error;
      // Some providers put a sentence here; log it only when it looks like a code.
      warn(code !== undefined && /^[\w.-]{1,64}$/.test(code) ? code : 'HTTP error', res.status);
      throw authError(code ? `${res.status}: ${code}` : `${res.status}`);
    }
    const parsed = TokenResponse.safeParse(body);
    if (!parsed.success) {
      warn('invalid token response', res.status);
      throw authError(`${res.status}: invalid token response`);
    }
    const expiresAt = now() + parsed.data.expires_in * 1000 - EXPIRY_MARGIN_MS;
    cached = { token: parsed.data.access_token, expiresAt };
    logger.debug({ expiresAt }, 'token fetched');
    return cached.token;
  }

  return {
    getToken() {
      if (cached && now() < cached.expiresAt) {
        logger.debug({ expiresAt: cached.expiresAt }, 'token cache hit');
        return Promise.resolve(cached.token);
      }
      logger.debug({}, 'token cache miss');
      inFlight ??= fetchToken().finally(() => {
        inFlight = undefined;
      });
      return inFlight;
    },
    invalidate() {
      cached = undefined;
    },
  };
}

/** True for the rejection AbortSignal.timeout causes, whether on headers or body. */
function isTimeout(err: unknown): boolean {
  return err instanceof Error && err.name === 'TimeoutError';
}

function authError(detail: string): Error {
  return new Error(
    `Authentication failed (HTTP ${detail}). Check INIO_CLIENT_ID and INIO_CLIENT_SECRET.`,
  );
}
