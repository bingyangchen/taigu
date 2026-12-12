import { getElementError, within } from "@testing-library/react";

/**
 * Whether `content` is the whole text `text`: equal to a string, or matched by a
 * RegExp, which tests the whole text (anchor it with `^` and `$` to match all of it).
 */
function isWholeText(
  content: string | null | undefined,
  text: string | RegExp,
): boolean {
  if (content === null || content === undefined) return false;
  return typeof text === "string" ? content === text : content.search(text) !== -1;
}

/** `text` as an error message shows it: a string in quotes, a RegExp in slashes. */
const describeText = (text: string | RegExp): string =>
  typeof text === "string" ? `"${text}"` : String(text);

/**
 * The innermost element whose whole text is `text`, for text a reader takes in as one
 * piece but the page splits across elements, such as a label and its value. Searches
 * `container`, or the whole page. A string is exact: spaces and words only screen
 * readers get count. A RegExp is tested against the whole text, for text a scenario
 * gives only in part. Of nested elements that match, only the innermost counts: one
 * with no matching element inside it. Throws, naming `text` and showing the page,
 * unless exactly one element counts.
 */
export function getByCombinedText(
  text: string | RegExp,
  container?: HTMLElement,
): HTMLElement {
  const element = queryByCombinedText(text, container);
  if (element !== null) return element;
  throw getElementError(
    `Unable to find an element whose whole text is ${describeText(text)}.`,
    container ?? document.body,
  );
}

/**
 * As `getByCombinedText`, but returns null when no element has the text, for a test
 * that checks the text is not on the page.
 */
export function queryByCombinedText(
  text: string | RegExp,
  container?: HTMLElement,
): HTMLElement | null {
  const root = container ?? document.body;
  const allMatches = within(root).queryAllByText((_, element) =>
    isWholeText(element?.textContent, text),
  );
  // Only the innermost: a RegExp can match an outer element's text across its
  // children while none of them matches, though a deeper element does.
  const matches = allMatches.filter(
    (element) =>
      !allMatches.some((other) => other !== element && element.contains(other)),
  );
  if (matches.length <= 1) return matches[0] ?? null;
  throw getElementError(
    `Found ${matches.length} elements whose whole text is ${describeText(text)}.`,
    root,
  );
}
