/**
 * Decode a JWT's payload without verifying the signature. Handles the
 * URL-safe base64 variant IMS uses (`-_` instead of `+/`, missing padding).
 * Returns null if the input doesn't look like a JWT.
 */
export function decodeJwtPayload(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length < 2) return null;
  try {
    let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const bytes = atob(b64);
    const json = decodeURIComponent(Array.prototype.map.call(bytes,
      c => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2)).join(''));
    return JSON.parse(json);
  } catch { return null; }
}

// Shell-minted clients that authenticate a user but are NOT enrolled as
// AEM API consumers — AEM-CS rejects these with 403003 "Api Key is
// invalid". Treat them as "no usable API key derivable from token".
const SHELL_ONLY_CLIENTS = new Set(['exc_app', 'aem_assets_ui']);

/**
 * Pull the API-key / client-id value from an IMS token if — and only if —
 * it's usable as an AEM X-Api-Key. Shell-issued tokens (`exc_app` etc.)
 * authenticate the user but aren't enrolled with AEM Assets, so returning
 * them would guarantee a 403003 at the API. Callers should fall back to
 * the user-configured apiKey in that case.
 */
export function apiKeyFromToken(token) {
  const p = decodeJwtPayload(token);
  if (!p) return '';
  const candidate = p.client_id || p.clientId || p.api_key || '';
  if (!candidate || SHELL_ONLY_CLIENTS.has(candidate)) return '';
  return candidate;
}
