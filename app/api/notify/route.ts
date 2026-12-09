import { after, NextResponse } from 'next/server';
import { getAddress, isAddress, isAddressEqual, parseAbiItem, zeroAddress, zeroHash } from 'viem';
import type { NotificationParams, NotificationType } from '@/lib/notifications/types';
import { LIVE_BOND_ID } from '@/lib/agent/liveBond';
import { CONTRACT_ADDRESSES, HUMAN_BOND_ABI, WORLD_APP_CONFIG } from '@/lib/contracts';
import { requireSession } from '@/lib/server/session';
import { rateLimit } from '@/lib/server/rateLimit';
import { getServerPublicClient } from '@/lib/server/chain';

export const runtime = 'nodejs';
// Notifications are sent right after MiniKit *submits* a tx, before it is mined,
// so the on-chain authorization check below may poll for a few seconds.
export const maxDuration = 30;

const APP_ID = WORLD_APP_CONFIG.APP_ID;
const WORLD_NOTIFY_URL = 'https://developer.world.org/api/v2/minikit/send-notification';

type NotificationContent = {
    title: string;
    /** A function so bodies can name the amount — "45.00 USDC" beats "an amount". */
    message: (params: NotificationParams) => string;
    path: (params: NotificationParams) => string;
};

const NOTIFICATIONS: Record<NotificationType, NotificationContent> = {
    // The first two land ON the bond: that is where the countdown, the "nothing
    // you can do to stop it" state and the cancel button live. Sending them to
    // /home cost a tap on the one notification that is time-boxed to 3 days.
    dissolution_requested: {
        title: '⚠️ Dissolution Requested',
        message: () => 'Your partner started dissolving the bond. You have 3 days before it settles.',
        path: () => `/bond/${LIVE_BOND_ID}`,
    },
    dissolution_cancelled: {
        title: '✋ Dissolution Cancelled',
        message: () => 'Your partner cancelled the dissolution request. The bond remains active.',
        path: () => `/bond/${LIVE_BOND_ID}`,
    },
    // Executed is different: the bond no longer exists, so /bond/* would only
    // bounce. /home is where an unbonded human belongs — and shows the cooldown.
    dissolution_executed: {
        title: '💔 Bond Dissolved',
        message: () => 'The bond has been dissolved. Your shared wallet was split 50/50.',
        path: () => '/home',
    },
    proposal_received: {
        title: '🤝 Bond Proposal',
        message: () => 'You received a bond proposal. Tap to review.',
        path: () => '/marriage/proposals',
    },
    proposal_accepted: {
        title: '✅ Bond Accepted',
        message: () => 'Your proposal was accepted. The bond is now active.',
        path: () => '/home',
    },
    proposal_rejected: {
        title: '❌ Proposal Rejected',
        message: () => 'Your bond proposal was declined.',
        path: () => '/home',
    },
    vault_created: {
        title: '🔐 Shared Wallet Created',
        message: () => 'Your bond now has a shared wallet. Tap to see it.',
        path: () => '/vault',
    },
    vault_spend_proposed: {
        title: '✍️ Your signature is needed',
        message: (p) =>
            p.amount
                ? `Your partner wants to send ${p.amount} ${p.token ?? 'USDC'} from your shared wallet. It needs your approval.`
                : 'Your partner proposed a payment from your shared wallet. It needs your approval.',
        path: (p) => (p.spendId ? `/vault/pending/${p.spendId}` : '/vault'),
    },
    vault_spend_approved: {
        title: '✅ Payment Approved',
        message: (p) =>
            p.amount ? `Your partner approved the ${p.amount} ${p.token ?? 'USDC'} payment. It has been sent.` : 'Your partner approved the payment. It has been sent.',
        path: () => '/vault',
    },
    vault_spend_cancelled: {
        title: '🚫 Payment Cancelled',
        message: () => 'A pending payment from your shared wallet was cancelled.',
        path: () => '/vault',
    },
    vault_spend_executed: {
        title: '💸 Payment Sent',
        message: (p) =>
            p.amount ? `${p.amount} ${p.token ?? 'USDC'} was sent from your shared wallet.` : 'A payment was sent from your shared wallet.',
        path: () => '/vault',
    },
};

// ---------------------------------------------------------------------------
// Authorization: who may notify whom, read from HumanBond on-chain state.
// ---------------------------------------------------------------------------

type Addr = `0x${string}`;

