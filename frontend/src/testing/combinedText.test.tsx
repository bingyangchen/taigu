import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";

import { getByCombinedText, queryByCombinedText } from "./combinedText";

test("the query returns the element, or null when no element has the text", () => {
  render(
    <p>
      <span>盤中</span>
      <span>，指數每 30 秒更新</span>
    </p>,
  );

  expect(queryByCombinedText("盤中，指數每 30 秒更新")?.tagName).toBe("P");
  expect(queryByCombinedText("盤中，指數每 10 分鐘更新")).toBeNull();
});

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

  expect(() => getByCombinedText("庫存1")).toThrow(
    'Unable to find an element whose whole text is "庫存1".',
  );
  expect(() => getByCombinedText("庫存 1張")).toThrow(
    'Unable to find an element whose whole text is "庫存 1張".',
  );
});

test("names the text when more than one element has it", () => {
  render(
    <>
      <p>
        <span>庫存</span>
        <span>1張</span>
      </p>
      <p>
        <span>庫存</span>
        <span>1張</span>
      </p>
    </>,
  );

  expect(() => getByCombinedText("庫存1張")).toThrow(
    'Found 2 elements whose whole text is "庫存1張".',
  );
});
