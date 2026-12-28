export const SERVICE_WORKER_URL = "/service-worker.js";

export function registerServiceWorker(): void {
  if (!import.meta.env.PROD) return;
  navigator.serviceWorker?.register(SERVICE_WORKER_URL).catch((error) => {
    console.error("Could not register the service worker:", error);
  });
}
