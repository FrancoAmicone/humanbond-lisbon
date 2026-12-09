/**
 * Purpose: World App wallet authentication (SIWE), verified server-side.
 *
 * Flow:
 *   1. GET  /api/auth/nonce  → server-issued nonce (also pinned in an httpOnly cookie)
 *   2. MiniKit walletAuth    → user signs the SIWE message in World App
 *   3. POST /api/auth/siwe   → server verifies signature + nonce, sets the session cookie
 *
 * The wallet only counts as connected once the server has verified it. Every
 * authenticated API route (/api/notify, /api/agent/*) relies on that session
 * cookie, never on an address sent by the client.
 *
 * In mock mode (NEXT_PUBLIC_USE_MOCKS=1) the server round-trips are skipped and
 * the hook behaves as before.
 */

'use client'

import { useState, useCallback, useEffect } from 'react'
import { create } from 'zustand'
import { MiniKit, type MiniAppWalletAuthSuccessPayload } from '@worldcoin/minikit-js'
import { isInWorldApp } from './initMiniKit'
import { useAuthStore } from '@/state/authStore'
import { USE_MOCKS } from '@/lib/config'

/** Must match SIWE_STATEMENT in lib/server/siwe.ts. */
const SIWE_STATEMENT = 'Connect to HumanBond'

type SessionStatus = 'unknown' | 'checking' | 'valid' | 'none'

/**
 * Shared (non-persisted) view of the server session, so every mounted
 * useWalletAuth agrees and the session is checked once per page load.
 */
const useServerSession = create<{ status: SessionStatus; address: string | null }>(() => ({
  status: 'unknown',
  address: null,
}))

let sessionCheck: Promise<void> | null = null
let autoConnectAttempted = false

const sameAddress = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && a.toLowerCase() === b.toLowerCase()

function checkServerSession(): Promise<void> {
  if (sessionCheck) return sessionCheck
  useServerSession.setState({ status: 'checking' })
  sessionCheck = fetch('/api/auth/session', { credentials: 'same-origin', cache: 'no-store' })
    .then(async (res) => {
      const data = (await res.json().catch(() => ({}))) as { address?: string | null }
      const address = res.ok && data.address ? data.address : null
      useServerSession.setState({ status: address ? 'valid' : 'none', address })

      // A persisted wallet the server does not vouch for is not connected.
      // Cleared directly (not via clearWallet) so this is not mistaken for a
      // manual disconnect and the user can be auto-reconnected.
      const stored = useAuthStore.getState().walletAddress
      if (stored && !sameAddress(stored, address)) {
        useAuthStore.setState({ walletAddress: null })
      }
    })
    .catch(() => {
      useServerSession.setState({ status: 'none', address: null })
    })
  return sessionCheck
}

/**
 * Custom hook for wallet authentication
 *
 * Usage:
 * ```tsx
 * const { address, isConnected, connect, disconnect } = useWalletAuth()
 * ```
 */
