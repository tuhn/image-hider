// Shared by playwright.config.js and the E2E helpers.
// Not 8080, so `npm run fixtures` and the E2E server can run side by side.
export const FIXTURE_PORT = 8787;

/** URL of a fixture on one of the fake hostnames (`a.test`, `b.test`) mapped to the fixture server. */
export function fixtureUrl(host, path) {
  return `http://${host}:${FIXTURE_PORT}/${path.replace(/^\//, '')}`;
}
