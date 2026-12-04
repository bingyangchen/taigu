import { fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { describe, expect, test } from "vitest";

import { useDismissKeyboardOnDrag } from "./useDismissKeyboardOnDrag";

function Form({ isEnabled }: { isEnabled?: boolean }) {
  const formRef = useRef<HTMLFormElement>(null);
  useDismissKeyboardOnDrag(formRef, isEnabled);
  return (
    <form ref={formRef}>
      <input aria-label="股數" />
      <button type="button">賣出</button>
      <input type="checkbox" aria-label="當沖" />
    </form>
  );
}

function drag(element: Element): void {
  fireEvent.touchStart(element, { touches: [{ clientX: 200, clientY: 400 }] });
  fireEvent.touchMove(element, { touches: [{ clientX: 200, clientY: 300 }] });
}

describe("useDismissKeyboardOnDrag", () => {
  test("closes the keyboard of any field in the container", () => {
    render(<Form />);
    screen.getByRole("textbox").focus();
    drag(document.body);
    expect(screen.getByRole("textbox")).not.toHaveFocus();
  });

  test.each(["button", "checkbox"])("leaves a focused %s alone", (role) => {
    // A button or a checkbox opens no keyboard, and taking its focus away would only
    // lose the keyboard user's place.
    render(<Form />);
    screen.getByRole(role).focus();
    drag(document.body);
    expect(screen.getByRole(role)).toHaveFocus();
  });

  test("does nothing while disabled", () => {
    render(<Form isEnabled={false} />);
    screen.getByRole("textbox").focus();
    drag(document.body);
    expect(screen.getByRole("textbox")).toHaveFocus();
  });
});
