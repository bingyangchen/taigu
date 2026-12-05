import { renderHook } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { useClampScrollTop } from "./useClampScrollTop";

afterEach(() => {
  vi.unstubAllGlobals();
});

function makeScroller(): {
  scroller: HTMLDivElement;
  setSize: (sizes: { clientHeight: number; scrollHeight: number }) => void;
} {
  const scroller = document.createElement("div");
  const content = document.createElement("div");
  scroller.append(content);
  let sizes = { clientHeight: 0, scrollHeight: 0 };
  Object.defineProperty(scroller, "clientHeight", { get: () => sizes.clientHeight });
  Object.defineProperty(scroller, "scrollHeight", { get: () => sizes.scrollHeight });
  return { scroller, setSize: (next) => (sizes = next) };
}

function mockResizeObserver(): { observed: Element[]; notify: () => void } {
  const observed: Element[] = [];
  let callback: () => void = () => {};
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(onResize: () => void) {
        callback = onResize;
      }
      observe(element: Element): void {
        observed.push(element);
      }
      disconnect(): void {}
    },
  );
  return { observed, notify: () => callback() };
}

test("pulls scrollTop back as the content shrinks under a finger", () => {
  // Measured in the home screen web app on the iOS 26.2 simulator: dragging the
  // edit page closed the keyboard, then the stock list. The scroll range went from
  // 359 to 133 and then to 0 while scrollTop stayed at 359, and the page stayed
  // shifted with nothing left to drag.
  const resizeObserver = mockResizeObserver();
  const { scroller, setSize } = makeScroller();
  setSize({ clientHeight: 349, scrollHeight: 708 });
  scroller.scrollTop = 359;
  renderHook(() => useClampScrollTop({ current: scroller }));
  expect(resizeObserver.observed).toEqual([scroller, scroller.firstElementChild]);

  setSize({ clientHeight: 752, scrollHeight: 885 });
  resizeObserver.notify();
  expect(scroller.scrollTop).toBe(133);

  setSize({ clientHeight: 752, scrollHeight: 752 });
  resizeObserver.notify();
  expect(scroller.scrollTop).toBe(0);
});

test("leaves scrollTop alone while it is within the range", () => {
  const resizeObserver = mockResizeObserver();
  const { scroller, setSize } = makeScroller();
  setSize({ clientHeight: 349, scrollHeight: 708 });
  scroller.scrollTop = 100;
  renderHook(() => useClampScrollTop({ current: scroller }));

  setSize({ clientHeight: 752, scrollHeight: 885 });
  resizeObserver.notify();

  expect(scroller.scrollTop).toBe(100);
});
