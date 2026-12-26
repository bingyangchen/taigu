// Installed PWAs update only from a worker at this URL.
const WORKER_URL = "/service-worker.js";

const LOCAL_SITE_HOSTNAME = "local.taigu.tw";

let registering: Promise<void> | null = null;

/**
 * Installs the service worker if this browser does not have it, and reloads the page
 * whenever a new version of it takes over. Installing downloads the whole frontend, so
 * call it only for a visitor who is logged in (architecture.md「Service Worker 的更新」).
 */
export function registerServiceWorker(): void {
  if (!canRegister()) return;
  registering ??= register().catch(reportFailure);
}

/** Reloads into new versions in a browser that has the worker, logged in or not. */
export async function followServiceWorkerUpdates(): Promise<void> {
  if (!canRegister()) return;
  try {
    if (await navigator.serviceWorker.getRegistration()) registerServiceWorker();
  } catch (error) {
    // A browser may refuse, such as when its settings block the site's storage.
    reportFailure(error);
  }
}

function canRegister(): boolean {
  return import.meta.env.PROD && "serviceWorker" in navigator;
}

function reportFailure(error: unknown): void {
  console.error("Could not register the service worker:", error);
}

async function register(): Promise<void> {
  // Installing downloads files too, which would slow down the page's own.
  if (document.readyState !== "complete") {
    await new Promise((resolve) => {
      window.addEventListener("load", resolve, { once: true });
    });
  }
  if (window.location.hostname === LOCAL_SITE_HOSTNAME && !(await isWorkerServed())) {
    await removeOldLocalBuild();
    return;
  }
  const { serviceWorker } = navigator;
  const registration = await serviceWorker.register(WORKER_URL);
  registration.addEventListener("updatefound", () => {
    const worker = registration.installing;

    // Without a controller, this is the browser's first worker, which replaces nothing.
    if (worker === null || serviceWorker.controller === null) return;
    worker.addEventListener("statechange", () => {
      if (worker.state !== "activated") return;

      // Assigning `window.location.pathname` instead would push a history entry.
      window.history.replaceState({}, "", "/");
      window.location.reload();
    });
  });
}

// The dev server answers an unknown path with index.html.
async function isWorkerServed(): Promise<boolean> {
  const response = await fetch(WORKER_URL, { headers: { "Service-Worker": "script" } });
  return response.headers.get("content-type")?.includes("javascript") ?? false;
}

/**
 * The worker of a production build that ran on the local site keeps answering with that
 * build after the dev server is back, so the build removes the worker and leaves.
 */
async function removeOldLocalBuild(): Promise<void> {
  const oldRegistration = await navigator.serviceWorker.getRegistration();
  if (!oldRegistration) return;
  await oldRegistration.unregister();
  window.location.reload();
}
