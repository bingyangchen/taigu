import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";

import { stubLoginState, TEST_ACCOUNT } from "../../../testing/account";
import { renderApp } from "../../../testing/app";
import { stubFetch } from "../../../testing/fetch";
import { stubMainStartup, waitForMainStartup } from "../../../testing/mainStartup";
import { mockViewport, PHONE_PORTRAIT } from "../../../testing/viewport";

// Twelve favorites, two more than the Free quota.
const SID_TO_NAME: Record<string, string> = {
  "2330": "台積電",
  "2317": "鴻海",
  "2454": "聯發科",
  "2412": "中華電",
  "2882": "國泰金",
  "2881": "富邦金",
  "1301": "台塑",
  "1303": "南亞",
  "2002": "中鋼",
  "2308": "台達電",
  "2603": "長榮",
  "0050": "元大台灣50",
};

test("[BILL-R8.2] lists every favorite of a Free user with more than the Free quota", async () => {
  mockViewport(PHONE_PORTRAIT);
  const backend = stubFetch();
  // TEST_ACCOUNT is on Free, as the user is once the trial ends.
  stubLoginState(backend, TEST_ACCOUNT);
  stubMainStartup(backend, {
    favoriteSids: Object.keys(SID_TO_NAME),
    quotes: Object.fromEntries(
      Object.entries(SID_TO_NAME).map(([sid, name]) => [
        sid,
        { sid, name, close: 100, fluct_price: 0, quantity: 0 },
      ]),
    ),
  });
  renderApp("/market");
  await waitForMainStartup(backend);

  await userEvent.click(await screen.findByRole("tab", { name: "關注" }));

  await waitFor(() =>
    expect(
      within(screen.getByRole("region", { name: "關注" }))
        .getAllByRole("button")
        .map((row) => row.getAttribute("aria-label")?.split(" ")[0])
        .sort(),
    ).toEqual(Object.values(SID_TO_NAME).sort()),
  );
});
