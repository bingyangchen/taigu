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

test("matches a RegExp against the whole text of the innermost element", () => {
  render(
    <ul>
      <li>
        <span>本月持股</span>
        <span>2 / 10</span>
      </li>
      <li>
        <span>關注</span>
        <span>12 / 20</span>
      </li>
    </ul>,
  );

  const holdings = getByCombinedText(/^(.*)?持股(.*\s)?2 \/ 10$/);

  expect(holdings.tagName).toBe("LI");
  expect(queryByCombinedText(/^(.*)?關注(.*\s)?2 \/ 20$/)).toBeNull();
  expect(() => getByCombinedText(/^(.*)?關注(.*\s)?2 \/ 20$/)).toThrow(
    "Unable to find an element whose whole text is /^(.*)?關注(.*\\s)?2 \\/ 20$/.",
  );
  expect(() => getByCombinedText(/\/ \d+$/)).toThrow(
    "Found 2 elements whose whole text is /\\/ \\d+$/.",
  );
});

// The outer `div` reads 「本月持股 2 / 10張關注 2 / 10」, which the anchored RegExp
// matches across its rows, though neither row does; only the span inside the first
// does. The unanchored one also matches the first row and the `div` around the span.
test("a RegExp finds the innermost match below children that do not match", () => {
  render(
    <div>
      <li>
        <span>本月持股 2 / 10</span>
        <span>張</span>
      </li>
      <li>關注 2 / 10</li>
    </div>,
  );

  expect(getByCombinedText(/^(.*)?持股(.*\s)?2 \/ 10$/)).toHaveTextContent(
    /^本月持股 2 \/ 10$/,
  );
  expect(getByCombinedText(/持股.*2 \/ 10/).tagName).toBe("SPAN");
});
