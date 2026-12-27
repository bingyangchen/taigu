const SERVICE_WORKER_REPLY_TIMEOUT_MS = 2000;
const UPDATE_REQUIRED_MESSAGE = "無法完成操作，請重新整理後再試一次。";

// A string, not the class's own name, which the production build minifies.
export const SERVICE_WORKER_REPLY_ERROR_NAME = "ServiceWorkerReplyError";

/** The service worker did not confirm, within the time it has, what the page asked. */
export class ServiceWorkerReplyError extends Error {
  public constructor() {
    super(UPDATE_REQUIRED_MESSAGE);
    this.name = SERVICE_WORKER_REPLY_ERROR_NAME;
  }
}

/**
 * Has the service worker that controls this page, if any, send the other tabs to the
 * login page and delete the API responses that older workers cached
 * (architecture/login.md「Service Worker 與帳號資料」).
 */
export async function clearServiceWorkerAccountData(): Promise<void> {
  const worker = navigator.serviceWorker?.controller;
  if (!worker) return;
  await new Promise<void>((resolve, reject) => {
    const channel = new MessageChannel();
    const finish = (isCleared: boolean) => {
      window.clearTimeout(timer);
      channel.port1.close();
      channel.port2.close();
      if (isCleared) resolve();
      else reject(new ServiceWorkerReplyError());
    };
    const timer = window.setTimeout(
      () => finish(false),
      SERVICE_WORKER_REPLY_TIMEOUT_MS,
    );
    channel.port1.onmessage = (event) => finish(event.data === "cleared");
    channel.port1.onmessageerror = () => finish(false);
    try {
      worker.postMessage({ type: "CLEAR_ACCOUNT_DATA" }, [channel.port2]);
    } catch {
      finish(false);
    }
  });
}
