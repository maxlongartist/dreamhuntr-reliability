import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EXTENSION_ORIGIN_FORBIDDEN_ERROR,
  EXTENSION_PAIRING_REQUIRED_ERROR,
  extensionOriginId,
  hostHeaderIsLocal,
  localApiGate,
  localHttpOrigin,
  originIsTrusted,
} from "../../src/lib/local-origin.ts";

function gate(overrides = {}) {
  return localApiGate({
    origin: null,
    secFetchSite: null,
    host: "localhost:3000",
    ...overrides,
  });
}

test("non-browser requests with no Origin and a local Host pass", () => {
  assert.equal(gate(), null);
  assert.equal(gate({ secFetchSite: null }), null);
});

test("DNS-rebound Host is rejected even without Origin", () => {
  assert.match(String(gate({ host: "attacker.example" })), /Untrusted host/);
  // Browser same-origin metadata on a rebound host: still hostile.
  assert.match(String(gate({ host: "attacker.example", secFetchSite: "same-origin" })), /Untrusted host/);
});

test("Host header variants of the local machine pass", () => {
  assert.equal(hostHeaderIsLocal("localhost"), true);
  assert.equal(hostHeaderIsLocal("localhost:3000"), true);
  assert.equal(hostHeaderIsLocal("127.0.0.1:8788"), true);
  assert.equal(hostHeaderIsLocal("[::1]:3000"), true);
  assert.equal(hostHeaderIsLocal(null), false);
  assert.equal(hostHeaderIsLocal("attacker.example"), false);
});

test("loopback authority rejects inherited keys and malformed host or port syntax", () => {
  for (const host of ["constructor:3100", "__proto__:3100", "localhost:0", "localhost:03100",
    "localhost:65536", "localhost:abc", "localhost:3100:99", "localhost,localhost",
    "[::1]junk:3100", "localhost\n", "127.1", "localhost."]) {
    assert.equal(hostHeaderIsLocal(host), false, host);
    assert.equal(localHttpOrigin(host), null, host);
  }
  assert.equal(localHttpOrigin("LOCALHOST:3100"), "http://localhost:3100");
  assert.equal(localHttpOrigin("127.0.0.1:80"), "http://127.0.0.1");
  assert.equal(localHttpOrigin("[::1]:65535"), "http://[::1]:65535");
  assert.equal(originIsTrusted("http://[::1]:3100"), true);
  for (const origin of ["http://constructor:3100", "http://__proto__:3100",
    "ftp://localhost", "http://127.1:3100", "http://localhost/path",
    "http://user@localhost", "chrome-extension://abcdef/path"]) {
    assert.equal(originIsTrusted(origin), false, origin);
    assert.match(gate({ origin, secFetchSite: "cross-site" }), /Cross-origin/);
  }
});
test("cross-site top-level navigations pass without Origin", () => {
  // Bookmarklet fallback: window.open(catchUrl) from an https jobs page —
  // Sec-Fetch-Site: cross-site + Sec-Fetch-Mode: navigate, GET has no Origin.
  assert.equal(gate({ secFetchSite: "cross-site", secFetchMode: "navigate" }), null);
  // Navigations still require a local Host (rebinding stays blocked).
  assert.match(String(gate({ host: "attacker.example", secFetchSite: "cross-site", secFetchMode: "navigate" })), /Untrusted host/);
});

test("unparseable origins are treated as hostile", () => {
  assert.equal(originIsTrusted("::not a url"), false);
  assert.equal(originIsTrusted(""), false);
  assert.match(String(gate({ origin: "::not a url", secFetchSite: "same-origin" })), /Cross-origin/);
});

test("same-site browser requests with an Origin header validate it", () => {
  assert.equal(gate({ origin: "http://127.0.0.1:3000", secFetchSite: "same-origin" }), null);
  assert.match(String(gate({ origin: "https://evil.example", secFetchSite: "same-site" })), /Cross-origin/);
});


