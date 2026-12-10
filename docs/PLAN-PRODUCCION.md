# HumanBond — Plan para llevarlo a producción en World App

_Armado el 2026-12-09 a partir de 6 revisiones del código (contratos, agentes, frontend, docs, requisitos de World App y UX). Este repo (`humandeploy`) es la base; el repo oficial y la rama Stellar quedan fuera._

---

## 1. Dónde estamos (diagnóstico corto)

| Área | Estado | Lo importante |
|---|---|---|
| **Contratos V5** | Bien escritos, ~220 tests | Dueño = 1 sola wallet (EOA) con poder de upgrade → puede vaciar vaults. Setters sin límites (`setDayDuration(0)` bloquea divorcios). Nullifiers de World ID no se guardan (1 persona = N wallets). Sin auditoría. |
| **Direcciones** | ⚠️ Confusas | El código usa el deploy **TEST** (`0x7A9c…`, `app_925d…`, `humandbond.eth`). CLAUDE.md dice `0x7822…` (prod). Hay ≥6 sets de direcciones en docs viejos. |
| **Vault (baúl)** | ✅ Real y funcionando | Safe 2-de-2 + módulo: ≤10 USDC instantáneo, 25/día, arriba firman los dos, 50/50 al disolver. |
| **Agentes IA** | 🎭 Mayormente actuado | Lo único real: chat → tarjeta → `proposeSpend`. La negociación entre agentes, el "10/90", "Alice firmó", "pagado" son **timers falsos que corren en producción**. El protocolo real (doble firma + trustee) solo corre en `npm run agents:demo` con pagos falsos (`MockRail`) — y funciona. |
| **0G** | Testnet, no escala | LLM vía router 0G (IDs de modelo inconsistentes) + 0G KV en testnet para claves y memoria. Estado en memoria del proceso → no funciona multi-usuario en Vercel. |
| **Frontend** | tsc/lint ✅, UX ❌ | ~10 pantallas, 5 popups y ~8 botones hasta la billetera. Dos UIs de billetera. "Alice/Ben" hardcodeados. ~55 textos de demo en paths vivos. ~30 console.log. |
| **Seguridad API** | ❌ | `/api/agent/*`, `/api/notify`, `/api/test/identity_check/signature` sin autenticación. `walletAuth` no se verifica en servidor. Prompt injection puede meter una dirección en la tarjeta de pago. |
| **World App** | ❌ No se puede enviar hoy | MiniKit 1.x (hay que pasar a 2.x), `verify` debe ir por IDKit 4 con firma RP en servidor, contenido demo/test (se rechaza), contratos custodiales upgradeables. |
| **Secretos** | ⚠️ | La misma clave de deploy en 3 `.env` en texto plano (gitignored). `signing-key-0x5a0f0b.json` en la carpeta "Jurisdiction mock" **no** está en `.gitignore`. → rotar claves. |

---

## 2. El producto v1 (propuesta)

**Frase:** _Dos humanos. Una billetera. Los agentes hacen las cuentas._

### Modelo de plata (decisión clave)
- **Todos los gastos compartidos se pagan desde el baúl** (Safe). Un solo camino de dinero, el que ya existe on-chain.
- **La división (quién pone cuánto) es contabilidad**, no transferencias. Los agentes negocian el split; el ledger lleva la cuenta; ayuda a decidir cuánto aporta cada uno al baúl.
- Pago (on-chain, firman humanos) y división (off-chain) van separados: una discusión por el 40/60 nunca traba la plata.

### Los 3 roles
| Rol | Qué es en v1 |
|---|---|
| **Agente personal** (uno por persona) | LLM con memoria privada. Arma **borradores** de gasto, explica, sugiere split. Nunca mueve plata ni escribe direcciones. |
| **Agente de la pareja / trustee** | Código determinístico en servidor: aplica las reglas de la pareja (split por defecto, auto-acordar < X), publica tarjetas en ambos chats, notifica. El LLM solo redacta. |
| **Humanos** | Únicos firmantes reales, vía World App → Safe/módulo. |

