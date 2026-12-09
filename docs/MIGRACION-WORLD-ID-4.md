# HumanBond — Migración a MiniKit 2.x + IDKit 4 (World ID 4.0)

_Investigado el 2026-12-09. Fuentes: tarballs publicados en npm (inspeccionados con `npm pack`, sin instalar),
docs.world.org (descargadas hoy, idénticas a las copias guardadas antes), repos `worldcoin/world-id-protocol` y
`worldcoin/world-id-contracts`, y lecturas on-chain en World Chain (480)._

Convención: **[VERIFICADO]** = comprobado contra el código del paquete, la doc oficial o la cadena.
**[NO VERIFICADO]** = inferido o sin confirmación oficial; hay que probarlo antes de confiar en eso.

---

## 0. Resumen de decisiones

| Pregunta | Respuesta |
|---|---|
| ¿Hay que cambiar `HumanBond.sol` para salir con World ID 4 **ya**? | **No.** IDKit 4 con el preset `orbLegacy` devuelve una prueba **v3** (`merkle_root`, `nullifier`, `proof` ABI-encoded → `uint256[8]`) que entra tal cual en `propose()`/`accept()` vía `WorldIDRouter`. Condición: usar el **mismo `app_id`** con el que se inicializó el contrato (abajo está el detalle). |
| ¿Hay que cambiarlo **a mediano plazo**? | **Sí.** Una prueba v4 (`uint256[5]`, nullifier con scope del RP, `nonce`, `issuer_schema_id`, `expires_at_min`) **no** la puede verificar `WorldIDRouter.verifyProof`. Para aceptar v4 hace falta una función nueva que llame a `WorldIDVerifier.verify(...)` (`0x00000000009E00F9FE82CfeeBB4556686da094d7`). World ID 3.0 está "entrando en fase de sunsetting", aunque no hay fecha anunciada. |
| ¿Cuándo hacerlo? | Junto con el redeploy/upgrade de contratos de la Fase 5 del plan, que igual va a pasar por revisión de TFH. Se implementa el doble camino `proposeLegacy`/`proposeV4` que muestra la guía oficial de migración. |
| Paquetes | `@worldcoin/minikit-js@2.0.3`, `@worldcoin/idkit@4.6.0` (trae `@worldcoin/idkit-core@4.6.0` fijo). Sacar `@worldcoin/idkit-core@^2.1.0` como dependencia directa (o subirla a 4.6.0) y reemplazar los helpers de hashing que se eliminaron. Opcional: `@worldcoin/minikit-react@2.0.3`. |

---

## 1. Versiones objetivo y cambios que rompen

### 1.1 Versiones [VERIFICADO: npm registry, 2026-12-09]

| Paquete | Hoy (`package.json` / instalado) | Objetivo | Notas |
|---|---|---|---|
| `@worldcoin/minikit-js` | `^1.9.8` / 1.9.8 | **`2.0.3`** (latest, 2026-08-31) | peers opcionales: `viem ^2.21`, `wagmi ^3`, `siwe ^3`, `react 17–19`. Encaja con lo que ya tenemos. |
| `@worldcoin/idkit` | `4.2.1` | **`4.6.0`** (latest, 2026-10-21) | depende de `@worldcoin/idkit-core@4.6.0` **exacto**. |
| `@worldcoin/idkit-core` | `^2.1.0` / 2.1.0 | **quitar** de dependencias directas (o `4.6.0`) | ver 1.3: la v4 elimina `solidityEncode`, `encodeAction`, `generateSignal`, `hashToField` y el subpath `/backend`. |
| `@worldcoin/minikit-react` | — | `2.0.3` (opcional) | solo si queremos `useUserOperationReceipt`. |
| `@worldcoin/agentkit` | `^0.2.0` | `0.2.1` | no depende de esta migración. |

### 1.2 MiniKit 2.x: cambios que rompen [VERIFICADO: tipos y JS de 2.0.3 + doc `mini-apps/migration/minikit-v2`]

1. **`MiniKit.commandsAsync` y `MiniKit.commands` ya no existen**: son getters tipados `never`. Cada comando pasa a ser un método async estático: `MiniKit.walletAuth`, `MiniKit.sendTransaction`, `MiniKit.getPermissions`, `MiniKit.requestPermission`, `MiniKit.pay`, `MiniKit.signMessage`, `MiniKit.chat`, `MiniKit.share`, `MiniKit.sendHapticFeedback`, `MiniKit.closeMiniApp`…
2. **`verify` desaparece de MiniKit.** World ID pasa a `@worldcoin/idkit`. Dentro de World App, IDKit usa el transporte nativo (sin QR).
3. **Nueva forma de respuesta**: `{ executedWith: 'minikit' | 'wagmi' | 'fallback', data }`. Ya no hay `finalPayload`.
4. **Los errores se lanzan como excepción**, ya no vuelven como `status: 'error'`:
   - `SendTransactionError` → `.code`, `.details`
   - `WalletAuthError` → `.code`, `.details`
   - `RequestPermissionError` / `GetPermissionsError` → `.error_code`
   - `CommandUnavailableError` → `.reason` (`notInWorldApp` | `commandNotSupported` | `oldAppVersion`)
   - ⚠️ Nuestro `explainTxError` (`lib/worldcoin/txErrors.ts`) lee `error_code`. Hay que normalizar `.code` → `error_code` (snippet en 4.4).
5. **El barrel raíz solo exporta `MiniKit`, `WorldAppProvider` y `getWorldAppProvider`.** `Permission`, enums y tipos se importan desde `@worldcoin/minikit-js/commands`. `verifySiweMessage` sale de `@worldcoin/minikit-js/siwe` y `getIsUserVerified` de `@worldcoin/minikit-js/address-book`. **`VerificationLevel` ya no existe.**
6. **`sendTransaction`** recibe `{ chainId: 480, transactions: [{ to, data, value }] }` con calldata ya codificado. Devuelve `data.userOpHash`, ya no `transaction_id`. Lanza `invalid_operation` si `chainId !== 480`. El formato `transaction: [{address, abi, functionName, args}]` se tipa como deprecated (`LegacyTransaction`), pero **la implementación 2.0.3 lee solo `options.transactions`**: si se pasa el formato viejo, rompe.
7. **Permit2**: se eliminó SignatureTransfer (el campo `permit2: [...]`). Ahora se usa AllowanceTransfer (`Permit2.approve(token, spender, amount, 0)` dentro del batch). También se acepta `ERC20.approve()` estándar, y World App revoca la aprobación al terminar la tx.
8. **`walletAuth`**: el nonce tiene que ser **alfanumérico y de ≥ 8 caracteres** (el SDK lo valida con regex). Un UUID necesita `.replace(/-/g, '')`.
9. `signTypedData` queda deprecated.
10. Siguen sin cambios: `MiniKitProvider` (desde `@worldcoin/minikit-js/minikit-provider` o `/provider`, `props={{ appId, wagmiConfig? }}`), `MiniKit.user`, `MiniKit.isInstalled()`, `MiniKit.getUserByAddress()`, `MiniKit.getUserByUsername()`, `MiniKit.showProfileCard()`. Además se agrega `MiniKit.isInWorldApp()`.
11. **Fallback web**: si se pasa `wagmiConfig` al provider, fuera de World App `sendTransaction` se ejecuta **secuencialmente** con wagmi. Eso **no es atómico** (existe `PartialExecutionError`). Ver 4.3 para el batch del Safe.

### 1.3 IDKit 4 / idkit-core 4: cambios que rompen [VERIFICADO: `dist/*.d.ts` de 4.6.0]

