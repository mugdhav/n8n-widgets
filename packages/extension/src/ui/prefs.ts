// Author: Mugdha Vairagade
// Per-host UI preferences in chrome.storage.local (this browser only).
import { normalizeHost, type KVArea } from "../storage";

export const badgesKey = (host: string) => `ui:${normalizeHost(host)}:badges`;

/** "Show node badges"; on by default. */
export async function loadBadges(local: KVArea, host: string): Promise<boolean> {
  const key = badgesKey(host);
  const got = await local.get([key]);
  return typeof got[key] === "boolean" ? got[key] : true;
}

export function saveBadges(local: KVArea, host: string, on: boolean): Promise<void> {
  return local.set({ [badgesKey(host)]: on });
}
