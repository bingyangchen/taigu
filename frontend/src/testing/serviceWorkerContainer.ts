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

  public finishDownload(): void {
    this.controller = makeWorker();
    act(() => {
      this.dispatchEvent(new Event("controllerchange"));
    });
  }
}

/** Call it before the page renders. */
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