- `IDKit.request({ app_id, action, rp_context, allow_legacy_proofs, ... }).preset(...)` → `pollUntilCompletion()` devuelve `{ success: true, result: IDKitResult } | { success: false, error }`. **Nunca lanza.**
- **`rp_context` es obligatorio**: `{ rp_id, nonce, created_at, expires_at, signature }`, firmado en el **servidor** con `signRequest` (`@worldcoin/idkit/signing` o `@worldcoin/idkit-core/signing`).
- **`allow_legacy_proofs` es obligatorio** (boolean).
- Presets: `proofOfHuman` (v4 con fallback v3 Orb), `orbLegacy` (**solo v3**), `secureDocumentLegacy`, `documentLegacy`, `deviceLegacy` (deprecated), `selfieCheck` (v4, fuerza no-legacy), `selfieCheckLegacy` (preview), `passport`, `mnc`, `identityCheck`.
- `signal` en los presets es `string` (ya no hay `AbiEncodedValue`). `hashSignal` interpreta un string `0x…` hex válido **como bytes** (`hashToField(bytes)`), y cualquier otro string como UTF-8. Por eso `signal: walletAddress` da exactamente `hashToField(abi.encodePacked(address))`, igual que en v3.
- `@worldcoin/idkit-core/hashing` **solo exporta `hashSignal`**. Desaparecen `solidityEncode`, `encodeAction`, `generateSignal`, `hashToField`, `packAndEncode` y `@worldcoin/idkit-core/backend`.
- Se renombraron tipos: `ISuccessResult` → `IDKitResult`, `IRpContext` → `RpContext`.

### 1.4 Inventario de call sites (grep `MiniKit.`, `commandsAsync`, `IDKit`, `idkit`)

| Archivo | Uso actual | Cambio |
|---|---|---|
| `app/components/Providers.tsx` | `MiniKitProvider` de `/minikit-provider`, `props={{ appId }}` | Sin cambios. **No** pasar `wagmiConfig` (ver 4.3). |
| `lib/worldcoin/initMiniKit.ts` | `MiniKit.isInstalled()`, `WORLD_ACTIONS.APP_ACCESS` | Compatible. Se puede simplificar con `MiniKit.isInWorldApp()`. `WorldVerificationLevel` y `APP_ACCESS` quedan obsoletos (2.6). |
| `lib/worldcoin/useWorldVerification.ts` | `commandsAsync.verify`, `VerifyCommandInput`, `VerificationLevel` | **Reescribir** sobre IDKit, o eliminar si se saca el gate de World ID del landing (2.6). |
| `app/page.tsx` | `verify('app-access')` como "login" | Reemplazar por `walletAuth` + SIWE (sección 3). |
| `app/components/marriage/CreateProposalForm.tsx` | `commandsAsync.verify` (Orb, signal = wallet) + `commandsAsync.sendTransaction(propose)`, `setTxHash(transaction_id)` | IDKit `orbLegacy` + calldata (2.4, 4.2). `txHash` pasa a ser `userOpHash`. |
| `app/marriage/proposals/page.tsx` | `verify` + `sendTransaction(accept)`, `sendTransaction(rejectProposal)` | Igual que arriba. |
| `app/home/page.tsx` | `sendTransaction(cancelProposal)` | Calldata (4.2). |
| `app/marriage/gallery/page.tsx` | `sendTransaction(manualCheckAndMint)` | Calldata. Hoy trata cualquier error como "no hay milestones". Con 2.x el error se lanza, así que el `catch` ya lo cubre. |
| `lib/hooks/useDissolution.ts` | 3× `sendTransaction` (`requestDissolution`, `cancelDissolutionRequest`, `executeDissolution`) | Calldata + `MiniKitError` → normalizar `SendTransactionError`. |
| `lib/hooks/useVaultActions.ts` | `sendAndConfirm` → `commandsAsync.sendTransaction({ transaction })` + `waitForMiniKitTx(transaction_id)`, más `createVault`, `proposeSpend`, `approveSpend`, `cancelSpend` | Calldata + `waitForUserOp(userOpHash)` (4.2, 4.5). |
| `lib/vault/createVault.ts` | devuelve `{address, abi, functionName, args}[]` | Devolver `CalldataTransaction[]` (4.3). |
| `lib/vault/waitForTx.ts` | polling `GET /api/v2/minikit/transaction/{id}` + viem | Reemplazar por `GET /api/v2/minikit/userop/{userOpHash}` (4.5). |
| `lib/hooks/useNotificationPermission.ts` | `commandsAsync.getPermissions/requestPermission`, `Permission` de la raíz | Sección 5. |
| `lib/worldcoin/useWalletAuth.ts` | `commandsAsync.walletAuth` con nonce de `Math.random()` en el cliente, sin verificar | Sección 3. |
| `lib/worldcoin/useWorldProfile.ts` | `MiniKit.getUserByAddress` | Sin cambios. |
| `app/components/agent/SelfieCheck.tsx`, `app/test/selfie_check/SelfieCheckTestClient.tsx` | `verify` con `VerificationLevel.Device` | IDKit `selfieCheck()` (v4) o `deviceLegacy()` (deprecated) (2.7). |
| `app/agent/create/page.tsx`, `app/test/agent_create/TestAgentCreateClient.tsx` | `verify` con `signal: solidityEncode(['address','uint256'], …)` de idkit-core v2 | IDKit + `signal: encodePacked(...)` de viem (2.8). |
| `lib/agents/worldIdBridge.server.ts` | `encodeAction`, `generateSignal`, `solidityEncode` de idkit-core v2 + protocolo bridge v3 hecho a mano | Reemplazar el hashing (2.8). El protocolo bridge v3 está **[NO VERIFICADO]** a futuro. |
| `app/api/test/identity_check/{signature,verify}` + `IdentityCheckTestClient.tsx` | Ya usan IDKit 4 (`signRequest`, `IDKit.request`, `/api/v4/verify`) | Es el patrón a copiar. Sacar `/test` antes de enviar a revisión. |
| `lib/mocks/mockTx.ts`, `lib/wagmi/config.ts` | Solo comentarios | Actualizar el texto. |

---

## 2. World ID 4.0 en la mini app

### 2.1 Cómo se ve una prueba v3 y una v4 [VERIFICADO: `IDKitResultV3/V4` en idkit-core 4.6.0 + doc integrate]

```jsonc
// protocol_version "3.0" (lo que toma hoy HumanBond.propose/accept)
{ "protocol_version": "3.0", "nonce": "...", "action": "propose-bond", "environment": "production",
  "responses": [{ "identifier": "orb",
    "signal_hash": "0x00c5…",
    "proof": "0x…",          // ABI-encoded uint256[8] (hex)  → decodeAbiParameters([{type:'uint256[8]'}])
    "merkle_root": "0x…",    // → root
    "nullifier": "0x…"       // → nullifierHash (scope: app_id + action)
  }] }

// protocol_version "4.0" (uniqueness)
{ "protocol_version": "4.0", "nonce": "0x…", "action": "propose-bond", "environment": "production",
  "responses": [{ "identifier": "proof_of_human",
    "signal_hash": "0x…",
    "proof": ["…","…","…","…","…"],  // uint256[5]: 4 = Groth16 comprimido, 5º = Merkle root
    "nullifier": "…",                  // scope: rp_id + action. Determinístico: misma persona + misma acción ⇒ mismo nullifier
    "issuer_schema_id": 1,             // 1 = proof_of_human, 9303 = passport, 9310 = mnc, 11 = selfie
    "expires_at_min": 1756166400 }] }
```

Nuestro contrato recibe `propose(address proposed, uint256 root, uint256 proposerNullifier, uint256[8] proof)` y
`accept(address proposer, uint256 root, uint256 acceptorNullifier, uint256[8] proof)`. **Solo calza con el formato v3.**

