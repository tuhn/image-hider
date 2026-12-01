// SPEC 2 "Origins of a hostname", SPEC 6 registration matches. Pure, SW-only ES module.

/** The two origins requested and registered for a hostname. Never `*://` (B2). */
export function originsFor(hostname) {
  return [`http://${hostname}/*`, `https://${hostname}/*`];
}

const EXACT_ORIGIN = /^https?:\/\/([^/*]+)\/\*$/;
const HTTP_PATTERN = /^https?:\/\/[^/]+\/.*$/;

/** Hostname of an exact `http(s)://<host>/*` origin; null for wildcards and anything else. */
export function hostnameFromOrigin(origin) {
  const m = EXACT_ORIGIN.exec(origin ?? '');
  return m ? m[1] : null;
}

/** Registration matches from `permissions.getAll().origins`: http(s) patterns only, deduped, sorted. */
export function contentScriptMatches(origins) {
  return [...new Set((origins ?? []).filter((o) => HTTP_PATTERN.test(o)))].sort();
}
