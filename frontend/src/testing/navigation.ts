import { act, screen } from "@testing-library/react";
import { expect } from "vitest";

/**
 * Checks whether the navigation holding `link` shows only icons. A navigation that
 * shows only icons gives each link's name in a tooltip once the link takes focus; one
 * that shows the names gives no tooltip.
 */
export async function expectIconsOnly(
  link: HTMLElement,
  name: string,
  iconsOnly: boolean,
): Promise<void> {
  act(() => link.focus());
  if (iconsOnly) {
    expect(await screen.findByRole("tooltip", { name })).toBeVisible();
  } else {
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  }
  act(() => link.blur());
}
