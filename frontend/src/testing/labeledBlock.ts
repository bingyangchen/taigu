import { screen } from "@testing-library/react";

/**
 * The element that holds the text `label` and the value shown with it, such as a
 * summary number and its caption, for blocks whose markup gives them no role or
 * name. It is the label's parent, which must hold more than the label; otherwise the
 * page's markup has changed and this throws, naming the label.
 */
export function getLabeledBlock(label: string): HTMLElement {
  const labelElement = screen.getByText(label);
  const block = labelElement.parentElement;
  if (!block || block.childElementCount < 2) {
    throw new Error(
      `「${label}」 has no parent that also holds its value; the page's markup changed`,
    );
  }
  return block;
}