### Flujo de un gasto
1. Ben: _"Entradas Kalorama 120, yo pongo 40%"_ → su agente crea borrador (monto, destinatario de la agenda, split).
2. Ben toca **Proponer**. ≤10 y dentro del presupuesto → se paga al instante. Si no → `proposeSpend` on-chain, queda pendiente.
3. Notificación de World App a Alice → abre el chat con la propuesta.
4. El agente de Alice le resume usando _su_ memoria ("conciertos suelen ser 50/50").
5. Alice: **Aprobar** · **Aprobar con otro split** · **Rechazar**.
6. Un job reconcilia el estado on-chain (ejecutado / cancelado / vencido).

### 4 pantallas
1. **Bienvenida** — "Verificar con World ID" (+ walletAuth automático).
2. **Armar el bond** — una pantalla que cambia de estado: invitar → aceptar → crear billetera con nombre ENS.
3. **Chat** (home) — tu agente + tarjetas de propuesta.
4. **Billetera** — saldo, "esperando tu aprobación", actividad, agenda de destinatarios, disolver.

**Se corta de v1:** testamento/herederos, inversiones/swaps (Uniswap), órdenes permanentes, "tarjeta en archivo", múltiples bonds, TIME/milestones en UI, claves de agente en servidor, rutas `/test`, `/vault` vieja.

**Vuelve (es identidad del producto, ver §2b):** prueba de vida con Face Check y agente respaldado por un humano (AgentKit), esta vez bien hechos: on-chain y sin claves en servidor.

### Guardrails
- El modelo solo referencia **destinatarios de la agenda** (los agrega un humano; la pareja ve "nuevo destinatario").
- Saldo, límites y umbral se leen **en el servidor** con viem, nunca del cliente.
- Tope por gasto (ej. 100 USDC) y rate limit. Sin "estimá un monto": el agente pregunta.
- El texto de la pareja cruza solo como datos estructurados, nunca al system prompt del otro.

### Stack
- **DB:** Postgres (Supabase o Neon) + Drizzle. Tablas: users, bonds (caché de cadena), agent_memory (privada), couple_rules, threads/messages, address_book, proposals + events, ledger.
- **Auth:** nonce en servidor → `walletAuth` → verificar SIWE → cookie de sesión. Todo `/api/*` exige sesión y membresía del bond.
- **LLM:** interfaz `lib/llm/provider.ts` (mainstream con tool-calling confiable por defecto; 0G opcional; mock).
- **0G:** fuera del camino crítico. Opcional: hash de auditoría de cada acuerdo en 0G Storage.

## 2b. Identidad: prueba de vida y agente respaldado por humano

Esto ganó la hackathon y es parte de la identidad de HumanBond. En la fase 0 se sacó **porque la
implementación no hacía lo que prometía**, no porque sobrara:
- La prueba de vida era un contador en `localStorage` (`HEARTBEAT_CYCLE_DAYS = 90`) y un `verify` de
  MiniKit; **ningún contrato desplegado tiene lógica de prueba de vida ni de fallecimiento** (revisado
  en los ABIs y en los `.sol` locales). La UI prometía una regla que la cadena no cumplía.
- La activación de AgentKit firmaba con claves privadas de agentes de demo guardadas en el servidor.

### Prueba de vida (Face Check) — on-chain, fase 5
- Cada partner hace **Face Check** cada 90 días; el contrato guarda `lastAlive[humano]` (prueba
  verificada on-chain, nullifier por período para que no se reutilice).
- **Divorcio normal**: sin cambios — cualquiera lo pide, 3 días de espera, split 50/50 automático.
- **Fallecimiento**: el sobreviviente llama `reportDeceased(partner)`. Solo procede si el último
  Face Check del partner venció (> 90 días). Se abre una ventana de gracia (p. ej. 30 días, con
  notificaciones); si el partner hace Face Check, se cancela. Vencida la gracia, `claimEstate()`
  pasa el 100 % del vault al sobreviviente y cierra el bond.
- Recordatorios por notificación de World App a los 75, 85 y 90 días.
- Va en el **redeploy de la fase 5** junto con World ID 4 y el esquema multisig/TFH (TD-001/TD-002):
  un solo redeploy, una sola auditoría. Antes de diseñar el `verify`, confirmar en la doc oficial de
  World cómo se pide y verifica on-chain la credencial de Face Check en World ID 4.

