import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { expect, test } from "vitest";

import MoneyAmount from "./MoneyAmount";

/** The text before and after the dollar sign, which CSS draws. */
function renderAround(element: ReactElement): [string, string] {
  const { container } = render(<div>{element}</div>);
  const nodes = [...(container.firstElementChild?.childNodes ?? [])];
  const dollarSignIndex = nodes.findIndex((node) => node instanceof HTMLSpanElement);
  const getText = (part: typeof nodes): string =>
    part.map((node) => node.textContent).join("");
  return [
    getText(nodes.slice(0, dollarSignIndex)),
    getText(nodes.slice(dollarSignIndex + 1)),
  ];
}

test.each([
  [-1234, false, ["-", "1,234"]],
  [1234, false, ["", "1,234"]],
  [1234, true, ["+", "1,234"]],
  [-1234, true, ["-", "1,234"]],
  [0, true, ["", "0"]],
])(
  "shows %d (signed: %s) with its sign before the dollar sign",
  (value, signed, expected) => {
    expect(renderAround(<MoneyAmount value={value} signed={signed} />)).toEqual(
      expected,
    );
  },
);
