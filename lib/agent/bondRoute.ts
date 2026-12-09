/**
 * The id of the couple's one bond in the app's routes and stores: `/bond/main`.
 *
 * Deliberately in its own dependency-free module: the notification route (a
 * server route) needs it for deep links, and importing it from `useBondSync`
 * would drag that `'use client'` module — wagmi, zustand and all — into the
 * server bundle.
 */
export const BOND_ID = 'main';
export const BOND_PATH = `/bond/${BOND_ID}`;
