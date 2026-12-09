# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev      # Start development server
npm run build    # Build for production
npm run start    # Start production server
npm run lint     # Run ESLint
```

For local testing with World App, use ngrok to expose the dev server — the config already allows `*.ngrok-free.dev` and `*.ngrok.io` origins.

## Architecture

**HumanBond** is a blockchain-based matrimonial protocol on **Worldchain Mainnet** (Chain ID: 480). Users verify their identity via World ID, then create/accept marriage proposals on-chain, mint Vow NFTs as marriage certificates, and earn TIME tokens through milestone NFTs.

### Tech Stack
- **Framework:** Next.js (App Router), React 19, TypeScript
- **Blockchain:** wagmi 3 + viem 2 for contract reads/writes
- **Identity:** `@worldcoin/minikit-js` — World ID verification + wallet auth via World App
- **State:** Zustand with localStorage persistence (`state/authStore.ts`)
- **UI:** Tailwind CSS v4, shadcn/ui (new-york style), lucide-react icons
- **Data Fetching:** TanStack React Query

### Smart Contracts (Worldchain Mainnet)
Addresses in `lib/contracts/index.ts`, vault layer in `lib/contracts/vault.ts`, ENS registrar in
`lib/contracts/registrar.ts`. The hardcoded defaults are the **live deployment** whitelisted under
the World App `HumanBondMultisig` (`app_925d0aaa3d9464e5d61690d94a68b401`), ENS parent
`humandbond.eth` — verified on-chain 2026-08-02 (see the header comment in `lib/contracts/index.ts`).
- **HumanBond Proxy** `0x7A9cE44218EFe38E9a98c9a01453aAa3A05bFC82` — always use this address for txs (UUPS proxy)
- **BondNFT** `0xb3E3B17f7c820F742935f26956474252390c369b` — soulbound bond certificate NFTs
- **MilestoneNFT** `0x676db63968F70A952d08dC321CAB020a96Ab178c` — yearly anniversary NFTs
- **TIME Token** `0x5A2beFadd1541e2133b96CcFf4136093047A1aE9` — rewards token
- **BondVaultModule** `0x86a2b943c17A9d1EA8C86ec45C2e7650BDdE1617` — shared-wallet entrypoint
- **HumanBondRegistrar** `0x32daDB84eA905396e0FD3329D44965c4A09a1944` — ENS subname registrar

Actions: `propose-bond`, `accept-bond`. Every address, the app_id and the ENS parent are overridable
by the matching `NEXT_PUBLIC_*` env var. A contract set is bound to the app_id it was deployed for
(nullifiers derive from it) — never mix addresses and app_ids from different deployments. The older
V5 set (`0x7822…` / `app_bfc3…`) is not whitelisted on this Developer Portal team.

**Developer Portal whitelist** (blocking — txs fail with `invalid_contract` without it):
HumanBond proxy, BondVaultModule, HumanBondRegistrar, and SafeProxyFactory
`0x4e1DCf7AD4e460CfD30791CCC4F9c8a4f820ec67` as contract entrypoints; USDC
`0x79A02482A880bCE3F13e09Da970dC34db4CD24d1` as a Permit2 token.

### ENS subnames (Bond names)

Every shared wallet is created with a `<label>.humanbond.eth` subname, owned by the Safe and
resolving to it. It is the (mandatory) third call of the vault-creation batch
(`lib/vault/createVault.ts`). The onboarding field is pre-filled with an auto-generated label —
`<usernameA>-<usernameB>` from the couple's World usernames, with numbered variants and a
`bond-<bondId hex>` fallback (`lib/ens/autoLabel.ts`) — so a couple that never touches the field
still gets a name. Naming UI + live availability are in `CreateVaultOnboarding` via
`useEnsAvailability`; label rules in `lib/ens/label.ts`. One name per bond instance, no renames. Registry lives on Worldchain (Durin L2Registry
`0x3DbB5CE73f3C1cb63D61A6Db73668D4cE10f371B` under `humanbond.eth`).

### Shared Wallet (Bond Vault)

Each bond can create a **Safe smart account** owned 2-of-2 by the partners. `BondVaultModule` is a
Safe *module* enabled on it, so it can move funds without owner signatures — that is what makes
small payments instant. **The module never holds funds; the money lives in the couple's Safe.**

- **USDC only.** The token is immutable in the module, so it can never move anything else. The Safe
  can still *receive* any token — the wallet screen lists those (WLD is watched) as not managed by
  the app and excluded from the 50/50 split.
- **≤10 USDC** executes immediately, capped at **25 USDC per bond per 24h** (shared, not per person).
  Above either limit, both partners must approve.
- **Dissolution splits the USDC 50/50** automatically, via a `try/catch` so a vault failure can never
  block a divorce.
- Vault address is counterfactual — derived from `(owners, bondId)` in `lib/vault/safeAddress.ts`,
  so it is known before the Safe is deployed. Verified against a real Safe on a mainnet fork.

Key files: `app/bond/[bondId]/page.tsx` (the wallet screen, `/bond/main`), `app/components/bond/`,
`app/components/vault/SendFundsForm.tsx`, `lib/vault/`, `lib/tx/` (every write waits for its receipt), `lib/hooks/useBondVault.ts`,
`useVaultSpends.ts`, `useVaultActions.ts`.

### Mock mode

`NEXT_PUBLIC_USE_MOCKS=1 npm run dev` — skips World ID and serves fake data. The floating panel has
two tabs: **Bond** (static marriage scenarios) and **Vault**, which is a *live simulation*
replicating the contract's threshold and budget rules. The "acting as" toggle switches between
partners so the two-signature approval flow is testable by one person.

### Authentication & State Flow
1. `app/page.tsx` — landing page gated by World ID verification
2. User verifies → MiniKit proof stored in Zustand `authStore` with 24-hour expiry
3. Wallet connected via `useWalletAuth()` (MiniKit `walletAuth` command)
4. `AuthGate` (mounted in the layouts of home, bond, agent, profile, marriage) redirects to `/` when not verified; API routes require the SIWE session cookie (`lib/server/session.ts`)
5. `WorldAppChecker` component prompts redirect to World App if MiniKit is unavailable

### Key Directories
- `app/components/marriage/` — all marriage-flow UI components (create/accept proposal, dashboard, NFT display)
- `lib/hooks/` — contract data hooks (`useProposals`, `useMarriageDetails`, `useVowNFT`, `useMilestoneNFTs`)
- `lib/worldcoin/` — World ID + wallet integration hooks
- `lib/wagmi/` — wagmi config and Worldchain network definition
- `components/ui/` — shadcn/ui base components (Dialog)

### Path Alias
`@/*` maps to the project root. Use `@/lib/...`, `@/app/...`, `@/components/...`, etc.