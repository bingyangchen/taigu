import { renderHook } from "@testing-library/react";
import { expect, test } from "vitest";

import { useHasChanged } from "./useHasChanged";

test("tells a value that changed, also after it changes back", () => {
  const { result, rerender } = renderHook(({ value }) => useHasChanged(value), {
    initialProps: { value: "2330" },
  });
  expect(result.current).toBe(false);
  rerender({ value: "2330" });
  expect(result.current).toBe(false);
  rerender({ value: "2454" });
  expect(result.current).toBe(true);
  rerender({ value: "2330" });
  expect(result.current).toBe(true);
});
