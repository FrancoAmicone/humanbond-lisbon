"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { MiniKit, VerificationLevel } from "@worldcoin/minikit-js";
import { WORLD_APP_CONFIG } from "@/lib/contracts";
import { humanBondCall, useBondTx } from "@/lib/marriage/useBondTx";
import { sendAndConfirm } from "@/lib/tx/sendAndConfirm";
import { txBusyLabel } from "@/lib/tx/useTxRunner";
import { useMarriage } from "@/lib/marriage/context";
import { USE_MOCKS } from "@/lib/config";
import { simulateTx } from "@/lib/mocks/mockTx";
import { useWorldProfile, displayName, triggerDirectChat, triggerProfileCard } from "@/lib/worldcoin/useWorldProfile";
import { isInWorldApp } from "@/lib/worldcoin/initMiniKit";
import { decodeProof } from "@/lib/utils/decodeProof";
import dynamic from "next/dynamic";
import {
    ChevronLeft,
    UserPlus,
    Clock,
    Copy,
    Check,
    MessageCircle,
    Users,
    XCircle,
} from "lucide-react";
import type { ProposalInfo } from "@/lib/hooks/useProposals";
import { sendNotification } from "@/lib/hooks/useNotify";
import { BondCelebrationOverlay } from "@/app/components/marriage/BondCelebrationOverlay";

const PrenupModal = dynamic(() => import("@/app/components/marriage/PrenupModal").then(m => m.PrenupModal), { ssr: false });

/** World App presence never changes during a session. */
const subscribeNever = () => () => {};

