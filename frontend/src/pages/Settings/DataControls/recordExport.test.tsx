import { screen, waitFor } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import beautifulRowStyles from "../../../components/BeautifulRow/BeautifulRow.module.scss";
import { renderAppWithRecords } from "../../../testing/accountRecords";
import { endRipples } from "../../../testing/animation";
import {
  BUY_2317,
  BUY_2330,
  REC_R15_1_RECORDS,
  SELL_2317,
} from "../../../testing/recordPages";
import { DESKTOP } from "../../../testing/viewport";

let user: UserEvent;
let downloads: { filename: string; blob: Blob }[] = [];

// jsdom has no object URLs and does not download, so the test reads the file the
// page hands to the link it clicks.
beforeEach(() => {
  user = userEvent.setup();
  downloads = [];
  const urlToBlob = new Map<string, Blob>();
  vi.stubGlobal(
    "URL",
    class extends URL {
      public static createObjectURL(blob: Blob): string {
        const url = `blob:test/${urlToBlob.size}`;
        urlToBlob.set(url, blob);
        return url;
      }
      public static revokeObjectURL(): void {}
    },
  );
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloads.push({ filename: this.download, blob: urlToBlob.get(this.href) as Blob });
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function readDownloadedJson(): Promise<{ filename: string; content: unknown }> {
  await waitFor(() => expect(downloads).toHaveLength(1));
  const [{ filename, blob }] = downloads;
  return { filename, content: JSON.parse(await blob.text()) };
}

test("[REC-R20.1] exports the trade records as the backend lists them", async () => {
  const { backend } = renderAppWithRecords("/settings/data-controls", {
    viewport: DESKTOP,
    ...REC_R15_1_RECORDS,
  });

  await user.click(await screen.findByRole("button", { name: "匯出所有交易紀錄" }));
  endRipples();

  const { filename, content } = await readDownloadedJson();
  expect(filename).toBe("trade-records.json");
  const [request] = backend.requestsTo("get", "trade-records");
  expect(request.query.has("since_revision")).toBe(false);
  // The backend's order and fields (its unit test checks them), newest first.
  expect(content).toEqual([SELL_2317, BUY_2317, BUY_2330]);
});

test("[REC-R20.2] exports the cash dividend records as the backend lists them", async () => {
  renderAppWithRecords("/settings/data-controls", {
    viewport: DESKTOP,
    ...REC_R15_1_RECORDS,
  });

  await user.click(await screen.findByRole("button", { name: "匯出所有現金股利紀錄" }));
  endRipples();

  const { filename, content } = await readDownloadedJson();
  expect(filename).toBe("cash-dividend-records.json");
  expect(content).toEqual({ data: REC_R15_1_RECORDS.cashDividendRecords });
});

test("[REC-R20.3] shows the export as running and exports once", async () => {
  const { backend } = renderAppWithRecords("/settings/data-controls", {
    viewport: DESKTOP,
    ...REC_R15_1_RECORDS,
  });
  const row = await screen.findByRole("button", { name: "匯出所有交易紀錄" });
  const answers: (() => void)[] = [];
  backend.on(
    "get",
    "trade-records",
    () =>
      new Promise((resolve) =>
        answers.push(() =>
          resolve({
            body: {
              last_revision: 3,
              updates: [SELL_2317, BUY_2317, BUY_2330],
              deletes: [],
              is_full_snapshot: true,
            },
          }),
        ),
      ),
  );

  await user.click(row);
  endRipples();
  await waitFor(() => expect(row).toHaveAttribute("aria-busy", "true"));
  // The row's stylesheet covers its text with the loading icon while it waits.
  expect(
    row.parentElement?.querySelector(`.${beautifulRowStyles.value}[data-waiting]`),
  ).not.toBeNull();
  await user.click(row);
  endRipples();
  answers.forEach((answer) => answer());

  await readDownloadedJson();
  await waitFor(() => expect(row).not.toHaveAttribute("aria-busy"));
  expect(downloads).toHaveLength(1);
});

test("[REC-R20.4] says the export failed and downloads nothing", async () => {
  const { backend } = renderAppWithRecords("/settings/data-controls", {
    viewport: DESKTOP,
    ...REC_R15_1_RECORDS,
  });
  const row = await screen.findByRole("button", { name: "匯出所有現金股利紀錄" });
  backend.on("get", "cash-dividends", "network-error");

  await user.click(row);
  endRipples();

  expect(await screen.findByRole("alert")).toHaveTextContent("匯出失敗，請再試一次。");
  expect(row).toHaveAccessibleDescription("匯出失敗，請再試一次。");
  expect(downloads).toEqual([]);
});
