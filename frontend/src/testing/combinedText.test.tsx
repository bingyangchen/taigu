import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";

import { getByCombinedText } from "./combinedText";

test("finds the innermost element holding a label and its value", () => {
  render(
    <section aria-label="摘要">
      <div>
        <span>庫存</span>
        <span>1張</span>
      </div>
      <div>
        <span>市值</span>
        <span>600,000</span>
      </div>
    </section>,
  );

  const holding = getByCombinedText("庫存1張");

  expect(holding.tagName).toBe("DIV");
  expect(holding.children).toHaveLength(2);
  expect(getByCombinedText("市值600,000", screen.getByLabelText("摘要"))).toBeVisible();
});

test("matches only the whole text", () => {
  render(
    <p>
      <span>庫存</span>
      <span>1張</span>
    </p>,
  );

  expect(() => getByCombinedText("庫存1")).toThrow();
  expect(() => getByCombinedText("庫存 1張")).toThrow();
});
