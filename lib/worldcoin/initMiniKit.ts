/**
 * Purpose: Initialize and configure MiniKit for World App integration
 * This file provides the configuration and types needed for World ID verification
 * and Mini App functionality within World App
 */

import { MiniKit } from '@worldcoin/minikit-js'

/**
 * Check if running inside World App
 * Returns true only if app is opened inside World App
 * IMPORTANT: Only call this function after component mount (in useEffect)
 * to avoid SSR/hydration issues
 */
export const isInWorldApp = (): boolean => {
  // Only run on client side
  if (typeof window === 'undefined') {
    return false
  }

  try {
    // Check multiple indicators that we're in World App

    // 1. Check user agent for World App
    const userAgent = navigator.userAgent || ''
    if (userAgent.includes('MiniKit') || userAgent.includes('WorldApp')) {
      return true
    }

    // 2. Check if MiniKit is injected into window
    const windowWithMiniKit = window as unknown as { MiniKit?: unknown }
    if (windowWithMiniKit.MiniKit) {
      return true
    }

    // 3. Check if MiniKit exists and is properly initialized
    if (!MiniKit || typeof MiniKit.isInstalled !== 'function') {
      return false
    }

    return MiniKit.isInstalled()
  } catch {
    // MiniKit throws when not running in World App — expected, not an error.
    return false
  }
}

/**
 * World ID Verification Levels
 * - Orb: Verified with World ID orb (highest verification)
 * - Device: Verified with device (lower verification, more accessible)
 */
export enum WorldVerificationLevel {
  Orb = 'orb',
  Device = 'device',
}

/**
 * Action IDs for World ID verification
 * These must be created in the Developer Portal as Incognito Actions
 * Format: action-name-in-kebab-case
 * 
 * Actions created:
 * - propose-bond: For creating marriage proposals (on-chain verification)
 * - accept-bond: For accepting marriage proposals (on-chain verification)
 */
export const WORLD_ACTIONS = {
  APP_ACCESS: 'app-access',
  PROPOSE_BOND: 'propose-bond',
  ACCEPT_BOND: 'accept-bond',
} as const

export type WorldAction = typeof WORLD_ACTIONS[keyof typeof WORLD_ACTIONS]

