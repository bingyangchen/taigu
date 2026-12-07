import { act, cleanup, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, expect, test } from "vitest";

import { useIsWidthAtLeast } from "./useIsWidthAtLeast";

// jsdom has no layout, so the test sets the sizes the hook reads and calls the
// ResizeObserver's callback itself.
let reportResize: (contentWidth: number) => void;

beforeEach(() => {
  Object.assign(window, {
    ResizeObserver: class {
      public constructor(callback: ConstructorParameters<typeof ResizeObserver>[0]) {
        reportResize = (contentWidth) =>
          callback(
            [{ contentRect: { width: contentWidth } } as ResizeObserverEntry],
            this as unknown as ResizeObserver,
          );
      }
      public observe(): void {}
      public disconnect(): void {}
    },
  });
  document.documentElement.style.fontSize = "20px";
});

afterEach(() => {
  document.documentElement.style.fontSize = "";
});

function Probe({ clientWidth }: { clientWidth: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const isWide = useIsWidthAtLeast(ref, 43);
  return (
    <div
      ref={(element) => {
        if (element)
          Object.defineProperty(element, "clientWidth", { value: clientWidth });
        ref.current = element;
      }}
      style={{ paddingLeft: "16px", paddingRight: "16px" }}
    >
      {isWide ? "wide" : "narrow"}
    </div>
  );
}

test("measures the content box against the width in rem before the first paint", () => {
  // 43rem at a 20px root font is 860px; the padding leaves 892 - 32 = 860px.
  render(<Probe clientWidth={892} />);
  expect(screen.getByText("wide")).toBeInTheDocument();
  cleanup();
  render(<Probe clientWidth={891} />);
  expect(screen.getByText("narrow")).toBeInTheDocument();
});

test("follows the element's content width as it resizes", () => {
  render(<Probe clientWidth={892} />);
  act(() => reportResize(859));
  expect(screen.getByText("narrow")).toBeInTheDocument();
  act(() => reportResize(860));
  expect(screen.getByText("wide")).toBeInTheDocument();
});