### Agente respaldado por humano (AgentKit) — fase 3
- Cada agente personal tiene su propia clave, **nunca** en el servidor en claro (KMS o derivada por
  usuario), y se registra en AgentKit con la prueba de humanidad de su dueño.
- El servidor solo acepta acciones de un agente cuyo registro AgentKit apunte al humano de la sesión.
- El agente sigue sin mover plata: redacta; el humano firma.

---

## 3. Requisitos para publicar en World App (gap list)

1. **MiniKit 1.x → 2.x** (`commandsAsync` desaparece; `sendTransaction` con calldata y `userOpHash`).
2. **Verify → IDKit 4** con firma RP en servidor y almacenamiento de nullifiers; plan de transición World ID 3→4 en contratos.
3. **No demos/beta**: borrar test/demo, `USE_MOCKS` y `BYPASS_AGENTBOOK` apagados en prod; cuentas de prueba para los revisores (flujo de 2 personas).
4. **Contratos custodiales**: inmutables, o upgradeable con multisig 2-de-2 donde **TFH tiene una llave** + aviso 48–72 h. Ninguna función del owner que mueva fondos. Tests ≥90% cobertura, NatSpec, auditoría recomendada.
5. **Privacidad**: consentimiento explícito + política (datos al LLM).
6. **UX**: safe areas (`env(safe-area-inset-*)`), tabs (sin hamburguesa), usernames en vez de direcciones, carga 2–3 s, sin `alert()`/`window.open`.
7. **Traducciones** (es, en, pt, th, ja, ko) — muy recomendado.
8. **Developer Portal**: whitelist de proxy, módulo, registrar, SafeProxyFactory + USDC (Permit2) en la app de **producción**; elegir países (feature financiera → revisión legal).
9. **Notificaciones** solo desde el servidor ante eventos reales; app ID desde env.
10. Assets: ícono, tarjeta 345×240 @3x, descripción < 25 palabras, email de soporte.

---

## 4. Roadmap

| Fase | Qué | Tiempo aprox. |
|---|---|---|
| **0. Limpieza y seguridad urgente** | Rotar claves; `.gitignore` del signing-key; cerrar `/api/notify` y `/api/test/*`; sacar narración falsa y textos demo de paths vivos; decidir direcciones TEST vs PROD y alinear CLAUDE.md/env | 2–3 días |
| **1. Demo clickeable del modelo nuevo** | 4 pantallas en modo mock reusando el simulador de vault; `MockLlm` que pasa por el mismo pipeline herramienta → validación → propuesta; toggle "actuar como" para los dos | 4–5 días |
| **2. Fundaciones** | MiniKit 2 + IDKit 4; SIWE + sesión; Postgres + Drizzle; estructura por features; mocks como adapter (sin `if USE_MOCKS` en páginas) | 5–6 días |
| **3. Agentes reales** | Agente personal respaldado por humano (AgentKit, §2b) + agente de pareja en servidor, máquina de estados de propuestas, agenda, guardrails, proveedor LLM | 5–7 días |
| **4. Cadena + notificaciones** | Reconciliación on-chain (cron + logs), notificaciones del servidor, deep links, refresco de saldo/pendientes | 3–4 días |
| **5. Contratos de producción** | Prueba de vida Face Check + fallecimiento (§2b); ownership a multisig/timelock (o esquema TFH), límites en setters, guardar nullifiers, tests de upgrade/fuzz, auditoría, redeploy, whitelist | 1–3 semanas (depende de auditoría) |
| **6. Calidad y envío** | Tests E2E de los dos lados + suite de prompt injection, safe areas, i18n, privacidad, assets, envío a revisión | 3–5 días |

**Total:** ~5–6 semanas de desarrollo + lo que tarde la auditoría/revisión de contratos.

---

## 5. Decisiones abiertas
1. ¿Modelo "todo se paga desde el baúl, la división es contabilidad"? _(recomendado)_
2. ¿Cortamos testamento/herederos/inversiones de v1?
3. Contratos: ¿redeploy no-upgradeable o multisig con TFH?
4. ¿Arrancamos por la demo (fase 1) antes de tocar backend? _(recomendado, después de la fase 0)_
5. Países de lanzamiento y revisión legal.
