import { screen, within } from "@testing-library/react";

/**
 * The innermost element whose whole text is `text`, for text a reader takes in as one
 * piece but the page splits across elements, such as a label and its value. Searches
 * `container`, or the whole page.
 */
export function getByCombinedText(text: string, container?: HTMLElement): HTMLElement {
  const queries = container ? within(container) : screen;
  return queries.getByText(
    (_, element) =>
      element?.textContent === text &&
      [...element.children].every((child) => child.textContent !== text),
  );
}