test("origin trust covers exactly localhost and chrome-extension", () => {
  assert.equal(originIsTrusted("http://localhost:3000"), true);
  assert.equal(originIsTrusted("http://127.0.0.1:8788"), true);
  assert.equal(originIsTrusted("chrome-extension://abcdef"), true);
  assert.equal(originIsTrusted("http://evil.example"), false);
  // LAN IP is NOT trusted: another device on the network is not this app's UI.
  assert.equal(originIsTrusted("http://192.168.1.50:3000"), false);
});

test("extensionOriginId extracts canonical chrome-extension ids and rejects everything else", () => {
  assert.equal(extensionOriginId("chrome-extension://abcdef"), "abcdef");
  assert.equal(
    extensionOriginId("chrome-extension://abcdefghijklmnopabcdefghijklmnop"),
    "abcdefghijklmnopabcdefghijklmnop",
  );
  for (const invalid of [
    null,
    "",
    "http://localhost:3000",
    "https://evil.example",
    "chrome-extension://",
    "chrome-extension://abcdef/path",
    "chrome-extension://abcdef:1234",
    "chrome-extension://user@abcdef",
    "chrome-extension://ABCDEF",
    "::not-a-url",
  ]) {
    assert.equal(extensionOriginId(invalid), null, String(invalid));
  }
});

test("localApiGate enforces optional extension token validator while preserving localhost and non-browser access", () => {
  const extOrigin = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
  const seen = [];
  const validator = (token, extId) => {
    seen.push({ token, extId });
    return token === "valid-secret-token";
  };

  // Backward-compatible: without validator, trusted extension origin still passes.
  assert.equal(gate({ origin: extOrigin, secFetchSite: "cross-site" }), null);

  // With validator: missing or wrong token is rejected on both cross-site and non-cross-site fetches.
  assert.equal(
    gate({ origin: extOrigin, secFetchSite: "cross-site", isValidExtensionToken: validator }),
    EXTENSION_PAIRING_REQUIRED_ERROR,
  );
  assert.equal(
    gate({ origin: extOrigin, secFetchSite: "none", extensionToken: "wrong", isValidExtensionToken: validator }),
    EXTENSION_PAIRING_REQUIRED_ERROR,
  );
  assert.equal(
    gate({ origin: extOrigin, secFetchSite: null, extensionToken: "", isValidExtensionToken: validator }),
    EXTENSION_PAIRING_REQUIRED_ERROR,
  );

  // With valid token: passes and forwards exact extensionId to validator.
  assert.equal(
    gate({
      origin: extOrigin,
      secFetchSite: "cross-site",
      extensionToken: "valid-secret-token",
      isValidExtensionToken: validator,
    }),
    null,
  );
  assert.equal(seen.at(-1)?.extId, "abcdefghijklmnopabcdefghijklmnop");

  // Localhost UI and non-browser clients are unaffected by extension token validation.
  assert.equal(
    gate({ origin: "http://localhost:3000", secFetchSite: "same-origin", isValidExtensionToken: () => false }),
    null,
  );
  assert.equal(
    gate({ origin: null, secFetchSite: null, isValidExtensionToken: () => false }),
    null,
  );

  // Hostile web origins can NEVER authenticate via extension token.
  assert.match(
    String(
      gate({
        origin: "https://evil.example",
        secFetchSite: "cross-site",
        extensionToken: "valid-secret-token",
        isValidExtensionToken: () => true,
      }),
    ),
    /Cross-origin/,
  );

  // allowExtensionOrigin: false blocks chrome-extension:// even with a valid token.
  assert.equal(
    gate({
      origin: extOrigin,
      secFetchSite: "cross-site",
      extensionToken: "valid-secret-token",
      allowExtensionOrigin: false,
      isValidExtensionToken: () => true,
    }),
    EXTENSION_ORIGIN_FORBIDDEN_ERROR,
  );
  assert.equal(
    gate({
      origin: "http://localhost:3000",
      secFetchSite: "same-origin",
      allowExtensionOrigin: false,
    }),
    null,
  );
});