### 2.2 Qué `app_id` usa cada contrato [VERIFICADO on-chain, 2026-12-09]

Leí `externalNullifierPropose()` y `externalNullifierAccept()` y los comparé contra
`hashToField(abi.encodePacked(hashToField(appId), action))`:

| Proxy HumanBond | `app_id` que coincide | `GROUP_ID` |
|---|---|---|
| PROD `0x7822e66B…D541` (impl `0xc5e97f78…ef63`) | **`app_bfc3261816aeadc589f9c6f80a98f5df`** | 1 (Orb) |
| TEST `0x7A9cE442…FC82` (impl `0x1144e627…c0bd`) | **`app_925d0aaa3d9464e5d61690d94a68b401`** | 1 (Orb) |

⚠️ **Hallazgo:** el default hardcodeado de `WORLD_APP_CONFIG.APP_ID` en `lib/contracts/index.ts` es el de **TEST**
(`app_925d…`), mientras que CLAUDE.md dice que el de producción es `app_bfc3…`. Si se corre con las direcciones PROD
y sin `NEXT_PUBLIC_WORLD_APP_ID`, **todas** las pruebas v3 van a fallar en `verifyProof`. Durante la transición, el
`app_id` que se pasa a IDKit **tiene que ser** el del contrato al que se envía la tx.

La fuente de la implementación no está verificada en el explorer (Blockscout devuelve `is_verified: null`). Que el
contrato calcule `signalHash = hashToField(abi.encodePacked(msg.sender))` es una inferencia: el frontend manda
`signal: userWallet` y hoy funciona. **[NO VERIFICADO contra el código fuente.]**

### 2.3 Endpoint de firma RP (`rp_context`) [VERIFICADO: doc integrate + `signRequest` de idkit-server 1.2.0]

`signRequest({ signingKeyHex, action?, ttl? })` → `{ sig, nonce, createdAt, expiresAt }`. Para pruebas de unicidad
**hay que pasar `action`**, porque entra en el mensaje firmado. Las sesiones lo omiten.

Nuevo `app/api/world-id/rp-context/route.ts`, copiando el patrón de `app/api/test/identity_check/signature`:

```ts
import { NextResponse } from 'next/server';
import { signRequest } from '@worldcoin/idkit/signing';
import { WORLD_APP_CONFIG } from '@/lib/contracts';

export const runtime = 'nodejs';
const ALLOWED = new Set<string>([WORLD_APP_CONFIG.ACTIONS.PROPOSE_BOND, WORLD_APP_CONFIG.ACTIONS.ACCEPT_BOND]);

export async function POST(req: Request) {
  // TODO: exigir la sesión SIWE (sección 3). Sin auth, cualquiera puede pedir rp_context firmados.
  const { action } = (await req.json()) as { action?: string };
  if (!action || !ALLOWED.has(action)) return NextResponse.json({ error: 'invalid_action' }, { status: 400 });

  const rpId = process.env.WORLD_ID_RP_ID;               // "rp_…" de la MISMA app que WORLD_APP_CONFIG.APP_ID
  const key = process.env.WORLD_ID_RP_SIGNING_KEY;       // solo servidor. Nunca NEXT_PUBLIC_, nunca loguear
  if (!rpId || !key) return NextResponse.json({ error: 'rp_not_configured' }, { status: 500 });

  const s = signRequest({ signingKeyHex: key, action, ttl: 300 });
  return NextResponse.json({
    appId: WORLD_APP_CONFIG.APP_ID,
    rpContext: { rp_id: rpId, nonce: s.nonce, created_at: s.createdAt, expires_at: s.expiresAt, signature: s.sig },
  });
}
```

En el Developer Portal hay que abrir la app de **producción** (`app_bfc3…`) y la de test (`app_925d…`), apretar
"Enable World ID 4.0" (registro RP) y guardar `rp_id` + `signing_key`. La clave se muestra **una sola vez**. El
registro RP en la cadena tiene que figurar como `registered` antes del lanzamiento.

- Las variables `AGENTKIT_RP_ID` / `AGENTKIT_RP_SIGNING_KEY` que usa la ruta de test **no están en `.env.local`**.
  Hay que confirmar a qué `app_id` pertenece ese RP. **[NO VERIFICADO]**
- La doc dice que, si la mini app y World ID usan apps separadas, MiniKit se inicializa con el `app_id` de la mini
  app e IDKit con el de World ID. El SKILL oficial también avisa que `app_mode` (`mini-app` / `external`) se fija al
  crear la app. Que una app `mini-app` existente acepte el registro RP v4 se confirma en el Portal: la ruta de test
  ya funciona con `app_925d…`. Para `app_bfc3…` está **[NO VERIFICADO]**.

### 2.4 Pedido de la prueba: transición sin cambiar el contrato (Opción A)

Nuevo `lib/worldcoin/requestBondProof.ts`:

```ts
'use client';
import { IDKit, orbLegacy } from '@worldcoin/idkit';
import { decodeAbiParameters } from 'viem';

export type BondAction = 'propose-bond' | 'accept-bond';
export type LegacyBondProof = { root: bigint; nullifierHash: bigint; proof: readonly bigint[] /* len 8 */ };

export class WorldIdError extends Error {
  constructor(public readonly error_code: string) { super(`World ID: ${error_code}`); this.name = 'WorldIdError'; }
}

export async function requestBondProof(action: BondAction, wallet: `0x${string}`): Promise<LegacyBondProof> {
  const r = await fetch('/api/world-id/rp-context', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action }),
  });
  const body = await r.json();
  if (!r.ok) throw new WorldIdError(body.error ?? 'rp_context_failed');

  const request = await IDKit.request({
    app_id: body.appId,              // DEBE coincidir con el app_id del contrato (ver 2.2)
    action,
    rp_context: body.rpContext,
    allow_legacy_proofs: true,
  }).preset(orbLegacy({ signal: wallet })); // hex → hashToField(abi.encodePacked(address)) = lo que espera el contrato

  const done = await request.pollUntilCompletion();
  if (!done.success) throw new WorldIdError(done.error);      // p. ej. user_rejected, world_id_3_not_available
  const res = done.result;
  if (res.protocol_version !== '3.0') throw new WorldIdError('unexpected_v4_proof');
  const item = res.responses[0];

  const [proof] = decodeAbiParameters([{ type: 'uint256[8]' }], item.proof as `0x${string}`);
  return { root: BigInt(item.merkle_root), nullifierHash: BigInt(item.nullifier), proof };
}
```

Antes → después en `CreateProposalForm.tsx` (`handlePrenupConfirm`). `accept` en `app/marriage/proposals/page.tsx` es igual:

```ts
// ANTES
const { finalPayload: verifyPayload } = await MiniKit.commandsAsync.verify({
  action: WORLD_APP_CONFIG.ACTIONS.PROPOSE_BOND, signal: userWallet, verification_level: VerificationLevel.Orb,
});
if (verifyPayload.status === 'error') { ... }
const proofArray = decodeProof(verifyPayload.proof);
const { finalPayload: txPayload } = await MiniKit.commandsAsync.sendTransaction({ transaction: [{
  address: CONTRACT_ADDRESSES.HUMAN_BOND, abi: HUMAN_BOND_ABI, functionName: 'propose',
  args: [resolvedAddress, verifyPayload.merkle_root, verifyPayload.nullifier_hash, proofArray] }] });
setTxHash(txPayload.transaction_id || null);

// DESPUÉS
const p = await requestBondProof('propose-bond', userWallet as `0x${string}`);
const userOpHash = await sendCalls([{
  address: CONTRACT_ADDRESSES.HUMAN_BOND, abi: HUMAN_BOND_ABI, functionName: 'propose',
  args: [resolvedAddress, p.root, p.nullifierHash, p.proof],
}]);                                   // helper de 4.2. Lanza en error
setTxHash(userOpHash);                 // OJO: es userOpHash, NO un tx hash. Para el link a worldscan, resolver con 4.5
```