const POLL_DEADLINE_MS = 15_000;
const POLL_INTERVAL_MS = 2_500;
/** How far back "it just happened" event checks look (~1h of 2s blocks). */
const RECENT_BLOCKS = BigInt(1_800);
const RECENT_SECONDS = 60 * 60;

const PROPOSAL_REJECTED_EVENT = parseAbiItem(
    'event ProposalRejected(address indexed proposer, address indexed proposed, uint256 timestamp)',
);
const BOND_DISSOLVED_EVENT = parseAbiItem(
    'event BondDissolved(address indexed partnerA, address indexed partnerB, uint256 timestamp)',
);

const humanBond = { address: CONTRACT_ADDRESSES.HUMAN_BOND, abi: HUMAN_BOND_ABI } as const;

/** Caller and target are the two partners of caller's currently active bond. */
async function arePartners(caller: Addr, target: Addr): Promise<boolean> {
    const client = getServerPublicClient();
    const bondId = (await client.readContract({ ...humanBond, functionName: 'activeBondOf', args: [caller] })) as `0x${string}`;
    if (!bondId || bondId === zeroHash) return false;
    const bond = (await client.readContract({ ...humanBond, functionName: 'bonds', args: [bondId] })) as readonly [
        Addr, Addr, bigint, bigint, bigint, boolean,
    ];
    const [a, b, , , , active] = bond;
    if (!active) return false;
    return (isAddressEqual(a, caller) && isAddressEqual(b, target)) || (isAddressEqual(a, target) && isAddressEqual(b, caller));
}

/** `proposer` has a pending proposal addressed to `proposed`. */
async function hasPendingProposal(proposer: Addr, proposed: Addr): Promise<boolean> {
    const client = getServerPublicClient();
    const p = (await client.readContract({ ...humanBond, functionName: 'proposals', args: [proposer] })) as readonly [Addr, Addr, bigint];
    const [from, to] = p;
    return from !== zeroAddress && isAddressEqual(from, proposer) && isAddressEqual(to, proposed);
}

async function recentlyRejected(proposer: Addr, proposed: Addr): Promise<boolean> {
    const client = getServerPublicClient();
    const latest = await client.getBlockNumber();
    const logs = await client.getLogs({
        address: CONTRACT_ADDRESSES.HUMAN_BOND,
        event: PROPOSAL_REJECTED_EVENT,
        args: { proposer, proposed },
        fromBlock: latest > RECENT_BLOCKS ? latest - RECENT_BLOCKS : BigInt(0),
        toBlock: latest,
    });
    return logs.length > 0;
}

async function recentlyDissolved(caller: Addr, target: Addr): Promise<boolean> {
    const client = getServerPublicClient();
    // executeDissolution stamps both ex-partners with the same time.
    const [tCaller, tTarget, latest] = await Promise.all([
        client.readContract({ ...humanBond, functionName: 'lastDissolutionTimestamp', args: [caller] }) as Promise<bigint>,
        client.readContract({ ...humanBond, functionName: 'lastDissolutionTimestamp', args: [target] }) as Promise<bigint>,
        client.getBlockNumber(),
    ]);
    const now = BigInt(Math.floor(Date.now() / 1000));
    if (tCaller === BigInt(0) || tCaller !== tTarget || now - tCaller > BigInt(RECENT_SECONDS)) return false;
    // Same timestamp could be coincidence (two dissolutions in one block):
    // confirm this exact pair dissolved, in either partner order.
    const logs = await client.getLogs({
        address: CONTRACT_ADDRESSES.HUMAN_BOND,
        event: BOND_DISSOLVED_EVENT,
        args: { partnerA: [caller, target], partnerB: [caller, target] },
        fromBlock: latest > RECENT_BLOCKS ? latest - RECENT_BLOCKS : BigInt(0),
        toBlock: latest,
    });
    return logs.some(
        (l) =>
            !!l.args.partnerA &&
            !!l.args.partnerB &&
            !isAddressEqual(l.args.partnerA, l.args.partnerB) &&
            [caller, target].every((x) => isAddressEqual(x, l.args.partnerA!) || isAddressEqual(x, l.args.partnerB!)),
    );
}

/** True if either on-chain check passes; both run in parallel. */
async function either(a: Promise<boolean>, b: Promise<boolean>): Promise<boolean> {
    const [x, y] = await Promise.all([a, b]);
    return x || y;
}

/**
 * Each type is accepted if the chain shows EITHER the state before the caller's
 * tx or the state after it — the client fires the notification on submission,
 * so either may be what the RPC currently returns.
 */
