import { getElementError, within } from "@testing-library/react";

/**
 * The innermost elements whose whole text is `text`, in `root`. The text is exact:
 * spaces and words only screen readers get count.
 */
function queryAllByCombinedText(text: string, root: HTMLElement): HTMLElement[] {
  return within(root).queryAllByText(
    (_, element) =>
      element?.textContent === text &&
      [...element.children].every((child) => child.textContent !== text),
  );
}

/**
 * The innermost element whose whole text is `text`, for text a reader takes in as one
 * piece but the page splits across elements, such as a label and its value. Searches
 * `container`, or the whole page. The text is exact: spaces and words only screen
 * readers get count. Throws, naming `text` and showing the page, unless exactly one
 * element matches.
 */
export function getByCombinedText(text: string, container?: HTMLElement): HTMLElement {
  const root = container ?? document.body;
  const matches = queryAllByCombinedText(text, root);
  if (matches.length === 1) return matches[0];
  throw getElementError(
    matches.length === 0
      ? `Unable to find an element whose whole text is "${text}".`
      : `Found ${matches.length} elements whose whole text is "${text}".`,
    root,
  );
}

/**
 * As `getByCombinedText`, but returns null when no element has the text, for a test
 * that checks the text is not on the page.
 */
export function queryByCombinedText(
  text: string,
  container?: HTMLElement,
): HTMLElement | null {
  const root = container ?? document.body;
  const matches = queryAllByCombinedText(text, root);
  if (matches.length <= 1) return matches[0] ?? null;
  throw getElementError(
    `Found ${matches.length} elements whose whole text is "${text}".`,
    root,
  );
}
