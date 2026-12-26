export function registerServiceWorker(): void {
  if (!import.meta.env.PROD) return;
  navigator.serviceWorker?.register("/service-worker.js").catch((error) => {
    console.error("Could not register the service worker:", error);
  });
}

export function reloadOnServiceWorkerUpdate(): void {
  const { serviceWorker } = navigator;
  let previousWorker = serviceWorker?.controller;
  serviceWorker?.addEventListener("controllerchange", () => {
    // The first worker of a browser takes over this page too, but updates nothing.
    if (previousWorker) window.location.replace("/");
    previousWorker = serviceWorker.controller;
  });
}