const AUTHORIZE: Record<NotificationType, (caller: Addr, target: Addr) => Promise<boolean>> = {
    // Bonded before and after the tx.
    dissolution_requested: arePartners,
    dissolution_cancelled: arePartners,
    vault_created: arePartners,
    vault_spend_proposed: arePartners,
    vault_spend_approved: arePartners,
    vault_spend_cancelled: arePartners,
    vault_spend_executed: arePartners,
    // Bonded before; recently dissolved after.
    dissolution_executed: (c, t) => either(arePartners(c, t), recentlyDissolved(c, t)),
    // Proposer → proposee: only exists AFTER propose() is mined (poll covers it).
    proposal_received: hasPendingProposal,
    // Proposee → proposer: pending proposal before; bonded after.
    proposal_accepted: (c, t) => either(hasPendingProposal(t, c), arePartners(c, t)),
    // Proposee → proposer: pending proposal before; ProposalRejected log after.
    proposal_rejected: (c, t) => either(hasPendingProposal(t, c), recentlyRejected(t, c)),
};

async function authorizeWithPolling(type: NotificationType, caller: Addr, target: Addr): Promise<boolean> {
    const deadline = Date.now() + POLL_DEADLINE_MS;
    for (;;) {
        try {
            if (await AUTHORIZE[type](caller, target)) return true;
        } catch (err) {
            // Transient RPC failure: retry until the deadline, then deny.
            console.error('[notify] on-chain check failed:', err instanceof Error ? err.message.split('\n')[0] : 'unknown');
        }
        if (Date.now() + POLL_INTERVAL_MS > deadline) return false;
        await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    }
}

/** Params are interpolated into user-visible text and a deep link: whitelist them. */
function sanitizeParams(raw: unknown): NotificationParams | null {
    if (raw === undefined || raw === null) return {};
    if (typeof raw !== 'object') return null;
    const { amount, token, spendId } = raw as Record<string, unknown>;
    const out: NotificationParams = {};
    if (amount !== undefined) {
        if (typeof amount !== 'string' || !/^\d{1,12}(\.\d{1,6})?$/.test(amount)) return null;
        out.amount = amount;
    }
    if (token !== undefined) {
        if (token !== 'USDC') return null;
        out.token = token;
    }
    if (spendId !== undefined) {
        if (typeof spendId !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(spendId)) return null;
        out.spendId = spendId;
    }
    return out;
}

export async function POST(req: Request) {
    const auth = requireSession(req);
    if (auth instanceof Response) return auth;
    const caller = auth.address;

    const limit = rateLimit(`notify:${caller.toLowerCase()}`, 10, 60_000);
    if (!limit.ok) {
        return NextResponse.json(
            { error: 'Too many notifications' },
            { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } },
        );
    }

    const body = await req.json().catch(() => null);
    const { walletAddress, type, params } = (body ?? {}) as { walletAddress?: unknown; type?: unknown; params?: unknown };

    if (
        typeof walletAddress !== 'string' ||
        !isAddress(walletAddress) ||
        typeof type !== 'string' ||
        !Object.prototype.hasOwnProperty.call(NOTIFICATIONS, type)
    ) {
        return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
    }
    const target = getAddress(walletAddress);
    const notificationType = type as NotificationType;
    const safeParams = sanitizeParams(params);
    if (!safeParams) {
        return NextResponse.json({ error: 'Invalid params' }, { status: 400 });
    }
    if (isAddressEqual(target, caller)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const apiKey = process.env.WORLDCOIN_API_KEY;
    if (!apiKey) {
        return NextResponse.json({ error: 'Notification service not configured' }, { status: 503 });
    }

    if (!(await authorizeWithPolling(notificationType, caller, target))) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const content = NOTIFICATIONS[notificationType];
    // Authorized: answer now, deliver after the response (the client never waits on delivery).
    after(() =>
        deliver(target, content.title, content.message(safeParams), content.path(safeParams), apiKey),
    );
    return NextResponse.json({ ok: true }, { status: 202 });
}

async function deliver(target: Addr, title: string, message: string, path: string, apiKey: string): Promise<void> {
    const res = await fetch(WORLD_NOTIFY_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
            app_id: APP_ID,
            wallet_addresses: [target],
            localisations: [{ language: 'en', title, message }],
            mini_app_path: `worldapp://mini-app?app_id=${APP_ID}&path=${path}`,
        }),
    });
    if (!res.ok) console.error('[notify] World API rejected notification:', res.status);
}
