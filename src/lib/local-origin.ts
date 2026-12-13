/** Browser request policy for a loopback-only service.
 * This policy assumes trusted local processes and does not authenticate them.
 * Trusted senders:
 *  - non-browser clients (no Origin, no Sec-Fetch-Site): curl, tests, scripts
 *    — these must still target a local Host so rebound names cannot read data
 *  - same-origin UI pages on localhost / 127.0.0.1 / ::1
 *  - the paired browser extension (chrome-extension:// origin + per-install token)
 */

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);
const AUTHORITY = /^(localhost|127\.0\.0\.1|\[::1\])(?::([1-9][0-9]{0,4}))?$/i;
const EXTENSION_HOST_ID = /^[a-z0-9]+$/;

export const EXTENSION_PAIRING_REQUIRED_ERROR = "Extension pairing required";
export const EXTENSION_ORIGIN_FORBIDDEN_ERROR = "Extension origin is not allowed on this endpoint";

/** True when a Host header value points at this machine ("[::1]:3000" ok). */
export function hostHeaderIsLocal(host: string | null): boolean {
  if (!host) return false;
  const match = AUTHORITY.exec(host);
  return match?.[0] === host && (!match[2] || Number(match[2]) <= 65535);
}

/** The supported standalone app serves HTTP on loopback. Do not infer the
 * browser's scheme or authority from Next's internal URL or forwarded headers. */
export function localHttpOrigin(host: string | null): string | null {
  return host && hostHeaderIsLocal(host) ? new URL(`http://${host}`).origin : null;
}

/**
 * Extract the extension ID from a canonical `chrome-extension://<id>` Origin
 * header, or return null for any other origin or malformed value.
 */
export function extensionOriginId(origin: string | null): string | null {
  if (!origin) return null;
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return null;
  }
  if (parsed.protocol !== "chrome-extension:" || !parsed.hostname) return null;
  if (!EXTENSION_HOST_ID.test(parsed.hostname)) return null;
  if (origin !== `chrome-extension://${parsed.hostname}`) return null;
  return parsed.hostname;
}

/**
 * True when an Origin header belongs to the local app or a syntactically valid
 * Chrome extension. Unparseable origins are hostile by definition.
 */
export function originIsTrusted(origin: string): boolean {
  if (extensionOriginId(origin) !== null) return true;
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (parsed.protocol === "http:" || parsed.protocol === "https:") {
    return origin === parsed.origin && LOCAL_HOSTNAMES.has(parsed.hostname) && hostHeaderIsLocal(parsed.host);
  }
  return false;
}

/**
 * Full request gate. `origin`/`secFetchSite` come from the corresponding
 * headers (null when absent). Returns an error message when the request must
 * be rejected, null when it may proceed.
 */
export function localApiGate(input: {
  origin: string | null;
  secFetchSite: string | null;
  host: string | null;
  /** Sec-Fetch-Mode header; "navigate" = top-level browser navigation. */
  secFetchMode?: string | null;
  /** Pairing token presented by a chrome-extension:// client (X-DreamHuntr-Token). */
  extensionToken?: string | null;
  /** Validator for chrome-extension:// origins; when provided, unpaired extensions are rejected. */
  isValidExtensionToken?: (token: string | null, extensionId: string) => boolean;
  /** When false, chrome-extension:// origins are unconditionally forbidden (e.g. /api/companion/pair). */
  allowExtensionOrigin?: boolean;
}): string | null {
  const { origin, secFetchSite, host } = input;

  // A DNS-rebound Host (attacker.example resolving to 127.0.0.1) is hostile
  // no matter what else the request claims. This gate applies to every path.
  if (!hostHeaderIsLocal(host)) return "Untrusted host";

  // Top-level navigations (link click, window.open, address bar) are
  // inherently read-only for the initiating page — the browser renders the
  // response but never exposes it cross-origin. The bookmarklet's catch-page
  // fallback depends on this. Only fetch/XHR-style requests need origin proof.
  const isNavigation = input.secFetchMode === "navigate";

  // Browser-declared cross-site request: only trusted origins pass.
  if (secFetchSite === "cross-site" && !isNavigation) {
    if (origin === null || !originIsTrusted(origin)) return "Cross-origin request rejected";
  } else if (origin === null) {
    // No Origin at all: non-browser client (curl/tests/local CLI) or top-level navigation.
    // Local Host already verified above.
    return null;
  } else if (!originIsTrusted(origin)) {
    // Same-origin/navigational request with an untrusted Origin header.
    return "Cross-origin request rejected";
  }

  const extId = extensionOriginId(origin);
  if (extId !== null) {
    if (input.allowExtensionOrigin === false) {
      return EXTENSION_ORIGIN_FORBIDDEN_ERROR;
    }
    if (input.isValidExtensionToken && !input.isValidExtensionToken(input.extensionToken ?? null, extId)) {
      return EXTENSION_PAIRING_REQUIRED_ERROR;
    }
  }

  return null;
}
