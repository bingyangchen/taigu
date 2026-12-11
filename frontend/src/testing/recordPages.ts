import { screen, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";

import type { CashDividendRecord, TradeRecord } from "../types";

// The four records of REC-R15.1.
export const BUY_2330: TradeRecord = {
  id: 1,
  sid: "2330",
  company_name: "台積電",
  deal_time: "2024-03-01",
  deal_quantity: 1000,
  deal_price: 600,
  handling_fee: 855,
};
export const BUY_2317: TradeRecord = {
  id: 2,
  sid: "2317",
  company_name: "鴻海",
  deal_time: "2024-04-01",
  deal_quantity: 200,
  deal_price: 140,
  handling_fee: 39,
};
export const SELL_2317: TradeRecord = {
  id: 3,
  sid: "2317",
  company_name: "鴻海",
  deal_time: "2024-05-02",
  deal_quantity: -200,
  deal_price: 150,
  handling_fee: 132,
};
export const DIVIDEND_2330: CashDividendRecord = {
  id: 4,
  sid: "2330",
  company_name: "台積電",
  deal_time: "2024-07-15",
  cash_dividend: 1500,
};
export const REC_R15_1_RECORDS = {
  tradeRecords: [BUY_2330, BUY_2317, SELL_2317],
  cashDividendRecords: [DIVIDEND_2330],
};

/** An editor's input labelled `label`. */
export const field = (label: string): HTMLInputElement =>
  screen.getByLabelText(label, { selector: "input" }) as HTMLInputElement;

/** An editor's step titled `title`. */
export const step = (title: string): HTMLElement =>
  screen.getByRole("region", { name: title });

/** The summary a collapsed step shows in place of its fields. */
export const summaryOf = (title: string): string =>
  within(step(title)).getByRole("button", { expanded: false }).textContent ?? "";

/** Opens a step of the narrow edit page if it is collapsed. */
export async function expandStep(user: UserEvent, title: string): Promise<void> {
  const collapsed = within(step(title)).queryByRole("button", { expanded: false });
  if (collapsed) await user.click(collapsed);
}

/** Picks a stock in an editor's 股票 step by typing its ID. */
export async function chooseStock(user: UserEvent, sid: string): Promise<void> {
  await user.type(screen.getByRole("combobox"), sid);
  await user.click(await screen.findByRole("option", { name: new RegExp(sid, "u") }));
}

export const findSidebar = (): Promise<HTMLElement> =>
  screen.findByRole("navigation", { name: "主選單" });

/** Opens one of the sidebar's 「新增」 menu items through the button beside 「新增」. */
export async function openSidebarMenuItem(
  user: UserEvent,
  label: string,
): Promise<HTMLElement> {
  const sidebar = await findSidebar();
  const addButton = within(sidebar).getByRole("button", { name: "新增" });
  // The button that opens the menu has no name (a known issue in roadmap.md), so it
  // is found as the only button inside 「新增」 while the menu is closed.
  const [menuButton] = within(addButton).queryAllByRole("button");
  if (!menuButton) throw new Error("「新增」 has no button that opens its menu");
  await user.click(menuButton);
  await user.click(within(sidebar).getByRole("button", { name: label }));
  return screen.findByRole("dialog");
}

/** Opens a page from the narrow layout's 「新增或搜尋」 button. */
export async function openFromSpeedDial(user: UserEvent, label: string): Promise<void> {
  const trigger = await screen.findByRole("button", { name: "新增或搜尋" });
  await user.click(trigger);
  // The page may have a button of the same name, such as on a stock's details page,
  // and the options have no container of their own to search in, so the option is
  // looked up in the closest element around the trigger that holds one.
  let speedDial = trigger.parentElement;
  while (speedDial && !within(speedDial).queryByRole("button", { name: label })) {
    speedDial = speedDial.parentElement;
  }
  if (!speedDial) throw new Error(`「新增或搜尋」 has no option 「${label}」`);
  await user.click(within(speedDial).getByRole("button", { name: label }));
}

/**
 * The element right after the one whose whole text is `label`, such as a metric's
 * value after its name, for values the page does not label for screen readers.
 */
export function valueBeside(
  label: string,
  { container = document.body, selector = "*" } = {},
): Element {
  const value = within(container).getByText(label, { selector }).nextElementSibling;
  if (!value) throw new Error(`Nothing follows 「${label}」`);
  return value;
}

const compact = (text: string | null | undefined): string =>
  (text ?? "").replace(/\s/g, "");

/**
 * The day groups of the records list, each with its header (the date and the day's
 * subtotal) and its rows, with whitespace taken out. A group is named by its date,
 * which tells it apart from an open editor's fieldsets.
 */
export function readDayGroups(): { header: string; rows: string[] }[] {
  return screen
    .queryAllByRole("group", { name: /^\d{4}-\d{2}-\d{2}/u })
    .map((group) => {
      // The subtotal beside the date has no accessible name of its own.
      const header = within(group).getByRole("heading").parentElement;
      if (!header) throw new Error("A day group's heading has no header around it");
      return { header: compact(header.textContent), rows: readRowNames(group) };
    });
}

/**
 * The name of `element` from its `aria-label`, else from the elements its
 * `aria-labelledby` lists, else from its text: the sources that rows (`ListRow`) and
 * the app's buttons use, not every rule of the accessible-name computation.
 */
function accessibleName(element: Element): string {
  const label = element.getAttribute("aria-label");
  if (label) return label;
  const labelledBy = element.getAttribute("aria-labelledby");
  if (labelledBy) {
    return labelledBy
      .split(/\s+/u)
      .map((id) => document.getElementById(id)?.textContent ?? "")
      .join(" ");
  }
  return element.textContent ?? "";
}

/**
 * The names of the rows (buttons) in `container` that screen readers reach, in
 * order, compacted.
 */
export function readRowNames(container: HTMLElement): string[] {
  return within(container)
    .queryAllByRole("button")
    .map((button) => compact(accessibleName(button)));
}
