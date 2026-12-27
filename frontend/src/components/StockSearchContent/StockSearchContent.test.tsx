import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, type Mock, test, vi } from "vitest";

import { endRipples } from "../../testing/animation";
import { makeStockInfo } from "../../testing/stockInfo";
import { DESKTOP, mockViewport } from "../../testing/viewport";
import Api from "../../utils/api";
import { addRecentSid, getRecentSids } from "../../utils/recentStocks";
import skeletonStyles from "../Skeleton/Skeleton.module.scss";
import StockSearchContent from "./StockSearchContent";
import styles from "./StockSearchContent.module.scss";

vi.mock("../../utils/api", () => ({ default: { sendRequest: vi.fn() } }));

const sendRequest = Api.sendRequest as Mock;
const user = userEvent.setup({ delay: null });

const STOCKS = [
  makeStockInfo({ sid: "2330", name: "台積電", close: 600, fluct_price: 5 }),
  makeStockInfo({ sid: "2331", name: "精英", close: 20 }),
  makeStockInfo({ sid: "2332", name: "友訊", close: 15, fluct_price: -1 }),
];

const scrollIntoView = Element.prototype.scrollIntoView as Mock;

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  scrollIntoView.mockClear();
  sendRequest.mockReset().mockImplementation(async (endpoint: string) => {
    if (endpoint.startsWith("market/search")) {
      const keyword = endpoint.split("keyword=")[1];
      return { data: STOCKS.filter((stock) => stock.sid.startsWith(keyword)) };
    }
    if (endpoint.startsWith("market/current-stock-info")) {
      const sids = endpoint.split("sids=")[1].split(",");
      return Object.fromEntries(
        STOCKS.filter((stock) => sids.includes(stock.sid)).map((stock) => [
          stock.sid,
          stock,
        ]),
      );
    }
    throw new Error(`Unexpected request: ${endpoint}`);
  });
});

function renderSearch(variant: "dialog" | "page") {
  const onSelectStock = vi.fn();
  render(<StockSearchContent variant={variant} onSelectStock={onSelectStock} />);
  return { onSelectStock };
}

const searchInput = (): HTMLElement => screen.getByRole("combobox");

const highlightedSid = (): string | null => {
  const id = searchInput().getAttribute("aria-activedescendant");
  if (id === null) return null;
  const option = document.getElementById(id);
  expect(option).toHaveAttribute("aria-selected", "true");
  return option?.textContent?.match(/\d{4}/)?.[0] ?? null;
};

async function search(keyword: string): Promise<void> {
  await user.type(searchInput(), keyword);
  await act(async () => {
    vi.advanceTimersByTime(300);
  });
  await screen.findAllByRole("option");
}

/** Fails one search and returns its 「重試」. */
async function failSearch(keyword: string): Promise<HTMLElement> {
  sendRequest.mockRejectedValueOnce(new Error());
  await user.type(searchInput(), keyword);
  await act(async () => {
    vi.advanceTimersByTime(300);
  });
  return screen.findByRole("button", { name: "重試" });
}

