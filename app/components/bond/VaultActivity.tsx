'use client';

import { useState } from 'react';
import { META } from '@/lib/design';
import { USE_MOCKS } from '@/lib/config';
import { formatUsdc, shortAddress } from '@/lib/vault/usdc';
import { useVaultTransfers } from '@/lib/hooks/useVaultTransfers';
import { useMockVaultStore } from '@/lib/mocks/vaultStore';

const PAGE_SIZE = 5;

/** "25 Jul, 23:05" — the explorer's ISO timestamp, human-sized. */
const formatTime = (date: Date) =>
  date.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

type Row = { id: string; incoming: boolean; counterparty: string; amount: string; time: string; href: string | null };

function ActivityRow({ row }: { row: Row }) {
  const body = (
    <>
      <div className="min-w-0 flex-1">
        <p className="font-anton text-[11px] text-gray-700 uppercase tracking-wide truncate">
          {row.incoming ? `Received from ${shortAddress(row.counterparty)}` : `Sent to ${shortAddress(row.counterparty)}`}
        </p>
        <p className={`${META} mt-0.5`}>{row.time}</p>
      </div>
      <span
        className={`font-anton text-[11px] uppercase tracking-wide shrink-0 ${row.incoming ? 'text-emerald-600' : 'text-gray-700'}`}
      >
        {row.incoming ? '+' : '−'}
        {row.amount}
      </span>
    </>
  );
  const className = 'px-5 py-3.5 flex items-center justify-between gap-3';
  return row.href ? (
    <a href={row.href} target="_blank" rel="noreferrer" className={`${className} hover:bg-gray-50 transition-colors`}>
      {body}
    </a>
  ) : (
    <div className={className}>{body}</div>
  );
}

function RowList({ rows }: { rows: Row[] }) {
  const [shown, setShown] = useState(PAGE_SIZE);
  if (rows.length === 0) {
    return <p className={`px-5 py-3.5 ${META}`}>No transfers yet — send USDC to your shared wallet and it shows up here</p>;
  }
  return (
    <>
      {rows.slice(0, shown).map((row) => (
        <ActivityRow key={row.id} row={row} />
      ))}
      {rows.length > shown ? (
        <button
          onClick={() => setShown((n) => n + PAGE_SIZE)}
          className={`w-full px-5 py-3 ${META} hover:text-gray-700 transition-colors`}
        >
          Show more
        </button>
      ) : null}
    </>
  );
}

/** Live: the Safe's real USDC transfers from the explorer. */
function LiveActivity({ address }: { address: `0x${string}` | null }) {
  const { transfers, isLoading, error, refetch } = useVaultTransfers(address);
  // Loading, failed and empty are distinct: an explorer outage must never
  // render as "no transfers yet".
  if (isLoading) {
    return (
      <>
        {[0, 1, 2].map((i) => (
          <div key={i} className="px-5 py-3.5 space-y-1.5">
            <div className="h-2.5 w-40 rounded bg-gray-100 animate-pulse" />
            <div className="h-2 w-20 rounded bg-gray-100 animate-pulse" />
          </div>
        ))}
      </>
    );
  }
  if (error) {
    return (
      <div className="px-5 py-3.5 flex items-center justify-between gap-3">
        <p className={`${META} text-red-500`}>Could not load activity</p>
        <button onClick={() => void refetch()} className={`${META} hover:text-gray-700 transition-colors shrink-0`}>
          Retry
        </button>
      </div>
    );
  }
  const rows: Row[] = (transfers ?? []).map((t, i) => ({
    id: `${t.hash}-${i}`,
    incoming: t.incoming,
    counterparty: t.incoming ? t.from : t.to,
    amount: t.amountUsdc.toFixed(2),
    time: formatTime(new Date(t.timestamp)),
    href: `https://worldscan.org/tx/${t.hash}`,
  }));
  return <RowList rows={rows} />;
}

/** Mock: the executed spends of the simulated vault. */
function MockActivity() {
  const spends = useMockVaultStore((s) => s.spends);
  const rows: Row[] = spends.flatMap((s) =>
    s.executed
      ? [
          {
            id: s.spendId,
            incoming: false,
            counterparty: s.to,
            amount: formatUsdc(s.amount),
            time: formatTime(new Date(Number(s.createdAt) * 1000)),
            href: null,
          },
        ]
      : [],
  );
  return <RowList rows={rows} />;
}

export function VaultActivity({ address }: { address: `0x${string}` | null }) {
  return (
    <section className="space-y-3">
      <h2 className="text-2xl font-anton text-black tracking-wide">ACTIVITY</h2>
      <div className="bg-white rounded-2xl divide-y divide-gray-100">
        {USE_MOCKS ? <MockActivity /> : <LiveActivity address={address} />}
      </div>
    </section>
  );
}
