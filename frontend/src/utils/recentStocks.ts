import { assertCurrentSession, getDocumentSessionVersion } from "./session";

const RECENT_SIDS_KEY = "stock_search_lru_cache";
const MAX_RECENT_SIDS = 10;

/** The stocks picked from a stock search on this device, the latest first (MKT-R18). */
export function getRecentSids(): string[] {
  try {
    const saved = localStorage.getItem(RECENT_SIDS_KEY);
    return saved ? JSON.parse(saved) : [];
  } catch {
    return [];
  }
}

/**
 * Throws when another tab has changed the login since this page loaded, so that one
 * account's stocks never enter the next account's list.
 */
export function addRecentSid(sid: string): void {
  assertCurrentSession(getDocumentSessionVersion());
  const sids = [sid, ...getRecentSids().filter((recentSid) => recentSid !== sid)];
  try {
    localStorage.setItem(
      RECENT_SIDS_KEY,
      JSON.stringify(sids.slice(0, MAX_RECENT_SIDS)),
    );
  } catch (error) {
    console.error("Failed to save to localStorage:", error);
  }
}

export function clearRecentSids(): void {
  localStorage.removeItem(RECENT_SIDS_KEY);
}
