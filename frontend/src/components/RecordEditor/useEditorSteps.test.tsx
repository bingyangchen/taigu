import { act, render, screen } from "@testing-library/react";
import { type ReactElement, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { expect, test } from "vitest";

import StockPicker, { type StockPickerHandle } from "../StockPicker/StockPicker";
import { useEditorSteps } from "./useEditorSteps";

function StockStep(): ReactElement {
  const stockPickerRef = useRef<StockPickerHandle>(null);
  useEditorSteps({
    stepKeys: ["pick"],
    isCollapsible: false,
    isNew: true,
    initialFilled: { pick: false },
    focusTargets: { pick: () => stockPickerRef.current?.focus(), submit: () => {} },
  });
  return <StockPicker ref={stockPickerRef} selectedStock={null} onChange={() => {}} />;
}

function Opener(): ReactElement {
  const [isOpen, setIsOpen] = useState(false);
  if (isOpen) return <StockStep />;
  return <button onClick={() => flushSync(() => setIsOpen(true))}>新增交易紀錄</button>;
}

test("focuses the stock field during the click that opens the steps", () => {
  // iOS leaves the keyboard closed for a field that takes focus after the click. The
  // editors' other components can make React render early and hide a late focus, so
  // this renders the field alone.
  render(<Opener />);

  act(() => {
    screen.getByRole("button", { name: "新增交易紀錄" }).click();

    // Checked before `act` ends, which renders what React left for after the click.
    expect(screen.getByRole("combobox", { name: "股票" })).toHaveFocus();
  });
});
