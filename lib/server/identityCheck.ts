/**
 * World ID action used by the dev-only Identity Check test
 * (`/test/identity_check` + `/api/test/identity_check/*`).
 *
 * Lives here, not in the route file: a route module may only export HTTP
 * handlers and route config, so a constant exported from it breaks the build's
 * route type check.
 */
export const IDENTITY_CHECK_ACTION = 'humanbond-check-age';
