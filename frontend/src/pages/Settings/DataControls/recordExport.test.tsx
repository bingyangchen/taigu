import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { renderAppWithRecords } from "../../../testing/accountRecords";
import { endRipples } from "../../../testing/animation";
import { DESKTOP } from "../../../testing/viewport";
import type { CashDividendRecord, TradeRecord } from "../../../types";

const user = userEvent.setup();

// The four records of REC-R15.1.
const tradeRecords: TradeRecord[] = [
  {
    id: 1,
    sid: "2330",
    company_name: "台積電",
    deal_time: "2024-03-01",
    deal_quantity: 1000,
    deal_price: 600,
    handling_fee: 855,
  },
  {
    id: 2,
    sid: "2317",
    company_name: "鴻海",
    deal_time: "2024-04-01",
    deal_quantity: 200,
    deal_price: 140,
    handling_fee: 39,
  },
  {
    id: 3,
    sid: "2317",
    company_name: "鴻海",
    deal_time: "2024-05-02",
    deal_quantity: -200,
    deal_price: 150,
    handling_fee: 132,
  },
];
const cashDividendRecords: CashDividendRecord[] = [
  {
    id: 4,
    sid: "2330",
    company_name: "台積電",
    deal_time: "2024-07-15",
    cash_dividend: 1500,
  },
];

let downloads: { filename: string; blob: Blob }[] = [];

// jsdom has no object URLs and does not download, so the test reads the file the
// page hands to the link it clicks.
beforeEach(() => {
  downloads = [];
  const urlToBlob = new Map<string, Blob>();
  URL.createObjectURL = (blob: Blob) => {
    const url = `blob:test/${urlToBlob.size}`;
    urlToBlob.set(url, blob);
    return url;
  };
  URL.revokeObjectURL = () => {};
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
    tradeRecords,
    cashDividendRecords,
  });

  await user.click(await screen.findByRole("button", { name: "匯出所有交易紀錄" }));
  endRipples();

  const { filename, content } = await readDownloadedJson();
  expect(filename).toBe("trade-records.json");
  const [request] = backend.requestsTo("get", "trade-records");
  expect(request.query.has("since_revision")).toBe(false);
  // The backend's order and fields (its unit test checks them), newest first.
  expect(content).toEqual([tradeRecords[2], tradeRecords[1], tradeRecords[0]]);
});

test("[REC-R20.2] exports the cash dividend records as the backend lists them", async () => {
  renderAppWithRecords("/settings/data-controls", {
    viewport: DESKTOP,
    tradeRecords,
    cashDividendRecords,
  });

  await user.click(await screen.findByRole("button", { name: "匯出所有現金股利紀錄" }));
  endRipples();

  const { filename, content } = await readDownloadedJson();
  expect(filename).toBe("cash-dividend-records.json");
  expect(content).toEqual({ data: cashDividendRecords });
});
