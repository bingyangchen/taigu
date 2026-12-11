import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";

import { fetchAllFavorites } from "../../../redux/slices/MemoSlice";
import { store } from "../../../redux/store";
import { stubLoginState, TEST_ACCOUNT } from "../../../testing/account";
import { renderInApp } from "../../../testing/appEnvironment";
import { stubFetch } from "../../../testing/fetch";
import { mockViewport, PHONE_PORTRAIT } from "../../../testing/viewport";
import Market from "./Market";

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
  backend.on("get", "favorites", { body: { data: Object.keys(SID_TO_NAME) } });
  backend.on("get", "market/current-stock-info", (request) => ({
    body: Object.fromEntries(
      (request.query.get("sids") ?? "")
        .split(",")
        .map((sid) => [
          sid,
          { sid, name: SID_TO_NAME[sid], close: 100, fluct_price: 0, quantity: 0 },
        ]),
    ),
  }));
  renderInApp([{ path: "/market", element: <Market /> }], { initialPath: "/market" });

  // Main loads the favorites when the app opens.
  await act(async () => {
    await store.dispatch(fetchAllFavorites());
  });
  await userEvent.click(screen.getByRole("tab", { name: "關注" }));

  await waitFor(() =>
    expect(
      within(screen.getByRole("region", { name: "關注" }))
        .getAllByRole("button")
        .map((row) => row.getAttribute("aria-label")?.split(" ")[0])
        .sort(),
    ).toEqual(Object.values(SID_TO_NAME).sort()),
  );
});
