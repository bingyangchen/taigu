import { renderHook } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { useKeyboardViewport } from "./useKeyboardViewport";

afterEach(() => {
  vi.unstubAllGlobals();
});

test("reports the keyboard while iOS scrolls the document past its end", () => {
  // Measured in Safari on the iOS 26.2 simulator: with the keyboard open, focusing
  // a field low on the edit page scrolls the document 176px past its end, and
  // `innerHeight` drops from 714 to 538. Comparing with `innerHeight` then saw no
  // keyboard, so the summary kept its full layout and the keyboard covered the
  // primary button.
  vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(714);
  vi.stubGlobal("innerHeight", 538);
  vi.stubGlobal(
    "visualViewport",
    Object.assign(new EventTarget(), { height: 404, offsetTop: 176, scale: 1 }),
  );

  const { result } = renderHook(() => useKeyboardViewport(true));

  expect(result.current).toEqual({ height: 404, offsetTop: 176 });
});
