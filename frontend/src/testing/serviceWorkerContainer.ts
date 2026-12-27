import { act } from "@testing-library/react";
import { onTestFinished, vi } from "vitest";

const makeWorker = () => ({
  postMessage: ({ type }: { type: string }, [port]: MessagePort[]): void => {
    if (type === "CLEAR_ACCOUNT_DATA") port.postMessage("cleared");
  },
});

class FakeServiceWorkerContainer extends EventTarget {
  public controller: object | null;
  public readonly registration = {
    update: vi.fn(async () => {}),
    unregister: vi.fn(async () => true),
  };
  public readonly register = vi.fn(async () => this.registration);
  public readonly getRegistration = vi.fn(async () => this.registration);

  public constructor(isControlled: boolean) {
    super();
    this.controller = isControlled ? makeWorker() : null;
  }

  /** A downloaded worker activates and takes over the page (`clientsClaim`). */
  public finishDownload(): void {
    this.controller = makeWorker();
    act(() => {
      this.dispatchEvent(new Event("controllerchange"));
    });
  }
}

/**
 * Gives the browser service workers, which jsdom does not have, until the current test
 * ends. The page is controlled by one, as on any visit after the login that installed
 * it, unless `isControlled` is false. Call it before the page renders.
 */
export function stubServiceWorker({
  isControlled = true,
}: { isControlled?: boolean } = {}): FakeServiceWorkerContainer {
  const container = new FakeServiceWorkerContainer(isControlled);
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: container,
  });
  onTestFinished(() => {
    delete (navigator as { serviceWorker?: unknown }).serviceWorker;
  });
  return container;
}