`lib/utils/decodeProof.ts` puede quedar (cortar el hex en 8 palabras de 32 bytes da lo mismo que
`decodeAbiParameters(uint256[8])`, porque es un array estático), pero conviene pasarlo a `bigint` en vez de strings.

**Verificación server-side (`/api/v4/verify`) para propose/accept:** no hace falta, porque el contrato es el
verificador. Si se quiere como preflight, mandar el `IDKitResult` **sin tocarlo**. Que el endpoint consuma cupo de
"max verifications" de la acción y después afecte otra cosa está **[NO VERIFICADO]**.

### 2.5 Presets, `allow_legacy_proofs`, nullifiers y `session_id`

- `orbLegacy` → **solo v3**. Es la única opción compatible con el contrato actual.
- `proofOfHuman` → si el usuario tiene credencial v4 devuelve **v4**. Con `allow_legacy_proofs: true` cae a v3
  cuando no la tiene. **No sirve con el contrato actual**: una parte de los usuarios recibiría v4 y la tx revertiría.
- `allow_legacy_proofs: true` acepta v3 durante la migración. `false` = solo v4, que es el cutover.
- **Nullifier de unicidad**: misma persona + misma acción ⇒ mismo valor, tanto en v3 como en v4. Pero **los dos
  espacios son distintos**: el nullifier v3 de una persona no se puede vincular con su nullifier v4. La guía oficial
  propone fijar `genesis_issued_at_min = TD` (fecha de transición) con `allow_legacy_proofs: true`. Así, quien obtuvo
  su credencial antes de TD sigue produciendo v3 y nadie aparece con dos identidades. El soporte de esa restricción
  junto con el fallback legacy en un solo request (`.constraints(CredentialRequest('proof_of_human', { signal, genesis_issued_at_min }))`)
  está **[NO VERIFICADO]**.
- **`session_id` / session proofs**: sirven para continuidad entre visitas (sign-in recurrente) y son **siempre v4**.
  No aplican a propose/accept, que son pruebas de unicidad.
- HumanBond **no guarda nullifiers** hoy (lo dice `docs/PLAN-PRODUCCION.md`). Eso permite 1 humano = N wallets. Si
  se arregla en la Fase 5, hay que guardar `mapping(uint256 => bool)` para los v3 y para los v4.

### 2.6 Landing (`app/page.tsx` + `useWorldVerification`, acción `app-access`)

Hoy se usa World ID como login, con acción de verificaciones ilimitadas y la prueba guardada en Zustand. La doc dice
explícitamente: _"Do not use World ID verification as a login substitute"_ (wallet-auth). En 4.0, el uso recurrente
de la misma acción es un anti-patrón: corresponde una session proof. **Recomendación:** gate con `walletAuth` + SIWE
verificado en el servidor (sección 3), y World ID solo en propose/accept. Si producto necesita "es humano" al
entrar, usar `IDKit.createSession` (v4, guardar `session_id`).

### 2.7 Selfie Check (`SelfieCheck.tsx`, `/test/selfie_check`)

`VerificationLevel.Device` no existe más. Hay dos opciones:

- `selfieCheck()`: v4, `allow_legacy_proofs: false`, **una vez por acción y usuario**. Para repetir, usar sessions con `CredentialRequest('selfie')`.
- `deviceLegacy()`: deprecated, solo para integraciones existentes.

En los dos casos hace falta `rp_context` y verificar en el servidor (`/api/v4/verify/{rp_id}`). Si no, el chequeo es
decorativo: el cliente puede devolver cualquier JSON.

### 2.8 Activación de agente (AgentBook) y bridge server-side

`app/agent/create/page.tsx` y `TestAgentCreateClient.tsx`:

```ts
// ANTES
import { solidityEncode } from '@worldcoin/idkit-core/hashing';
await MiniKit.commandsAsync.verify({ action: start.action,
  signal: solidityEncode(['address','uint256'], [start.agentAddress, BigInt(start.nonce)]),
  verification_level: VerificationLevel.Orb });

// DESPUÉS: mismo hash, porque hashSignal trata el hex como bytes = packAndEncode de v2
import { encodePacked } from 'viem';
const signal = encodePacked(['address', 'uint256'], [start.agentAddress, BigInt(start.nonce)]);
const req = await IDKit.request({ app_id: start.appId, action: start.action, rp_context, allow_legacy_proofs: true })
  .preset(orbLegacy({ signal }));
```

`AgentBook` exige pruebas emitidas bajo el `app_id` de **AgentKit**. Con IDKit 4, el `rp_context` tiene que firmarlo
**el RP de esa app**. Si `AGENTKIT_RP_ID/KEY` son de ella, IDKit 4 reemplaza tanto el `verify` como el bridge hecho a
mano. **[NO VERIFICADO]**

`lib/agents/worldIdBridge.server.ts` (reemplazo mínimo del hashing, misma semántica que v2):

```ts
// ANTES
import { encodeAction, generateSignal, solidityEncode } from '@worldcoin/idkit-core/hashing';
action: encodeAction(params.action),
signal: generateSignal(solidityEncode(['address','uint256'], [params.agentAddress, params.nonce])).digest,

// DESPUÉS (encodeAction(string) en v2 era la identidad; generateSignal(abi) = hashToField(encodePacked))
import { encodePacked, keccak256, toHex } from 'viem';
const hashToField = (hex: `0x${string}`) => toHex(BigInt(keccak256(hex)) >> 8n, { size: 32 });
action: params.action,
signal: hashToField(encodePacked(['address', 'uint256'], [params.agentAddress, params.nonce])),
// (alternativa: import { hashSignal } from '@worldcoin/idkit-core/hashing' v4 → hashSignal(encodePacked(...)))
```

Que el protocolo bridge v3 (`credential_types`, `verification_level`, AES-GCM) siga aceptándose a largo plazo está
**[NO VERIFICADO]**. Lo recomendable es pasarse a `IDKit.request` en Node: idkit-core 4 publica una entrada `node`,
cosa que v2 no tenía.

### 2.9 Verificación server-side (`POST /api/v4/verify/{rp_id}`) [VERIFICADO: OpenAPI]

- Base: `https://developer.world.org`. `rp_id` (`rp_…`) es lo recomendado y `app_id` todavía se acepta.
- **Reenviar el `IDKitResult` tal cual**, sin remapear `identifier` ni construir `verification_level`.
- Comprobar `result.environment === 'production'` **antes** de llamar, y `verification.success === true &&
  verification.environment === 'production'` **después**.
- Acepta v3 (`protocol_version: '3.0'`), v4 de unicidad y v4 de sesión. Errores conocidos: `app_not_migrated`, `all_verifications_failed`, `not_registered`.
- Guardar el nullifier: `NUMERIC(78,0)` con `UNIQUE(nullifier, action)`. Nunca hacer upsert.
- `app/api/test/identity_check/verify/route.ts` ya hace lo básico, pero **no** comprueba `environment` ni guarda el nullifier.

### 2.10 Verificación ON-CHAIN con 4.0 [VERIFICADO: doc onchain-verification + `world-id-protocol/contracts`]

- **`WorldIDVerifier` (proxy, World Chain 480): `0x00000000009E00F9FE82CfeeBB4556686da094d7`.** Coincide con
  `deployments/core/production.json` y tiene código on-chain. Staging: `0x703a6316c975DEabF30b637c155edD53e24657DB`.
