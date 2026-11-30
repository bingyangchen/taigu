import { act, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { updateScrollTop } from "../../redux/slices/MainPageSlice";
import { store } from "../../redux/store";
import { mockViewport, PHONE_PORTRAIT } from "../../testing/viewport";
import ScrollAwareFloatingControls from "./ScrollAwareFloatingControls";

const CONTROLS_MARGIN_TOP = 12;
const CONTROLS_HEIGHT = 48;

// jsdom has no layout, so the test sets where the page flow puts the controls.
let flowTop = 100;

beforeEach(() => {
  flowTop = 100;
  act(() => {
    store.dispatch(updateScrollTop({ scrollTop: 0, isScrollTopRestored: true }));
  });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const bottom =
      this.dataset.testid === "controls" ? 0 : flowTop - CONTROLS_MARGIN_TOP;
    return { bottom } as DOMRect;
  });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(
    CONTROLS_HEIGHT,
  );
  const getComputedStyle = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((element) => {
    const style = getComputedStyle(element);
    return { ...style, marginTop: `${CONTROLS_MARGIN_TOP}px` } as CSSStyleDeclaration;
  });
});

afterEach(() => vi.restoreAllMocks());

function renderControls() {
  mockViewport(PHONE_PORTRAIT);
  render(
    <Provider store={store}>
      <ScrollAwareFloatingControls>
        <input aria-label="搜尋" />
      </ScrollAwareFloatingControls>
    </Provider>,
  );
  const controls = screen.getByRole("textbox").parentElement as HTMLElement;
  controls.dataset.testid = "controls";
  return controls;
}

/** Moves the page to `scrollTop`, by scrolling or by a restored jump. */
function moveTo(scrollTop: number, isScrollTopRestored: boolean): void {
  const previous = store.getState().mainPage.scrollTop;
  flowTop -= scrollTop - previous;
  act(() => {
    store.dispatch(updateScrollTop({ scrollTop, isScrollTopRestored }));
  });
}

test("hides the controls at a restored position, whichever way the jump went", () => {
  // Back restores the position with one jump from wherever the previous page was, so
  // reading it as a scroll direction would show or hide the controls depending on how
  // far down that page was.
  const controls = renderControls();
  moveTo(1000, false);
  moveTo(980, false);
  expect(controls).not.toHaveClass(/hidden/);
  expect(controls).toHaveClass(/detached/);

  moveTo(600, true);

  expect(controls).toHaveClass(/hidden/);
});

test("hides the controls at a restored position where their flow position is partly in view", () => {
  const controls = renderControls();
  moveTo(1000, false);
  moveTo(980, false);

  moveTo(110, true);

  expect(flowTop).toBeLessThan(18);
  expect(flowTop).toBeGreaterThan(-CONTROLS_HEIGHT);
  expect(controls).toHaveClass(/hidden/);
});

test("puts the controls in the flow at a restored position near the top", () => {
  const controls = renderControls();
  moveTo(1000, false);

  moveTo(0, true);

  expect(controls).not.toHaveClass(/detached/);
  expect(controls).not.toHaveClass(/hidden/);
});
