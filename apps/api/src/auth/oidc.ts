import * as client from 'openid-client';
import type { Config } from '@reachinbox/core';

export interface IdClaims {
  sub: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
}

export interface OidcClient {
  authorizationUrl(p: { redirectUri: string; state: string; nonce: string; codeVerifier: string }): Promise<URL>;
  /** Exchanges the code and validates the ID token (iss, aud, exp, nonce, PKCE, state). */
  exchange(p: { callbackUrl: URL; state: string; nonce: string; codeVerifier: string }): Promise<IdClaims>;
}

/** The IdP could not be reached (as opposed to rejecting the login). */
export class IdpUnavailableError extends Error {}

const HTTP_TIMEOUT_MS = 5000;
const timeoutFetch: client.CustomFetch = (url, options) =>
  fetch(url, { ...options, body: options.body as BodyInit | undefined, signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) });

const isNetworkError = (err: unknown) =>
  err instanceof TypeError ||
  (err instanceof Error && ['TimeoutError', 'AbortError'].includes(err.name)) ||
  /^(ECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN)/.test(String((err as { cause?: { code?: string } })?.cause?.code));

export function createOidcClient(
  config: Pick<Config, 'GOOGLE_ISSUER_URL' | 'GOOGLE_CLIENT_ID' | 'GOOGLE_CLIENT_SECRET'>,
): OidcClient {
  let cached: client.Configuration | undefined;

  // Discovery is cached once it succeeds; a failed fetch is retried on the next login.
  async function getConfig(): Promise<client.Configuration> {
    if (cached) return cached;
    const issuer = new URL(config.GOOGLE_ISSUER_URL);
    try {
      cached = await client.discovery(issuer, config.GOOGLE_CLIENT_ID, config.GOOGLE_CLIENT_SECRET, undefined, {
        // Plain http issuers exist only for the fake IdP; config rejects them in production.
        execute: issuer.protocol === 'http:' ? [client.allowInsecureRequests] : [],
        [client.customFetch]: timeoutFetch,
      });
      return cached;
    } catch (err) {
      throw new IdpUnavailableError(`discovery failed: ${(err as Error).message}`);
    }
  }

  return {
    async authorizationUrl({ redirectUri, state, nonce, codeVerifier }) {
      const cfg = await getConfig();
      return client.buildAuthorizationUrl(cfg, {
        redirect_uri: redirectUri,
        scope: 'openid email profile',
        state,
        nonce,
        code_challenge: await client.calculatePKCECodeChallenge(codeVerifier),
        code_challenge_method: 'S256',
      });
    },

    async exchange({ callbackUrl, state, nonce, codeVerifier }) {
      const cfg = await getConfig();
      let tokens;
      try {
        tokens = await client.authorizationCodeGrant(cfg, callbackUrl, {
          expectedState: state,
          expectedNonce: nonce,
          pkceCodeVerifier: codeVerifier,
          idTokenExpected: true,
        });
      } catch (err) {
        if (isNetworkError(err)) throw new IdpUnavailableError((err as Error).message);
        throw err;
      }
      const claims = tokens.claims();
      if (!claims) throw new Error('no id_token claims');
      return claims as unknown as IdClaims;
    },
  };
}
