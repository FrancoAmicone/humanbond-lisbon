/**
 * Key-value storage behind one interface. ZeroGKvStorage (zeroGKv.ts) is the
 * only adapter: it holds the encrypted agent keys of agentKeyVault.server.ts.
 */
export interface HBStorage {
  putJson(key: string, value: unknown): Promise<void>;
  /** Throws when the key is missing — callers must know what they expect. */
  getJson<T>(key: string): Promise<T>;
  /** For keys that legitimately may not exist yet. */
  getJsonOrNull<T>(key: string): Promise<T | null>;
  append(log: string, entry: unknown): Promise<void>;
  readLog(log: string): Promise<unknown[]>;
}
