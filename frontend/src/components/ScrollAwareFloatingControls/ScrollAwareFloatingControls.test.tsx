import { act, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { updateScrollTop } from "../../redux/slices/MainPageSlice";
import { store } from "../../redux/store";
import { mockViewport, PHONE_PORTRAIT } from "../../testing/viewport";
import ScrollAwareFloatingControls from "./ScrollAwareFloatingControls";

const CONTROLS_MARGIN_TOP = 12;
const CONTROLS_HEIGHT = 48;

// jsdom has no layout, so the test sets where the page flow puts the controls. The
// component measures that position from the element right before the controls.
let flowTop = 100;

beforeEach(() => {
  flowTop = 100;
  act(() => {
    store.dispatch(updateScrollTop({ scrollTop: 0, isScrollTopRestored: true }));
  });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    () => ({ bottom: flowTop - CONTROLS_MARGIN_TOP }) as DOMRect,
  );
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
  return screen.getByRole("textbox").parentElement as HTMLElement;
}

/** Moves the page to `scrollTop`, by scrolling or by a restored jump. */
function moveTo(scrollTop: number, isScrollTopRestored: boolean): void {
  const previous = store.getState().mainPage.scrollTop;
  flowTop -= scrollTop - previous;
  act(() => {
    store.dispatch(updateScrollTop({ scrollTop, isScrollTopRestored }));
  });
}

/** Scrolls far down and back up a little, so the controls are detached and shown. */
function showDetachedControls(controls: HTMLElement): void {
  moveTo(1000, false);
  moveTo(980, false);
  expect(controls).toHaveClass(/detached/);
  expect(controls).not.toHaveClass(/hidden/);
}

// Back restores the position with one jump from wherever the previous page was, so
// reading it as a scroll would show or hide the controls depending on how far down
// that page was.
test.each([
  ["up", 600],
  ["down", 1500],
])(
  "hides the controls at a restored position out of view, after a jump %s",
  (_direction, scrollTop) => {
    const controls = renderControls();
    showDetachedControls(controls);

    moveTo(scrollTop, true);

    expect(controls).toHaveClass(/hidden/);
    expect(controls).toHaveClass(/no_transition/);
  },
);

test("puts the controls in the flow at a restored position where the flow shows them", () => {
  const controls = renderControls();
  showDetachedControls(controls);

  moveTo(110, true);

  expect(flowTop).toBeLessThan(18);
  expect(flowTop).toBeGreaterThan(-CONTROLS_HEIGHT);
  expect(controls).not.toHaveClass(/detached/);
});

test("shows the controls after scrolling up 12 pixels from a restored position", () => {
  const controls = renderControls();
  showDetachedControls(controls);
  moveTo(600, true);
  expect(controls).toHaveClass(/hidden/);

  moveTo(589, false);
  expect(controls).toHaveClass(/hidden/);
  moveTo(588, false);

  expect(controls).not.toHaveClass(/hidden/);
});