- v3 sigue en `WorldIDRouter` `0x17B354dD2595411ff79041f930e491A4Df39A278`, con `verifyProof(root, groupId=1,
  signalHash, nullifierHash, externalNullifierHash, uint256[8])`. Tiene código on-chain.
- Interfaz v4:

```solidity
function verify(uint256 nullifier, uint256 action, uint64 rpId, uint256 nonce, uint256 signalHash,
                uint64 expiresAtMin, uint64 issuerSchemaId, uint256 credentialGenesisIssuedAtMin,
                uint256[5] calldata zeroKnowledgeProof) external view;
// errores: ExpirationTooOld, InvalidMerkleRoot, UnregisteredIssuerSchemaId, PublicInputNotInField
```

- Mapeo desde IDKit:
  - `nullifier` = `responses[i].nullifier`
  - **`action` = `uint256(keccak256(bytes(action))) >> 8`**. Solo la acción: **ya no** existe el `externalNullifier = H(H(appId) ‖ action)`, el scope lo da `rpId`.
  - `rpId` = forma numérica (`uint64`) de `rp_context.rp_id`. Presumiblemente `rp_` + 16 hex → `uint64`. **[NO VERIFICADO el parseo exacto]**
  - `nonce` = el `nonce` top-level (el de la firma RP)
  - `signalHash` = `responses[i].signal_hash`. **El contrato tiene que recalcularlo** desde `msg.sender` y no aceptarlo como input libre.
  - `expiresAtMin` = `responses[i].expires_at_min`
  - `issuerSchemaId` = `responses[i].issuer_schema_id`. **Fijarlo a 1** en el contrato. Si no, una credencial passport (9303) también pasaría.
  - `credentialGenesisIssuedAtMin` = la restricción del request (0 si no hay)
  - `proof` = `uint256[5]`
- **¿Se puede mandar una prueba v4 al HumanBond actual? No.** Distinto verificador, distinta firma de función y
  `uint256[5]` en vez de `uint256[8]`.
- **¿Se pueden mandar pruebas v3 legacy de IDKit 4 al contrato actual? Sí**, con `orbLegacy` y el `app_id`
  correcto, mientras World ID 3 siga vivo. El README de `world-id-contracts` dice: _"World ID 3.0 is entering a
  sunsetting phase. While it is still actively used in production and supported…"_. No hay fecha.

Boceto para el upgrade o redeploy de la Fase 5 (agregar al final del storage si es UUPS):

```solidity
interface IWorldIDVerifier { function verify(uint256,uint256,uint64,uint256,uint256,uint64,uint64,uint256,uint256[5] calldata) external view; }

IWorldIDVerifier public constant WORLD_ID_V4 = IWorldIDVerifier(0x00000000009E00F9FE82CfeeBB4556686da094d7);
uint64  public rpId;                 // setter acotado o en initializeV2
uint256 public genesisMin;           // TD de la transición (0 = sin restricción)
uint256 internal constant ACTION_PROPOSE = uint256(keccak256(bytes("propose-bond"))) >> 8;
uint256 internal constant ACTION_ACCEPT  = uint256(keccak256(bytes("accept-bond")))  >> 8;
mapping(uint256 => bool) public usedV3;   // si se decide guardar nullifiers
mapping(uint256 => bool) public usedV4;

function proposeV4(address proposed, uint256 nullifier, uint256 nonce, uint64 expiresAtMin, uint256[5] calldata proof) external {
    uint256 signalHash = uint256(keccak256(abi.encodePacked(msg.sender))) >> 8;
    WORLD_ID_V4.verify(nullifier, ACTION_PROPOSE, rpId, nonce, signalHash, expiresAtMin, 1, genesisMin, proof);
    _propose(msg.sender, proposed /*, nullifier, isV4 = true */);
}
// propose(...) actual queda como camino legacy (WorldIDRouter) hasta el cutover.
```

Si se usa `genesisMin`, IDKit tiene que pedir exactamente el mismo valor; si no, la prueba no verifica. Además,
`ExpirationTooOld` obliga a mandar la tx enseguida después de obtener la prueba.

---

## 3. `walletAuth` / SIWE en 2.x [VERIFICADO: doc wallet-auth + tipos `/siwe`]

- Nonce: **alfanumérico, ≥ 8 caracteres**, generado **en el servidor** y atado a una cookie.
- Resultado: `{ executedWith, data: { address, message, signature } }`. En error lanza `WalletAuthError(code)` con `malformed_request`, `user_rejected` o `generic_error`.
- `verifySiweMessage(payload, nonce, statement?, requestId?, viemClient?)` → `{ isValid, siweMessageData }`. Se importa desde **`@worldcoin/minikit-js/siwe`**. Por defecto usa un cliente público de Worldchain, porque las smart wallets necesitan ERC-1271/6492.
- Después de un `walletAuth` exitoso, MiniKit actualiza `MiniKit.user.walletAddress`.

Hoy `useWalletAuth.ts` genera el nonce con `Math.random()` en el cliente y **no verifica nada**. El comentario dice
"No backend SIWE verification needed". Así cualquiera puede hacerse pasar por otra wallet ante `/api/*`.

```ts
// app/api/auth/nonce/route.ts
import { cookies } from 'next/headers';
export async function GET() {
  const nonce = crypto.randomUUID().replace(/-/g, '');
  (await cookies()).set('siwe', nonce, { httpOnly: true, secure: true, sameSite: 'strict', maxAge: 300 });
  return Response.json({ nonce });
}

// app/api/auth/complete-siwe/route.ts
import { cookies } from 'next/headers';
import { verifySiweMessage } from '@worldcoin/minikit-js/siwe';
import type { MiniAppWalletAuthSuccessPayload } from '@worldcoin/minikit-js/commands';
export async function POST(req: Request) {
  const { payload, nonce } = (await req.json()) as { payload: MiniAppWalletAuthSuccessPayload; nonce: string };
  const jar = await cookies();
  if (!nonce || nonce !== jar.get('siwe')?.value) return Response.json({ isValid: false }, { status: 400 });
  jar.delete('siwe');                                  // un solo uso
  const { isValid, siweMessageData } = await verifySiweMessage(payload, nonce, 'Connect to HumanBond');
  if (!isValid) return Response.json({ isValid: false }, { status: 401 });
  // emitir cookie de sesión firmada con siweMessageData.address
  return Response.json({ isValid: true, address: siweMessageData.address });
}
```

```ts
// lib/worldcoin/useWalletAuth.ts: ANTES
const { finalPayload } = await MiniKit.commandsAsync.walletAuth({ nonce, requestId: '0', expirationTime, notBefore, statement });
if (finalPayload.status === 'error') { ... }
const address = finalPayload.address;

// DESPUÉS
const { nonce } = await fetch('/api/auth/nonce', { cache: 'no-store' }).then((r) => r.json());
const res = await MiniKit.walletAuth({
  nonce, statement: 'Connect to HumanBond',
  expirationTime: new Date(Date.now() + 7 * 24 * 3600_000), notBefore: new Date(Date.now() - 60_000),
});                                                    // lanza WalletAuthError si el usuario cancela
if (res.executedWith === 'fallback') throw new Error('Open in World App');
const v = await fetch('/api/auth/complete-siwe', { method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ payload: res.data, nonce }) }).then((r) => r.json());
if (!v.isValid) throw new Error('SIWE verification failed');
setWalletAddress(v.address);
```

Hay que mantener la ruta corta `MiniKit.user?.walletAddress`, pero solo como pista de UI. Que valga como prueba de
sesión **no** está garantizado.

---

## 4. `sendTransaction` en 2.x

### 4.1 Payload y resultado [VERIFICADO]

