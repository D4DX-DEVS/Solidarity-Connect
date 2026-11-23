import { useSyncExternalStore } from "react";

/**
 * Murabi area switcher. A Murabi Admin holds several areas; the one picked here is
 * sent on every API call as `X-Area-Scope` and the server narrows that request to
 * it (it only ever narrows — an area outside their list is ignored). null = all
 * their areas. Stored per account, so another login on the device starts fresh.
 */
const HEADER = "X-Area-Scope";
const listeners = new Set<() => void>();

const accountId = (): string | null => {
  try {
    const raw = localStorage.getItem("userData");
    return raw ? (JSON.parse(raw) as { id?: string }).id ?? null : null;
  } catch {
    return null;
  }
};

const storageKey = (): string | null => {
  const id = accountId();
  return id ? `areaScope:${id}` : null;
};

export function getAreaScope(): string | null {
  const key = storageKey();
  if (!key) return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function setAreaScope(areaId: string | null): void {
  const key = storageKey();
  if (!key) return;
  try {
    if (areaId) localStorage.setItem(key, areaId);
    else localStorage.removeItem(key);
  } catch {
    // Private mode / blocked storage: the switcher just resets on reload.
  }
  listeners.forEach((notify) => notify());
}

/** Header to merge into an API request; empty when no area is picked. */
export function areaScopeHeaders(): Record<string, string> {
  const area = getAreaScope();
  return area ? { [HEADER]: area } : {};
}

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => listeners.delete(notify);
};

/** The picked area id (or null), re-rendering when the switcher changes it. */
export function useAreaScope(): string | null {
  return useSyncExternalStore(subscribe, getAreaScope, () => null);
}