function ProposalDetailCard({
    proposal,
}: {
    proposal: ProposalInfo;
}) {
    const router = useRouter();
    const { address: walletAddress } = useMarriage();
    const { profile, isLoading: isProfileLoading } = useWorldProfile(proposal.proposer);
    const name = displayName(proposal.proposer, profile.username);

    const [confirmReject, setConfirmReject] = useState(false);
    const [showPrenup, setShowPrenup] = useState(false);
    const [copied, setCopied] = useState(false);
    const isWorldApp = useSyncExternalStore(subscribeNever, isInWorldApp, () => false);
    const { run, statusOf, latest } = useBondTx<"accept" | "reject">();
    const accept = statusOf("accept");
    const reject = statusOf("reject");
    const isLoading = latest.state === "sending";
    const error = latest.state === "error" ? latest.error : null;
    // The overlay opens as soon as the prenup is confirmed and celebrates only
    // once the accept is MINED; a failure closes it and shows the error.
    const celebrating = accept.state === "sending" || accept.state === "success";

    const handleCopyAddress = async () => {
        try {
            await navigator.clipboard.writeText(proposal.proposer);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch {}
    };

    const handlePrenupConfirm = () => {
        setShowPrenup(false);
        void run("accept", "accept", async ({ confirming }) => {
            if (USE_MOCKS) {
                await simulateTx("married", "Accept bond");
                return;
            }
            const userWallet = MiniKit.user?.walletAddress || walletAddress;
            if (!userWallet) throw new Error("Wallet not available");
            const { finalPayload } = await MiniKit.commandsAsync.verify({
                action: WORLD_APP_CONFIG.ACTIONS.ACCEPT_BOND,
                signal: userWallet,
                verification_level: VerificationLevel.Orb,
            });
            if (finalPayload.status === "error") throw new Error(`Verification error: ${finalPayload.error_code}`);
            await sendAndConfirm(
                humanBondCall("accept", [
                    proposal.proposer,
                    finalPayload.merkle_root,
                    finalPayload.nullifier_hash,
                    decodeProof(finalPayload.proof),
                ]),
                confirming,
            );
            void sendNotification(proposal.proposer, "proposal_accepted");
        });
    };

    const handleRejectConfirm = () =>
        void run("reject", "reject", async ({ confirming }) => {
            if (USE_MOCKS) {
                await simulateTx("single");
                return;
            }
            await sendAndConfirm(humanBondCall("rejectProposal", [proposal.proposer]), confirming);
            void sendNotification(proposal.proposer, "proposal_rejected");
        });

    if (reject.state === "success") {
        return (
            <div className="bg-gray-100 border border-gray-200 rounded-[2rem] p-6 text-center space-y-2 animate-in fade-in duration-500">
                <XCircle size={28} className="text-gray-400 mx-auto" />
                <p className="text-sm font-black text-gray-600">Proposal Rejected</p>
            </div>
        );
    }

    return (
        <>
            <div className="bg-white rounded-[2rem] p-6 shadow-[0_8px_30px_rgb(0,0,0,0.04)] border border-gray-100 space-y-5 animate-in fade-in duration-300">
                {/* Proposer info */}
                <div className="flex items-center gap-4">
                    <button
                        onClick={() => triggerProfileCard(proposal.proposer)}
                        className="w-12 h-12 bg-gray-100 rounded-2xl flex items-center justify-center shrink-0 hover:bg-gray-200 transition-colors"
                    >
                        <UserPlus size={22} className="text-gray-500" />
                    </button>

                    <div className="flex-1 min-w-0">
                        <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest mb-0.5">From</p>
                        {isProfileLoading ? (
                            <span className="block h-3.5 w-32 bg-gray-100 rounded animate-pulse" />
                        ) : (
                            <p className="text-sm font-mono font-bold text-gray-900 truncate" title={proposal.proposer}>
                                {name}
                            </p>
                        )}
                        <div className="flex items-center gap-1 mt-0.5 text-[9px] font-medium text-gray-400">
                            <Clock size={9} />
                            {new Date(Number(proposal.timestamp) * 1000).toLocaleDateString("en-US", {
                                month: "short", day: "numeric", year: "numeric"
                            })}
                        </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        <button
                            onClick={handleCopyAddress}
                            className="w-9 h-9 flex items-center justify-center rounded-xl bg-gray-50 hover:bg-gray-100 text-gray-400 hover:text-gray-700 transition-all active:scale-90"
                        >
                            {copied ? <Check size={15} /> : <Copy size={15} />}
                        </button>
                        {isWorldApp && (
                            <button
                                onClick={() => triggerDirectChat(profile.username ?? proposal.proposer)}
                                className="w-9 h-9 flex items-center justify-center rounded-xl bg-gray-50 hover:bg-gray-100 text-gray-400 hover:text-gray-700 transition-all active:scale-90"
                            >
                                <MessageCircle size={15} />
                            </button>
                        )}
                    </div>
                </div>

                {/* Error */}
                {error && (
                    <div className="px-4 py-2.5 bg-red-50 border border-red-100 rounded-xl">
                        <p className="text-[10px] font-bold text-red-500 uppercase tracking-wider">{error}</p>
                    </div>
                )}

                {/* Actions */}
                {confirmReject ? (
                    <div className="space-y-2 animate-in fade-in duration-200">
                        <p className="text-xs text-gray-500 font-medium text-center">Reject this proposal? This cannot be undone.</p>
                        <div className="flex gap-2">
                            <button
                                onClick={() => setConfirmReject(false)}
                                className="flex-1 py-3 rounded-2xl text-xs font-bold text-gray-500 bg-gray-50 hover:bg-gray-100 transition-all"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={handleRejectConfirm}
                                disabled={isLoading}
                                className="flex-1 py-3 rounded-2xl text-xs font-black text-white bg-red-500 hover:bg-red-600 transition-all active:scale-[0.98] disabled:opacity-50"
                            >
                                {txBusyLabel(reject.phase) ?? "Confirm Reject"}
                            </button>
                        </div>
                    </div>
                ) : (
                    <div className="flex gap-3">
                        <button
                            onClick={() => setConfirmReject(true)}
                            disabled={isLoading}
                            className="flex-1 py-3.5 rounded-2xl text-xs font-black text-red-400 border border-red-100 hover:bg-red-50 hover:text-red-500 transition-all active:scale-[0.98] disabled:opacity-40"
                        >
                            Reject
                        </button>
                        <button
                            onClick={() => setShowPrenup(true)}
                            disabled={isLoading}
                            className="flex-[2] py-3.5 rounded-2xl text-xs font-black text-white bg-gray-900 hover:bg-black transition-all active:scale-[0.98] disabled:opacity-50 flex items-center justify-center gap-2 shadow-lg shadow-gray-200"
                        >
                            {accept.state === "sending" ? (
                                <>
                                    <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                    <span>{txBusyLabel(accept.phase)}</span>
                                </>
                            ) : (
                                <>
                                    <Users size={14} />
                                    <span>Accept</span>
                                </>
                            )}
                        </button>
                    </div>
                )}
            </div>

            <PrenupModal
                isOpen={showPrenup}
                onClose={() => setShowPrenup(false)}
                onConfirm={handlePrenupConfirm}
                title="Binding Agreement"
            />

            {celebrating && (
                <BondCelebrationOverlay
                    isReady={accept.state === "success"}
                    partnerName={name}
                    onComplete={() => router.replace("/home")}
                />
            )}
        </>
    );
}

export default function ProposalsPage() {
    const router = useRouter();
    const {
        incomingProposals,
        isProposalsLoading: isLoading,
    } = useMarriage();
    return (
        <main className="min-h-screen bg-[#E8E8E8] pb-24">
            {/* Slim back row */}
            <div className="px-5 pt-3 pb-1 flex items-center gap-3">
                <button
                    onClick={() => router.push("/home")}
                    className="w-9 h-9 flex items-center justify-center rounded-full bg-white shadow-sm border border-gray-100 text-gray-600 hover:text-black active:scale-95 transition-all"
                >
                    <ChevronLeft size={18} />
                </button>
                <span className="font-black text-base text-gray-900 tracking-tight">Proposals</span>
                {incomingProposals.length > 0 && (
                    <span className="text-[10px] font-bold text-rose-500 uppercase tracking-widest">
                        · {incomingProposals.length} pending
                    </span>
                )}
            </div>

            <div className="max-w-2xl mx-auto px-6 pt-3 pb-5 space-y-4">
                {isLoading ? (
                    <div className="flex flex-col items-center justify-center py-16 space-y-4">
                        <div className="animate-spin rounded-full h-12 w-12 border-4 border-gray-200 border-t-black" />
                        <p className="text-sm text-gray-500 font-medium">Loading proposals...</p>
                    </div>
                ) : incomingProposals.length === 0 ? (
                    <div className="p-12 bg-white rounded-[2rem] border border-gray-100 shadow-sm text-center space-y-4 animate-in fade-in duration-500">
                        <div className="w-16 h-16 bg-gray-50 rounded-full flex items-center justify-center mx-auto">
                            <Users size={32} className="text-gray-200" />
                        </div>
                        <div className="space-y-1">
                            <p className="font-black text-gray-900">No Pending Proposals</p>
                            <p className="text-xs text-gray-400 font-medium">
                                When someone sends you a bond proposal, it will appear here.
                            </p>
                        </div>
                    </div>
                ) : (
                    incomingProposals.map((proposal, index) => (
                        <ProposalDetailCard
                            key={`${proposal.proposer}-${index}`}
                            proposal={proposal}
                        />
                    ))
                )}
            </div>
        </main>
    );
}