```ts
await MiniKit.sendTransaction({ chainId: 480, transactions: [{ to, data, value /* hex, opcional */ }] });
// → { executedWith: 'minikit', data: { userOpHash, status: 'success', version, from, timestamp } }
// error → throw SendTransactionError(code, details)
//   code ∈ invalid_operation | user_rejected | input_error | simulation_failed | transaction_failed | generic_error |
//          disallowed_operation | validation_error | invalid_contract | malicious_operation | daily_tx_limit_reached |
//          permitted_amount_exceeds_slippage | permitted_amount_not_found
```

`value` tiene que ser hex válido. El SDK pasa `bigint`/`number` a string y valida.

### 4.2 Helper único `lib/worldcoin/sendCalls.ts`

```ts
import { MiniKit } from '@worldcoin/minikit-js';
import type { CalldataTransaction } from '@worldcoin/minikit-js/commands';
import { encodeFunctionData, toHex, type Abi } from 'viem';

export type ContractCall = {
  address: `0x${string}`; abi: Abi | readonly unknown[]; functionName: string; args?: readonly unknown[]; value?: bigint;
};

export const toCalldata = (c: ContractCall): CalldataTransaction => ({
  to: c.address,
  data: encodeFunctionData({ abi: c.abi as Abi, functionName: c.functionName, args: c.args ?? [] }),
  value: toHex(c.value ?? 0n),
});

/** Devuelve el userOpHash. Lanza SendTransactionError / CommandUnavailableError. */
export async function sendCalls(calls: ContractCall[]): Promise<`0x${string}`> {
  const res = await MiniKit.sendTransaction({ chainId: 480, transactions: calls.map(toCalldata) });
  if (res.executedWith === 'fallback') throw new Error('sendTransaction fallback not supported');
  return res.data.userOpHash as `0x${string}`;
}
```

⚠️ Con MiniKit 1.x mandábamos números como **strings** (`amount.toString()`, `proofArray` de strings). viem
`encodeFunctionData` espera `bigint` para `uint256`. Hay que convertir en `proposeSpend` (`args: [to, amount]`), en
`propose`/`accept` (`proof` de 2.4 ya es `bigint[]`) y donde aparezca otro `toString()`.

Antes → después (patrón para `useDissolution`, `home`, `gallery`, `proposals.reject`, `useVaultActions`):

```ts
// ANTES
const { finalPayload } = await MiniKit.commandsAsync.sendTransaction({ transaction: [{
  address: CONTRACT_ADDRESSES.HUMAN_BOND, abi: HUMAN_BOND_ABI as never, functionName: 'requestDissolution', args: [partnerAddress] }] });
if (finalPayload.status === 'error') throw new MiniKitError(finalPayload);

// DESPUÉS
const userOpHash = await sendCalls([{ address: CONTRACT_ADDRESSES.HUMAN_BOND, abi: HUMAN_BOND_ABI,
  functionName: 'requestDissolution', args: [partnerAddress] }]);
await waitForUserOp(userOpHash);          // si la UI necesita confirmación (4.5)
```

`useVaultActions.sendAndConfirm`:

```ts
async function sendAndConfirm(calls: ContractCall[], ctx: Ctx) {
  const userOpHash = await sendCalls(calls);
  ctx.confirming();
  return waitForUserOp(userOpHash);
}
```

### 4.3 Batch de creación del Safe (`lib/vault/createVault.ts`)

El batch se mantiene con las mismas tres llamadas y el mismo orden: `createProxyWithNonce` → `registerVault` →
`register`. Lo único que cambia es el tipo de retorno:

```ts
// ANTES: transaction: CreateVaultTx[]  ({ address, abi, functionName, args })
// DESPUÉS
import { toCalldata } from '@/lib/worldcoin/sendCalls';
const transactions = [
  toCalldata({ address: VAULT_ADDRESSES.SAFE_PROXY_FACTORY, abi: SAFE_PROXY_FACTORY_ABI, functionName: 'createProxyWithNonce',
               args: [VAULT_ADDRESSES.SAFE_SINGLETON, initializer, vaultSaltNonce(bondId, epoch)] }),
  toCalldata({ address: VAULT_ADDRESSES.BOND_VAULT_MODULE, abi: BOND_VAULT_MODULE_ABI, functionName: 'registerVault',
               args: [bondId, vaultAddress] }),
  toCalldata({ address: BOND_REGISTRAR_ADDRESS, abi: BOND_REGISTRAR_ABI, functionName: 'register', args: [ensLabel] }),
];
return { vaultAddress, transactions };
// useVaultActions.createVault: await MiniKit.sendTransaction({ chainId: 480, transactions }) (vía sendCalls)
```

- `vaultSaltNonce` tiene que devolver `bigint`. Revisar el tipo.
- **Atomicidad**: en World App el batch va como una sola user operation. El comentario de `createVault.ts` (wallet y
  nombre nacen juntos o no nacen) depende de eso. Que el batch revierta entero es **[NO VERIFICADO en 2.x]**, aunque
  la doc lo presenta como "batch". **Fuera de World App, con `wagmiConfig` en el provider, se ejecuta secuencialmente
  y NO es atómico.** Por eso **no** pasar `wagmiConfig` a `MiniKitProvider`, o bloquear `createVault` fuera de World App.
- La whitelist del Portal no cambia: proxy HumanBond, BondVaultModule, HumanBondRegistrar, SafeProxyFactory. El
  módulo se alcanza por `delegatecall` y no se whitelistea.
- **Permit2**: hoy no usamos Permit2 en ningún lado (grep vacío). El USDC whitelisted como "Permit2 token" solo
  importa si un contrato nuestro hace `permit2.transferFrom`. Si en el futuro se agrega "depositar al baúl" vía
  contrato, usar `Permit2.approve(token, spender, uint160 amount, 0)` + la llamada en el mismo batch, o
  `USDC.approve()`. SignatureTransfer ya no existe.

### 4.4 Errores: adaptar `explainTxError`

```ts
// lib/worldcoin/txErrors.ts → asPayload()
function asPayload(input: unknown): MiniKitErrorPayload | null {
  if (!input || typeof input !== 'object') return null;
  const o = input as Record<string, unknown>;
  // MiniKit 2: SendTransactionError / WalletAuthError → .code; RequestPermissionError → .error_code; WorldIdError → .error_code
  const error_code = (o.error_code ?? o.code) as string | undefined;
  return { ...(o as MiniKitErrorPayload), error_code, details: o.details as MiniKitDetails | undefined };
}
```

Hay que agregar casos: `CommandUnavailableError` (`.reason === 'oldAppVersion'` → "actualizá World App"), los
códigos nuevos (`invalid_operation`, `disallowed_operation`, `validation_error`, `malicious_operation`) y los de
IDKit (`world_id_3_not_available`, `world_id_4_not_available`, `credential_unavailable`, `invalid_rp_signature`,
`rp_signature_expired`, `inclusion_proof_pending`, `max_verifications_reached`, `nullifier_replayed`).
`user_insufficient_funds_for_paymaster` no aparece en el enum de 2.0.3, pero `details` sigue existiendo. Conviene
mantener el caso.

### 4.5 Esperar la confirmación (`lib/vault/waitForTx.ts`)

El comando **resuelve cuando se envía**, no cuando se mina. Hay tres opciones:

1. **Portal (recomendado, sin dependencias nuevas)** [VERIFICADO: OpenAPI]:
   `GET https://developer.world.org/api/v2/minikit/userop/{userOpHash}` → `{ status: 'pending'|'success'|'failed', transaction_hash, sender, nonce }`.
