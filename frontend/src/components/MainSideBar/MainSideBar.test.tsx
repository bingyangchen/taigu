import { screen, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, test } from "vitest";

import { renderAppWithRecords, waitForMainToLoad } from "../../testing/accountRecords";
import { findSidebar } from "../../testing/recordPages";
import { DESKTOP } from "../../testing/viewport";

let user: UserEvent;

beforeEach(() => {
  user = userEvent.setup();
});

/** Opens the app with the sidebar expanded and returns the sidebar. */
async function openExpandedSidebar(): Promise<HTMLElement> {
  const { backend } = renderAppWithRecords("/", { viewport: DESKTOP });
  await waitForMainToLoad(backend);
  return findSidebar();
}

const addButton = (sidebar: HTMLElement): HTMLElement =>
  within(sidebar).getByRole("button", { name: "新增" });
const moreAddOptions = (sidebar: HTMLElement): HTMLElement =>
  within(sidebar).getByRole("button", { name: "更多新增選項" });

describe("the 「新增」 split button of the expanded sidebar", () => {
  test("has two separate buttons, each with its own name", async () => {
    const sidebar = await openExpandedSidebar();

    // A button inside another is skipped by some screen readers.
    expect(addButton(sidebar)).not.toContainElement(moreAddOptions(sidebar));
    expect(moreAddOptions(sidebar)).not.toContainElement(addButton(sidebar));
  });

  test("reaches both buttons by Tab, 「新增」 first", async () => {
    const sidebar = await openExpandedSidebar();
    addButton(sidebar).focus();

    await user.tab();

    expect(moreAddOptions(sidebar)).toHaveFocus();
  });

  // ui-guidelines.md 「文字與圖示操作」: an icon-only control has a name that screen
  // readers read, shown as a tooltip on mouse hover and on keyboard focus.
  test("shows the menu button's name as a tooltip on mouse hover", async () => {
    const sidebar = await openExpandedSidebar();

    await user.hover(moreAddOptions(sidebar));

    expect(await screen.findByRole("tooltip")).toHaveTextContent("更多新增選項");
  });

  test("shows the menu button's name as a tooltip on keyboard focus", async () => {
    const sidebar = await openExpandedSidebar();
    addButton(sidebar).focus();

    await user.tab();

    expect(await screen.findByRole("tooltip")).toHaveTextContent("更多新增選項");
  });

  test("says whether the menu is open and gives the focus back on Escape", async () => {
    const sidebar = await openExpandedSidebar();
    const menuButton = moreAddOptions(sidebar);
    expect(menuButton).toHaveAttribute("aria-expanded", "false");

    await user.click(menuButton);

    expect(menuButton).toHaveAttribute("aria-expanded", "true");
    expect(
      within(sidebar).getByRole("button", { name: "新增現金股利" }),
    ).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(menuButton).toHaveAttribute("aria-expanded", "false");
    expect(menuButton).toHaveFocus();
  });
});
