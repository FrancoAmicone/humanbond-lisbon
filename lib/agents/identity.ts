/**
 * Demo agent identities.
 *
 * DEMO ONLY: keys are derived from public strings — deterministic, public,
 * worthless. Never fund these addresses.
 */
import { keccak256, stringToHex } from 'viem';
import { privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts';

export function demoAgentAccount(seed: string): PrivateKeyAccount {
  return privateKeyToAccount(keccak256(stringToHex(`humanbond-demo-${seed}`)));
}