2. `@worldcoin/minikit-react@2.0.3`: `useUserOperationReceipt({ client }).poll(userOpHash)` → `{ transactionHash, receipt }`. Es un hook, no sirve fuera de React.
3. viem `waitForUserOperationReceipt` necesita un bundler RPC. **[NO VERIFICADO]** que haya uno público para World App. No recomendado.

**No** pasar el `userOpHash` a `waitForTransactionReceipt`, porque no es un tx hash.

```ts
// reemplaza resolveTransactionHash()
const USEROP_ENDPOINT = 'https://developer.world.org/api/v2/minikit/userop';
export async function resolveUserOp(userOpHash: string, { deadline }: { deadline: number }): Promise<Hash> {
  while (Date.now() < deadline) {
    const res = await fetch(`${USEROP_ENDPOINT}/${userOpHash}`, { cache: 'no-store' }).catch(() => null);
    if (res?.ok) {
      const b = (await res.json()) as { status: string; transaction_hash: string | null };
      if (b.status === 'failed') throw new TxConfirmationError('transaction_failed', '…', userOpHash, (b.transaction_hash as Hash) ?? null);
      if (b.status === 'success' && b.transaction_hash) return b.transaction_hash as Hash;
    }
    await sleep(POLL_INTERVAL_MS);
  }
  throw new TxConfirmationError('confirmation_timeout', '…', userOpHash);
}
// waitForUserOp(userOpHash) = resolveUserOp + client.waitForTransactionReceipt({ hash }) + chequeo de 'reverted' (igual que hoy)
```

Hay que renombrar `transactionId` → `userOpHash` en `TxConfirmationError`. Ya no hace falta `app_id` en la URL.

---

## 5. Notificaciones en 2.x

### 5.1 Cliente (`lib/hooks/useNotificationPermission.ts`) [VERIFICADO: tipos + doc]

```ts
// ANTES
import { MiniKit, Permission } from '@worldcoin/minikit-js';
MiniKit.commandsAsync.getPermissions().then(({ finalPayload }) => finalPayload?.status === 'success' && finalPayload.permissions?.notifications === true)
const { finalPayload } = await MiniKit.commandsAsync.requestPermission({ permission: Permission.Notifications });

// DESPUÉS
import { MiniKit } from '@worldcoin/minikit-js';
import { Permission, RequestPermissionErrorCodes } from '@worldcoin/minikit-js/commands';

MiniKit.getPermissions()
  .then((r) => setStatus(r.executedWith === 'minikit' && r.data.permissions.notifications === true ? 'granted' : 'not_granted'))
  .catch(() => setStatus('not_granted'));

try {
  await MiniKit.requestPermission({ permission: Permission.Notifications });
  setStatus('granted');
} catch (e) {
  const code = (e as { error_code?: string }).error_code;
  setStatus(code === RequestPermissionErrorCodes.AlreadyGranted ? 'granted' : 'not_granted');
  // already_requested: el prompt ya se mostró y se rechazó; no se puede volver a pedir, hay que mandar a Ajustes
}
```

### 5.2 Servidor (`app/api/notify/route.ts`): la API no cambia con MiniKit 2

`POST https://developer.world.org/api/v2/minikit/send-notification` con `Authorization: Bearer <API key>`. Ya lo
usamos. Requisitos [VERIFICADO: OpenAPI + guía]:

- `app_id` y `mini_app_path` (`worldapp://mini-app?app_id=<mismo app_id>&path=…`) obligatorios. `wallet_addresses` admite hasta 1000 por llamada.
- `localisations` **tiene que incluir `en`**. Si existe `localisations`, se ignoran `title`/`message`. Límites: título ≤ 30, mensaje ≤ 200. Se puede usar `${username}`.
- Apps no verificadas: 40 notificaciones cada 4 h. Errores: `unverified_app_limit_reached`, `external_app_not_allowed`, `invalid_api_key`.
- El permiso hay que habilitarlo también en el Developer Portal (Advanced settings).
- **Pendiente propio** (plan, sección 3.9): hoy `/api/notify` no tiene autenticación. Las notificaciones las tiene que disparar el servidor ante eventos on-chain reales, con sesión SIWE, y solo con contenido funcional.

---

## 6. Checklist ordenada de migración

1. **Portal**: en `app_bfc3…` (PROD) y `app_925d…` (TEST), activar "World ID 4.0" (RP), guardar `rp_id` y `signing_key` en el secret store (Vercel) como `WORLD_ID_RP_ID` / `WORLD_ID_RP_SIGNING_KEY`, y confirmar que el registro RP figura `registered` en production. Confirmar que existen las acciones `propose-bond` / `accept-bond` y si hace falta crear acciones v4 **[NO VERIFICADO]**.
2. **Arreglar el default de `WORLD_APP_CONFIG.APP_ID`** (hoy es TEST) y alinear CLAUDE.md. Agregar un chequeo de arranque: `externalNullifierPropose()` del proxy configurado == `H(H(APP_ID) ‖ 'propose-bond')` (script en 2.2).
3. `package.json`: `@worldcoin/minikit-js@2.0.3`, `@worldcoin/idkit@4.6.0`, quitar `@worldcoin/idkit-core` (o `4.6.0`). Opcional `@worldcoin/minikit-react@2.0.3`.
4. Reemplazar el hashing de idkit-core v2 (`worldIdBridge.server.ts`, `agent/create`, `test/agent_create`) por viem (2.8).
5. Crear `sendCalls` + `toCalldata` (4.2) y migrar los ~13 call sites de `sendTransaction`, pasando los args numéricos a `bigint`.
6. Pasar `createVault.ts` a calldata y no dar fallback wagmi (4.3).
7. `waitForTx.ts` → `userOpHash` + endpoint `/userop` (4.5). `CreateProposalForm` deja de mostrar `transaction_id` como tx hash.
8. Adaptar `explainTxError` a errores lanzados (4.4).
9. Crear `/api/world-id/rp-context` (con sesión) y `requestBondProof` con `orbLegacy` (2.3, 2.4). Migrar propose y accept.
10. SIWE real: `/api/auth/nonce`, `/api/auth/complete-siwe`, cookie de sesión. Proteger `/api/*` (sección 3).
11. Landing: sacar el gate `app-access` de World ID (2.6). Eliminar `useWorldVerification` y el `proof` guardado en `authStore`.
12. Selfie Check: decidir entre `selfieCheck` (v4) y quitarlo de v1. Si queda, verificarlo en el servidor (2.7).
13. Permisos de notificaciones (5.1).
14. Probar en dispositivo real (ngrok) con dos cuentas: propose → accept → crear baúl → gasto chico → gasto grande con doble firma → disolución. Probar también con **un usuario Orb verificado recientemente** (riesgo R1).
15. Fase 5 (contratos): `proposeV4/acceptV4` con `WorldIDVerifier`, `issuerSchemaId == 1`, nullifiers guardados (v3 y v4), `genesisMin`. Después del deploy, pasar el frontend a `proofOfHuman` + `allow_legacy_proofs: true` y enrutar según `protocol_version`. Fijar la fecha de cutover (`false`).
16. Borrar `/test/*`, `app/api/test/*`, `USE_MOCKS`, `BYPASS_AGENTBOOK` del build de producción antes de enviar a revisión.

## 7. Riesgos

