/** Shared between /api/auth/nonce and /api/auth/siwe. */
export const SIWE_NONCE_COOKIE = 'hb_siwe_nonce';
export const SIWE_NONCE_TTL_SECONDS = 5 * 60;
/** Must match the `statement` the client passes to MiniKit walletAuth. */
export const SIWE_STATEMENT = 'Connect to HumanBond';