export const useWalletAuth = () => {
  const { walletAddress, setWalletAddress, clearWallet, manuallyDisconnected } = useAuthStore()
  const sessionStatus = useServerSession((s) => s.status)
  const sessionAddress = useServerSession((s) => s.address)

  const [isConnecting, setIsConnecting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const connect = useCallback(async () => {
    setIsConnecting(true)
    setError(null)

    const fail = (errorMsg: string) => {
      setIsConnecting(false)
      setError(errorMsg)
      return { success: false as const, error: errorMsg }
    }

    try {
      if (!isInWorldApp()) {
        return fail('This app must be opened in World App')
      }

      // Mock mode: no backend session, trust MiniKit as before.
      if (USE_MOCKS && MiniKit.user?.walletAddress) {
        setWalletAddress(MiniKit.user.walletAddress)
        setIsConnecting(false)
        return { success: true as const, address: MiniKit.user.walletAddress }
      }

      // 1. Server-issued nonce (alphanumeric, no hyphens — MiniKit 2 compatible).
      let nonce: string
      if (USE_MOCKS) {
        nonce = crypto.randomUUID().replace(/-/g, '')
      } else {
        const nonceRes = await fetch('/api/auth/nonce', { credentials: 'same-origin', cache: 'no-store' })
        const nonceData = (await nonceRes.json().catch(() => ({}))) as { nonce?: string }
        if (!nonceRes.ok || !nonceData.nonce) return fail('Could not start wallet sign-in')
        nonce = nonceData.nonce
      }

      // 2. User signs in World App.
      const { finalPayload } = await MiniKit.commandsAsync.walletAuth({
        nonce,
        requestId: '0',
        expirationTime: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), // 7 days
        notBefore: new Date(Date.now() - 60 * 1000), // 1 minute ago
        statement: SIWE_STATEMENT,
      })

      if (finalPayload.status === 'error') {
        return fail('Wallet connection cancelled or failed')
      }
      if (!finalPayload.address) {
        return fail('No wallet address received')
      }

      // 3. Server verifies the SIWE signature and issues the session cookie.
      let address = finalPayload.address
      if (!USE_MOCKS) {
        const verifyRes = await fetch('/api/auth/siwe', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ payload: finalPayload as MiniAppWalletAuthSuccessPayload }),
        })
        const verifyData = (await verifyRes.json().catch(() => ({}))) as { ok?: boolean; address?: string }
        if (!verifyRes.ok || !verifyData.ok || !verifyData.address) {
          useServerSession.setState({ status: 'none', address: null })
          return fail('Wallet signature could not be verified')
        }
        address = verifyData.address
        useServerSession.setState({ status: 'valid', address })
      }

      setWalletAddress(address)
      setIsConnecting(false)
      setError(null)
      return { success: true as const, address }
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'Wallet connection failed')
    }
  }, [setWalletAddress])

  // On mount: learn whether the server already holds a session for this browser.
  useEffect(() => {
    if (typeof window === 'undefined' || USE_MOCKS) return
    void checkServerSession()
  }, [])

  // Session verified on the server but not (yet) in the persisted store — e.g.
  // the store was cleared on another tab. The server is the source of truth.
  useEffect(() => {
    if (USE_MOCKS || manuallyDisconnected) return
    if (sessionStatus === 'valid' && sessionAddress && !sameAddress(walletAddress, sessionAddress)) {
      setWalletAddress(sessionAddress)
    }
  }, [sessionStatus, sessionAddress, walletAddress, manuallyDisconnected, setWalletAddress])

  // No valid session: replaces the old silent MiniKit.user auto-detect with a
  // real (verified) sign-in, once per page load, unless the user disconnected.
  useEffect(() => {
    if (typeof window === 'undefined' || manuallyDisconnected) return

    if (USE_MOCKS) {
      const timer = setTimeout(() => {
        if (isInWorldApp() && MiniKit.user?.walletAddress && !walletAddress) {
          setWalletAddress(MiniKit.user.walletAddress)
        }
      }, 500)
      return () => clearTimeout(timer)
    }

    if (sessionStatus !== 'none' || autoConnectAttempted) return
    const timer = setTimeout(() => {
      if (autoConnectAttempted || !isInWorldApp()) return
      // Only users who had connected before (MiniKit knows their wallet) get
      // the automatic prompt; first-timers use the Connect button.
      if (!MiniKit.user?.walletAddress) return
      autoConnectAttempted = true
      void connect()
    }, 500)
    return () => clearTimeout(timer)
  }, [sessionStatus, walletAddress, manuallyDisconnected, setWalletAddress, connect])

  const disconnect = useCallback(() => {
    clearWallet()
    setError(null)
    if (!USE_MOCKS) {
      useServerSession.setState({ status: 'none', address: null })
      void fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {})
    }
  }, [clearWallet])

  const isConnected = USE_MOCKS
    ? !!walletAddress
    : !!walletAddress && sessionStatus === 'valid' && sameAddress(walletAddress, sessionAddress)

  return {
    address: isConnected ? walletAddress : null,
    isConnected,
    isConnecting,
    error,
    connect,
    disconnect,
  }
}
