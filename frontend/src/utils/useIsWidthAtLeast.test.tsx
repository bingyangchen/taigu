import { act, cleanup, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, expect, test } from "vitest";

import { useIsWidthAtLeast } from "./useIsWidthAtLeast";

// jsdom has no layout, so the test sets the sizes the hook reads and calls the
// ResizeObserver's callback itself. The hook observes the measured element first.
let reportResize: (contentWidth: number) => void;
let reportRootFontSize: (fontSize: string) => void;

beforeEach(() => {
  Object.assign(window, {
    ResizeObserver: class {
      private readonly targets: Element[] = [];

      public constructor(callback: ConstructorParameters<typeof ResizeObserver>[0]) {
        const report = (target: Element, width: number): void =>
          callback(
            [{ target, contentRect: { width } } as unknown as ResizeObserverEntry],
            this as unknown as ResizeObserver,
          );
        reportResize = (contentWidth) => report(this.targets[0], contentWidth);
        reportRootFontSize = (fontSize) => {
          document.documentElement.style.fontSize = fontSize;
          for (const target of this.targets.slice(1))
            report(target, Number.parseFloat(fontSize));
        };
      }
      public observe(target: Element): void {
        this.targets.push(target);
      }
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

test("follows the root font size while the element keeps its width", () => {
  render(<Probe clientWidth={892} />);
  // 43rem at a 24px root font is 1032px, more than the 860px content box.
  act(() => reportRootFontSize("24px"));
  expect(screen.getByText("narrow")).toBeInTheDocument();
  act(() => reportRootFontSize("20px"));
  expect(screen.getByText("wide")).toBeInTheDocument();
});

test("removes its root font size probe when it unmounts", () => {
  const { container, unmount } = render(<Probe clientWidth={892} />);
  expect(document.body.children).toHaveLength(2);
  unmount();
  expect(Array.from(document.body.children)).toEqual([container]);
});
