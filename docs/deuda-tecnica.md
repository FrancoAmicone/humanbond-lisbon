# Deuda técnica — HumanBond

Registro vivo de lo que **decidimos conscientemente no hacer todavía**. La meta es tenerlo en cero:
lo que se podía arreglar barato en la fase 0 se arregló en vez de anotarse (ver «Saldado antes de
registrar» al final). Cada fila tiene costo y disparador: una deuda sin disparador nunca se paga.

**Cómo usarlo**
- ID correlativo `TD-NNN`; nunca se reutiliza.
- **Severidad** = daño si se materializa (crítica / alta / media / baja).
- **Prioridad** = cuándo atacarla (inmediata / alta / media / baja).
- Al saldarla: `Estado: Saldada`, con el PR que la cierra. No se borra.
- Un PR que agrega deuda a propósito la registra acá en el mismo PR.

Última revisión: 2026-12-09 (rama `prod/phase-0`, PR #1).

## Resumen

| ID | Título | Severidad | Prioridad | Área | Disparador | Estado |
|---|---|---|---|---|---|---|
| TD-001 | Contratos UUPS actualizables custodian dinero | Crítica | Inmediata | Contratos | Antes de enviar a revisión de la store | Abierta |
| TD-002 | World ID 3 legacy + MiniKit 1.x | Alta | Alta | Identidad | Antes de enviar a revisión / fase 5 | Abierta |
| TD-003 | Sin tests automatizados | Alta | Alta | Calidad | Antes del primer cambio en lógica de dinero post-merge | Abierta |
| TD-004 | Consentimiento de privacidad para el LLM | Alta | Alta | Producto / legal | Antes de enviar a revisión de la store | Abierta |
| TD-005 | Estado del agente solo en localStorage | Media | Media | Datos | Fase 2 o primer pedido multi-dispositivo | Abierta |
| TD-006 | LLM atado al router de 0G | Media | Media | IA | Fase 3 o caída/costo del router | Abierta |
| TD-007 | Rate limit en memoria por instancia | Media | Media | Seguridad | Lanzamiento público / primer abuso | Abierta |
| TD-008 | App solo en inglés | Media | Media | Producto | Antes de enviar a revisión de la store | Abierta |
| TD-009 | El chat solo paga a direcciones 0x | Baja | Baja | UX | Feedback de usuarios | Abierta |
| TD-010 | Código de modo mock dentro del bundle de producción | Baja | Baja | Build | Si el bundle de cliente pasa de presupuesto | Abierta |

---

## TD-001 — Contratos UUPS actualizables custodian dinero
- **Estado:** Abierta
- **Severidad / Prioridad:** Crítica / Inmediata
- **Área:** Contratos (`HumanBond` proxy UUPS, `BondVaultModule`)
- **Contexto:** Las reglas de World App exigen que un contrato que custodia fondos sea inmutable, o
  que sus upgrades pasen por un multisig 2-de-2 con una llave de TFH y 48–72 h de aviso. Hoy el proxy
  es actualizable por su owner.
- **Decisión tomada y por qué:** No tocar contratos en la fase 0. La fase 0 era el frontend, la
  seguridad del backend y los bugs de dinero. Un redeploy cambia direcciones, la whitelist del portal
  y el app_id, y conviene hacerlo una sola vez junto con World ID 4 (TD-002).
- **Alternativa ideal:** Redeploy en la fase 5 con un upgrade gobernado por el multisig exigido, o
  módulo inmutable más proxy con timelock.
- **Costo de saldarla:** Alto, unos 3–5 días: contratos, auditoría liviana, deploy, whitelist y
  migración de la configuración.
- **Disparador:** Antes de enviar la app a revisión de la store. Es bloqueante.

## TD-002 — World ID 3 legacy + MiniKit 1.x
- **Estado:** Abierta
- **Severidad / Prioridad:** Alta / Alta
- **Área:** Identidad (`MiniKit.commandsAsync.verify`, `propose` / `accept` en el contrato)
- **Contexto:** El contrato verifica pruebas de World ID 3. Un usuario que solo tenga credenciales v4
  podría no poder generarlas. Además, MiniKit 1.x devuelve un `transaction_id` del relayer en vez de un
  hash.
- **Decisión tomada y por qué:** Seguir en v3 + MiniKit 1.x. El contrato actual no acepta pruebas v4,
  así que migrar solo el cliente no sirve. El plan está en `docs/MIGRACION-WORLD-ID-4.md`. Para que la
  migración no toque a los llamadores, la confirmación quedó aislada en `lib/tx/waitForTx.ts`.
- **Alternativa ideal:** IDKit 4 + MiniKit 2 + `WorldIDVerifier` (`0x00000000009E00F9FE82CfeeBB4556686da094d7`)
  en el contrato nuevo.
- **Costo de saldarla:** Medio, unos 2–3 días, sumado al redeploy de TD-001.
- **Disparador:** Fase 5, o el primer usuario que no pueda verificar.

## TD-003 — Sin tests automatizados
- **Estado:** Abierta
- **Severidad / Prioridad:** Alta / Alta
- **Área:** Calidad
- **Contexto:** No hay test runner. La verificación de la fase 0 fue tsc + lint + build + smoke en
  modo mock + prueba manual en World App.
- **Decisión tomada y por qué:** Priorizar cerrar los bugs de dinero y borrar código muerto. Poner
  tests sobre código que iba a desaparecer era trabajo tirado.
- **Alternativa ideal:** Vitest para `lib/tx`, `lib/vault`, `lib/server/session` y las rutas `/api/*`,
  más un E2E mínimo en modo mock (proponer → aceptar → crear vault → pagar).
- **Costo de saldarla:** Medio, unos 2 días para la base y los flujos de dinero.
- **Disparador:** Antes del primer cambio en lógica de dinero después del merge.

## TD-004 — Consentimiento de privacidad para el LLM
- **Estado:** Abierta
- **Severidad / Prioridad:** Alta / Alta
- **Área:** Producto / legal
- **Contexto:** El chat manda a un proveedor de modelos externo las respuestas de la entrevista
  (ingresos, miedos) y los hechos que el usuario agrega. No hay una pantalla de consentimiento ni una
  política de privacidad enlazada.
- **Decisión tomada y por qué:** Fuera del alcance de la fase 0, que era código. El texto legal es una
  decisión de producto.
- **Alternativa ideal:** Un paso de consentimiento al crear el agente, con una política enlazada y un
  proveedor con retención cero.
- **Costo de saldarla:** Bajo en código (unas horas). El texto legal es aparte.
- **Disparador:** Antes de enviar a revisión de la store.

## TD-005 — Estado del agente solo en localStorage
- **Estado:** Abierta
- **Severidad / Prioridad:** Media / Media
- **Área:** Datos (`lib/agent/agentStore.ts`, Zustand persist)
- **Contexto:** La entrevista, los hechos y el chat viven en el dispositivo. Si se cambia de teléfono o
  se borran los datos, el agente "olvida" todo. El dinero no se ve afectado, porque vive on-chain.
- **Decisión tomada y por qué:** Para el v1 alcanza, y evita montar una base de datos antes de validar
  el uso.
- **Alternativa ideal:** Postgres (Neon por Marketplace) + Drizzle, con la clave de usuario en la
  sesión SIWE.
- **Costo de saldarla:** Medio, unos 2 días.
- **Disparador:** Fase 2, o el primer pedido de usar la app en más de un dispositivo.

## TD-006 — LLM atado al router de 0G
- **Estado:** Abierta
- **Severidad / Prioridad:** Media / Media
- **Área:** IA (`app/api/agent/chat`, `app/api/agent/onboard`, variables `ZG_ROUTER_*`)
- **Contexto:** Las dos rutas llaman por `fetch` a un endpoint compatible con OpenAI en el router de
  0G. No hay fallback ni observabilidad.
- **Decisión tomada y por qué:** Ya funciona y la fase 0 no cambiaba proveedores. 0G salió del camino
  crítico del dinero.
- **Alternativa ideal:** AI SDK + Vercel AI Gateway (`"provider/model"`), con fallbacks y retención cero
  (esto también ayuda con TD-004).
- **Costo de saldarla:** Bajo-medio, alrededor de 1 día.
- **Disparador:** Fase 3, o una caída o suba de costo del router.

## TD-007 — Rate limit en memoria por instancia
- **Estado:** Abierta
- **Severidad / Prioridad:** Media / Media
- **Área:** Seguridad (`lib/server/rateLimit.ts`)
- **Contexto:** El límite de `/api/notify` y `/api/tx` vive en la memoria de cada instancia. Con varias
  instancias, el límite efectivo se multiplica.
- **Decisión tomada y por qué:** Ya frena el abuso trivial y evita una dependencia nueva. Además
  `/api/notify` valida on-chain que el destinatario sea tu partner, así que el spam está acotado.
- **Alternativa ideal:** Reglas de rate limit del Vercel Firewall, o Upstash Redis.
- **Costo de saldarla:** Bajo, unas horas.
- **Disparador:** Lanzamiento público o el primer abuso detectado.

## TD-008 — App solo en inglés
- **Estado:** Abierta
- **Severidad / Prioridad:** Media / Media
- **Área:** Producto
- **Contexto:** Todo el copy está hardcodeado en inglés. World App recomienda localizar según el idioma
  del usuario.
- **Decisión tomada y por qué:** El copy todavía está cambiando. Extraer strings ahora significaba
  traducir dos veces.
- **Alternativa ideal:** `next-intl` con en/es, más el idioma que pasa World App.
- **Costo de saldarla:** Medio, 1–2 días con las 4 pantallas principales.
- **Disparador:** Copy congelado, y antes de enviar a revisión.

## TD-009 — El chat solo paga a direcciones 0x
- **Estado:** Abierta
- **Severidad / Prioridad:** Baja / Baja
- **Área:** UX (`app/agent/page.tsx`)
- **Contexto:** El formulario Enviar resuelve nombres `*.humanbond.eth`. El chat, en cambio, solo
  acepta direcciones 0x. El prompt ya pide la dirección en vez de inventarla.
- **Decisión tomada y por qué:** Una sola regla simple y segura. Que un LLM resuelva nombres agrega
  superficie de error justo en el pago.
- **Alternativa ideal:** Pasar el destinatario de la tarjeta por `useResolveRecipient`, igual que
  Enviar.
- **Costo de saldarla:** Bajo, unas horas.
- **Disparador:** Feedback de usuarios.

## TD-010 — Código de modo mock dentro del bundle de producción
- **Estado:** Abierta
- **Severidad / Prioridad:** Baja / Baja
- **Área:** Build (`lib/mocks/*`, ramas `USE_MOCKS`)
- **Contexto:** `USE_MOCKS` es una constante de build, así que la mayoría de las ramas se eliminan.
  Igual, algunos stores mock se importan en hooks compartidos.
- **Decisión tomada y por qué:** El modo mock es la herramienta de prueba principal (dos firmas con
  una sola persona). Aislarlo del todo hoy no paga su costo.
- **Alternativa ideal:** Inyectar los providers mock con `next/dynamic` solo cuando `USE_MOCKS`.
- **Costo de saldarla:** Bajo-medio.
- **Disparador:** Si el bundle de cliente pasa del presupuesto que se defina.

---

## Saldado antes de registrar (fase 0)

Candidatos que aparecieron durante el refactor y que se arreglaron directamente:

- **Confirmación de transacciones dependía del CORS del portal de World.** Ahora pasa por el proxy
  propio `app/api/tx/[id]`.
- **"Pagado" antes de minar.** Toda escritura pasa por `sendAndConfirm`, sin timers ni flags
  optimistas.
- **APIs abiertas.** Sesión SIWE, validación on-chain, rate limit y validación de bodies (400 en vez
  de 500).
- **Prompt del chat que describía agentes de pareja y un trustee inexistentes.** Ahora describe las
  reglas reales del vault.
- **Persona inventada ("Ben, Lisbon, €4k") en el onboarding.** Eliminada.
- **CLAUDE.md con direcciones y app_id viejos.** Corregido a la configuración whitelisteada real.
- **Dependencias sin uso:** agentkit, idkit-core v2, idkit 4 (se reinstala con TD-002), SDK de 0G,
  ethers, tsx, react-slot y cva.
- **Tokens no-USDC del vault que se leían pero no se mostraban.** Ahora la pantalla del wallet los
  muestra como fuera del split.
- **Clases de Tailwind rotas, `console.*` de debug y link a `/test` en home.** Eliminados.

Fuentes de formato: [SEI CMU](https://sei.cmu.edu/blog/experiences-documenting-and-remediating-enterprise-technical-debt/),
[ebpearls — disparadores y dueño](https://ebpearls.com.au/blog/technical-debt-register),
[TechTarget — severidad vs prioridad](https://www.techtarget.com/it-infrastructure/tip/How-to-track-and-measure-technical-debt).