describe("dialog", () => {
  test("highlights the first result and opens it on Enter", async () => {
    const { onSelectStock } = renderSearch("dialog");
    await search("233");
    expect(highlightedSid()).toBe("2330");
    await user.keyboard("{Enter}");
    expect(onSelectStock).toHaveBeenCalledWith("2330");
  });

  test("opens a clicked result once its ripple ends", async () => {
    mockViewport(DESKTOP);
    const { onSelectStock } = renderSearch("dialog");
    await search("233");
    await user.click(screen.getByRole("option", { name: /精英/ }));
    expect(document.querySelectorAll("[data-ripple]")).toHaveLength(1);
    expect(onSelectStock).not.toHaveBeenCalled();

    act(() => endRipples());
    expect(onSelectStock).toHaveBeenCalledWith("2331");
  });

  test("moves the highlight with the arrow keys and wraps around", async () => {
    const { onSelectStock } = renderSearch("dialog");
    await search("233");
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(highlightedSid()).toBe("2332");
    await user.keyboard("{ArrowDown}");
    expect(highlightedSid()).toBe("2330");
    await user.keyboard("{ArrowUp}");
    expect(highlightedSid()).toBe("2332");
    await user.keyboard("{Enter}");
    expect(onSelectStock).toHaveBeenCalledWith("2332");
  });

  test("scrolls the highlighted row into view", async () => {
    // The list holds up to 30 stocks and scrolls, so a row the keyboard reaches can
    // be outside the visible part of the list.
    renderSearch("dialog");
    await search("233");
    await user.keyboard("{ArrowUp}");
    expect(scrollIntoView.mock.contexts.at(-1)).toBe(
      screen.getByRole("option", { name: /友訊/ }),
    );
  });

  test("lists the recently picked stocks for the arrow keys", async () => {
    addRecentSid("2330");
    addRecentSid("2332");
    const { onSelectStock } = renderSearch("dialog");
    await screen.findAllByRole("option");
    expect(highlightedSid()).toBe("2332");
    await user.keyboard("{ArrowDown}{Enter}");
    expect(onSelectStock).toHaveBeenCalledWith("2330");
  });

  test("remembers a stock opened with Enter as recently picked", async () => {
    renderSearch("dialog");
    await search("233");
    await user.keyboard("{ArrowDown}{Enter}");
    expect(getRecentSids()).toEqual(["2331"]);
  });

  test("leaves the Enter that confirms an IME composition to the input method", async () => {
    // Zhuyin users press Enter to confirm the characters they typed; opening a stock
    // then would take them away before they finish the keyword.
    const { onSelectStock } = renderSearch("dialog");
    await search("233");
    fireEvent.keyDown(searchInput(), { key: "Enter", isComposing: true });
    fireEvent.keyDown(searchInput(), { key: "Enter", keyCode: 229 });
    fireEvent.keyDown(searchInput(), { key: "ArrowDown", isComposing: true });
    expect(onSelectStock).not.toHaveBeenCalled();
    expect(highlightedSid()).toBe("2330");
  });

  test("does not open a result of the previous keyword", async () => {
    // A quick Enter after typing would otherwise open a stock that does not match what
    // the user typed.
    const { onSelectStock } = renderSearch("dialog");
    await search("233");
    await user.type(searchInput(), "2");
    expect(screen.queryByRole("option")).not.toBeInTheDocument();
    expect(highlightedSid()).toBeNull();
    await user.keyboard("{ArrowDown}{Enter}");
    expect(onSelectStock).not.toHaveBeenCalled();
  });

  test("moves the highlight to the row under a moving pointer only", async () => {
    // Scrolling the list with an arrow key slides rows under a still pointer, which
    // fires mouseenter; following it would move the highlight away from the keyboard.
    renderSearch("dialog");
    await search("233");
    fireEvent.mouseEnter(screen.getByRole("option", { name: /精英/ }));
    expect(highlightedSid()).toBe("2330");
    fireEvent.mouseMove(screen.getByRole("option", { name: /友訊/ }));
    expect(highlightedSid()).toBe("2332");
  });

  test("does not scroll the list to the row under the pointer", async () => {
    // Scrolling to a partly visible row the pointer reaches would slide the list
    // under the pointer while the user only points.
    renderSearch("dialog");
    await search("233");
    scrollIntoView.mockClear();
    fireEvent.mouseMove(screen.getByRole("option", { name: /友訊/ }));
    expect(highlightedSid()).toBe("2332");
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  test("highlights the first result again when new results arrive", async () => {
    renderSearch("dialog");
    await search("233");
    await user.keyboard("{ArrowUp}");
    expect(highlightedSid()).toBe("2332");
    await search("{Backspace}");
    expect(highlightedSid()).toBe("2330");
  });

  test("lists the recently picked stocks from the top when the text is cleared", async () => {
    addRecentSid("2331");
    renderSearch("dialog");
    await search("233");
    screen.getByRole("listbox").scrollTop = 60;
    await user.clear(searchInput());
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(screen.getByRole("listbox").scrollTop).toBe(0);
  });

  test("keeps the focus in the search box when the pointer presses a result", async () => {
    renderSearch("dialog");
    await search("233");
    await user.pointer({
      keys: "[MouseLeft>]",
      target: screen.getByRole("option", { name: /精英/ }),
    });
    expect(searchInput()).toHaveFocus();
  });

  test("keeps the focus in the search box when the pointer presses a skeleton", async () => {
    const { onSelectStock } = renderSearch("dialog");
    await user.type(searchInput(), "233");
    const skeleton = document.querySelector(`.${skeletonStyles.skeleton}`);
    await user.click(skeleton as Element);
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    await screen.findAllByRole("option");
    await user.keyboard("{Enter}");
    expect(onSelectStock).toHaveBeenCalledWith("2330");
  });

  test.each([
    ["the pointer", async (button: HTMLElement) => user.click(button)],
    [
      "the keyboard",
      async (button: HTMLElement) => {
        button.focus();
        await user.keyboard("{Enter}");
      },
    ],
  ])("opens the first result on Enter after 「重試」 by %s", async (_, press) => {
    const { onSelectStock } = renderSearch("dialog");
    await press(await failSearch("233"));
    await screen.findAllByRole("option");
    await user.keyboard("{Enter}");
    expect(onSelectStock).toHaveBeenCalledWith("2330");
  });
});

describe("page", () => {
  test("highlights nothing until an arrow key is pressed", async () => {
    const { onSelectStock } = renderSearch("page");
    await search("233");
    expect(highlightedSid()).toBeNull();
    await user.keyboard("{Enter}");
    expect(onSelectStock).not.toHaveBeenCalled();
    await user.keyboard("{ArrowDown}");
    expect(highlightedSid()).toBe("2330");
    await user.keyboard("{Enter}");
    expect(onSelectStock).toHaveBeenCalledWith("2330");
  });

  test("keeps a phone's keyboard closed when the user taps 「重試」", async () => {
    renderSearch("page");
    const button = await failSearch("233");
    act(() => searchInput().blur());
    await user.click(button);
    await screen.findAllByRole("option");
    expect(searchInput()).not.toHaveFocus();
  });
});

test.each(["dialog", "page"] as const)(
  "the %s keeps room for each recently picked stock while it reads them",
  async (variant) => {
    addRecentSid("2330");
    addRecentSid("2331");
    renderSearch(variant);
    const skeletonRows = document.querySelectorAll(`.${styles.skeleton_row}`);
    expect(skeletonRows).toHaveLength(2);
    expect(await screen.findAllByRole("option")).toHaveLength(2);
  },
);
