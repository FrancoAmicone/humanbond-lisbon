import type { NotificationParams, NotificationType } from '@/lib/notifications/types';

export type { NotificationType, NotificationParams };

/**
 * Fire-and-forget push to the partner (or proposal counterpart).
 *
 * The server authenticates the caller by the SIWE session cookie (sent
 * automatically on same-origin fetches) and checks on-chain that `walletAddress`
 * is the caller's partner / proposal counterpart. A notification is a courtesy,
 * never part of the flow: every failure — 401 (no session), 403, 429, network —
 * is swallowed so the action that triggered it still succeeds.
 */
export async function sendNotification(
    walletAddress: string,
    type: NotificationType,
    params?: NotificationParams,
): Promise<void> {
    await fetch('/api/notify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ walletAddress, type, params }),
    }).catch(() => undefined);
}
