import { useSyncExternalStore } from "react";
import { registerSW } from "virtual:pwa-register";

// The service worker that keeps a copy of the app's built files in the browser, so the app opens
// with no connection (docs/designs/accounts-and-offline.md, Technical Plan, section 9). The
// plugin's register module installs it and reports a new release, which the app never loads by
// itself.

/** The emergency release (server/README.md): its worker removes itself, and its app registers none. */
const removing = import.meta.env.MODE === "remove-worker";

let update: (() => Promise<void>) | undefined;
let registered: Promise<ServiceWorkerRegistration | undefined> | undefined;
let ready = false;
// This tab asked for the new version, so it reloads once that version takes control.
let asked = false;
// The new version took control at another tab's word; this tab runs the old one until it reloads.
let inControl = false;
const listeners = new Set<() => void>();

/** Registers the worker, once; a browser without service workers, and `pnpm dev`, register none. */
export function registerWorker(): void {
  if (registered !== undefined || removing || !("serviceWorker" in navigator)) return;
  // The plugin reloads every tab a new version takes control of, a tab with a project open too, and
  // none that had no worker when it registered, as the tab that installed the first one. So it is
  // told to do nothing, and a change of the worker in control is followed here.
  let controller = navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    const before = controller;
    controller = navigator.serviceWorker.controller;
    if (asked) location.reload();
    // A worker taking control of a tab that had none is the one this page installed, unless a new version was waiting.
    else if (before !== null || ready) inControl = true;
  });
  registered = new Promise((settled) => {
    update = registerSW({
      onNeedRefresh() {
        ready = true;
        for (const listener of listeners) listener();
      },
      onNeedReload: () => undefined,
      onRegisteredSW: (_url, registration) => settled(registration),
      onRegisterError: () => settled(undefined),
    });
  });
}

/** Whether this tab is running from a saved copy, so a new release comes through the worker. */
export const fromSavedCopy = (): boolean => !removing && "serviceWorker" in navigator && navigator.serviceWorker.controller !== null;

/**
 * Asks the server for a new release now. The browser looks for one itself when the app is loaded,
 * but not while it runs.
 */
export async function lookForNewVersion(): Promise<void> {
  registerWorker();
  await (await registered)?.update().catch(() => undefined);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Whether a new release is fetched and waits to be loaded. */
export const useNewVersionReady = (): boolean => useSyncExternalStore(subscribe, () => ready);

/** Loads the new release: the page reloads once it is in control. */
export async function loadNewVersion(): Promise<void> {
  if (inControl) return location.reload();
  asked = true;
  await update?.();
}