| # | Riesgo | Mitigación |
|---|---|---|
| R1 | **Usuarios que no pueden generar una prueba v3** (error `world_id_3_not_available`, por ejemplo verificados en el Orb después de la llegada de v4). Con `orbLegacy` no podrían proponer ni aceptar. **[NO VERIFICADO]** que exista ese caso. | Probarlo con una cuenta nueva. Si pasa, adelantar el camino v4 on-chain (paso 15). |
| R2 | Sunset de World ID 3 / `WorldIDRouter` sin fecha. | No dejar la Opción A como estado final. |
| R3 | `app_id` equivocado (default TEST con direcciones PROD) ⇒ todas las tx de propose/accept revierten. | Paso 2. |
| R4 | Upgrade UUPS de HumanBond choca con las reglas de contratos custodiales (multisig 1-de-2 con TFH, aviso de 48–72 h). La doc on-chain de World ID *recomienda* proxy upgradeable para poder migrar. | Hacer el cambio v4 en el redeploy de la Fase 5, con el esquema aprobado por TFH. |
| R5 | Batch no atómico fuera de World App (fallback wagmi). | No pasar `wagmiConfig` y bloquear fuera de World App. |
| R6 | Args como string ⇒ `encodeFunctionData` lanza. | Tipar `ContractCall.args` con la ABI (`as const`) y pasar a `bigint`. |
| R7 | Nullifiers v3 y v4 no vinculables ⇒ doble identidad en la transición si se guardan nullifiers. | `genesis_issued_at_min = TD` en IDKit y en el contrato, como indica la guía oficial. |
| R8 | `rp_context` sin auth ⇒ se pueden pedir firmas a nombre de la app. | Exigir sesión SIWE y rate limit. |
| R9 | Bridge v3 hecho a mano (`worldIdBridge.server.ts`) puede dejar de funcionar. | Migrar a IDKit 4 (Node) o al flujo nativo de la mini app. |
| R10 | `ExpirationTooOld` en v4 si la tx sale tarde. | Pedir la prueba justo antes de `sendTransaction` y no cachearla. |

## 8. Reglas de revisión de World App que nos aplican

**App Review / Policy** ([policy](https://docs.world.org/mini-apps/guidelines/policy.md)):
- Integración **viva** con MiniKit o IDKit que funcione en la prueba. "Meaningful integrations" de World ID + Wallet.
- **Nada de demo, trial ni beta**: la app tiene que ser la versión final. Rutas `/test`, mocks y textos "demo" ⇒ rechazo.
- Los revisores tienen que poder entrar y probar. Para nosotros, el flujo de **dos personas**: hay que dar cuentas o instrucciones.
- Formulario completo y preciso, contacto actualizado, **email de soporte válido**.
- Nombre: sin "World", sin términos genéricos, sin emojis ni caracteres especiales. Descripción simple de **< 25 palabras**.
- Privacidad: **consentimiento antes de recolectar o guardar datos** y minimización (aplica a los datos que mandamos al LLM).
- Cumplimiento regulatorio en cada jurisdicción elegida. Es una función financiera: elegir países con revisión legal.
- Técnicos: funcionar con mala conexión, **sin carga infinita**, mismas features en iOS y Android, cumplir las reglas de App Store y Play.

**App Guidelines** ([app-guidelines](https://docs.world.org/mini-apps/guidelines/app-guidelines.md)):
- Mobile-first: tabs abajo, sin menú hamburguesa, sin footers ni scroll excesivo. Evitar el bounce en iOS (`100dvh`, `overscroll-behavior: none`).
- **Mostrar usernames, no direcciones.**
- Carga inicial de 2–3 s y acciones de < 1 s, con feedback visual.
- No decir "official" ni usar el logo de World.
- **Memberships & Yield**: prohibido vender acceso a más rendimiento. TIME y `claimYield` no son pagos, pero conviene evitar la palabra "yield" en la UI.
- **NFTs en iOS**: mostrar los NFTs propios está permitido, pero **la propiedad del NFT no puede desbloquear funciones**. Revisar que BondNFT y MilestoneNFT no habiliten features.
- Sin juegos de azar ni preventas de tokens.
- Localización recomendada: en, es, th, ja, ko, pt.
- Ícono cuadrado sin fondo blanco. Content card de 345×240 @3x PNG, sin texto y con los 94 px de abajo libres.

**Smart contracts** ([smart-contract-development-guidelines](https://docs.world.org/mini-apps/guidelines/smart-contract-development-guidelines.md)). Aplican porque HumanBond y el módulo gestionan fondos de los usuarios:
- Contratos de custodia **inmutables**, o upgrade con **multisig donde TFH tiene 1 de 2 llaves**, aprobación escrita de TFH y aviso público de 48–72 h.
- **Ninguna función de owner** que transfiera, retire o reasigne fondos de usuarios.
- Tests completos (Foundry), **≥ 90 % de cobertura** en lógica de custodia, NatSpec en todas las funciones públicas y externas, repo compartido con TFH, auditoría recomendada.
- OpenZeppelin y CEI. Sin loops sin límite, sin direcciones privilegiadas hardcodeadas, sin `call`/`delegatecall` arbitrarios.

**Notificaciones** ([features-and-guidelines](https://docs.world.org/mini-apps/guidelines/features-and-guidelines.md)):
- Solo funcionales, nada de marketing. Directamente relacionadas con la app y relevantes para el usuario. Si no se cumple, pueden desactivar el permiso.

**Diseño** ([design-guidelines](https://docs.world.org/mini-apps/guidelines/design-guidelines.md)): padding de 24 px, botones a 24 px del área segura y del teclado, tab bar y drawers a 12 px de la barra del sistema, toasts centrados debajo del header, y no poner interacciones cerca de los controles de arriba a la derecha.

**WebView** ([webview-spec](https://docs.world.org/mini-apps/more/webview-spec.md)): no abrir ventanas nuevas (`window.open`) y no usar `alert()` en iOS.

**Seguridad** ([FAQ](https://docs.world.org/mini-apps/more/faq.md)): no confiar en payloads del cliente. **World ID (IDKit), Pay y Wallet Auth se verifican en el backend.** Los comandos que se disparan al cargar van dentro del mismo `useEffect` que instala MiniKit.

**Transacciones**: whitelist de contratos y tokens en Portal → Mini App → Permissions; si falta, la tx falla con `invalid_contract`. Solo mainnet, sin testnet.

## 9. Fuentes

- MiniKit 2.0: https://docs.world.org/mini-apps/migration/minikit-v2.md
- Send Transaction: https://docs.world.org/mini-apps/commands/send-transaction.md
- Get User Operation: https://docs.world.org/api-reference/developer-portal/get-user-operation.md
- Wallet Auth: https://docs.world.org/mini-apps/commands/wallet-auth.md
- Request / Get Permissions: https://docs.world.org/mini-apps/commands/request-permission.md, https://docs.world.org/mini-apps/commands/get-permissions.md
- Send Notification: https://docs.world.org/mini-apps/commands/how-to-send-notifications.md, https://docs.world.org/api-reference/developer-portal/send-notification.md
- World ID 4.0 migration: https://docs.world.org/world-id/4-0-migration.md
- IDKit integrate / credentials / mini apps / signatures / session proofs: https://docs.world.org/world-id/idkit/integrate.md, https://docs.world.org/world-id/idkit/credentials.md, https://docs.world.org/world-id/idkit/mini-apps.md, https://docs.world.org/world-id/idkit/signatures.md, https://docs.world.org/world-id/idkit/session-proofs.md
- Verify v4 API: https://docs.world.org/api-reference/developer-portal/verify.md
- On-chain verification: https://docs.world.org/world-id/idkit/onchain-verification.md
- World ID SKILL (gotchas): https://docs.world.org/world-id/SKILL.md
- `IWorldIDVerifier.sol` y deployments: https://github.com/worldcoin/world-id-protocol/tree/main/contracts (`deployments/core/production.json`)
- World ID 3.0 sunsetting: https://github.com/worldcoin/world-id-contracts
- npm: `@worldcoin/minikit-js@2.0.3`, `@worldcoin/idkit@4.6.0`, `@worldcoin/idkit-core@4.6.0`, `@worldcoin/minikit-react@2.0.3`
