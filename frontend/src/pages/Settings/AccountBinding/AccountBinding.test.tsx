import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";

import { fetchAccountInfo } from "../../../redux/slices/AccountSlice";
import { removeToast } from "../../../redux/slices/ToastSlice";
import { store } from "../../../redux/store";
import { endRipples } from "../../../testing/animation";
import { renderInBrowserRouter } from "../../../testing/router";
import { mockViewport, PHONE_PORTRAIT } from "../../../testing/viewport";
import type { Account } from "../../../types";
import Api, { ApiError, ConnectionError } from "../../../utils/api";
import AccountBinding from "./AccountBinding";

vi.mock("../../../utils/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../utils/api")>()),
  default: { sendRequest: vi.fn() },
}));

const GOOGLE_RESULT_PATH =
  "/settings/account-binding?code=google-code&state=google-state";
const ORIGINAL_EMAIL = "original@example.com";

beforeEach(() => {
  mockViewport(PHONE_PORTRAIT);
  for (const toast of store.getState().toast.toasts) {
    store.dispatch(removeToast(toast.id));
  }

  // The store keeps a thunk's result only when its pending action came first.
  store.dispatch(fetchAccountInfo.pending("request-id"));
  store.dispatch(
    fetchAccountInfo.fulfilled({ email: ORIGINAL_EMAIL } as Account, "request-id"),
  );
});

async function expectToastsAfterGoogle(texts: string[]): Promise<void> {
  renderInBrowserRouter(
    [{ path: "/settings/account-binding", element: <AccountBinding /> }],
    { initialPath: GOOGLE_RESULT_PATH, store },
  );
  await waitFor(() =>
    expect(store.getState().toast.toasts.map((toast) => toast.text)).toEqual(texts),
  );
  expect(window.location.search).toBe("");
  expect(screen.getByText(ORIGINAL_EMAIL)).toBeInTheDocument();
}

async function expectBindingFailureAfterGoogle(): Promise<void> {
  await expectToastsAfterGoogle(["更換綁定的帳號失敗，請再試一次。"]);
}

test("[ACCT-R13.7] shows the binding failure when the backend cannot be reached", async () => {
  vi.mocked(Api.sendRequest).mockRejectedValue(
    new ConnectionError(new TypeError("Failed to fetch")),
  );
  await expectBindingFailureAfterGoogle();
});

test("[ACCT-R13.8] shows the binding failure when the backend answers 502 without a reason", async () => {
  vi.mocked(Api.sendRequest).mockRejectedValue(
    new ApiError({ message: undefined }, 502),
  );
  await expectBindingFailureAfterGoogle();
});

test("[ACCT-R11.2] shows the reason the backend gives when the Google account is bound to another account", async () => {
  const reason = "這個 Google 帳號已綁定其他 Taigu 帳號，請選擇其他帳號。";
  vi.mocked(Api.sendRequest).mockRejectedValue(new ApiError({ message: reason }, 409));
  await expectToastsAfterGoogle([reason]);
});

test("[ACCT-R13.10] shows that Taigu cannot be reached when starting the binding cannot reach the backend", async () => {
  const bindingPath = "/settings/account-binding";
  vi.mocked(Api.sendRequest).mockRejectedValue(
    new ConnectionError(new TypeError("Failed to fetch")),
  );
  renderInBrowserRouter([{ path: bindingPath, element: <AccountBinding /> }], {
    initialPath: bindingPath,
    store,
  });

  fireEvent.click(screen.getByRole("button", { name: "更換綁定的帳號" }));
  endRipples();
  fireEvent.click(await screen.findByRole("button", { name: "綁定 Google 帳號" }));
  endRipples();

  await waitFor(() =>
    expect(store.getState().toast.toasts.map((toast) => toast.text)).toEqual([
      "無法連上 Taigu，請確認網路連線後再試一次。",
    ]),
  );
  expect(window.location.pathname).toBe(bindingPath);
  expect(screen.getByText(ORIGINAL_EMAIL)).toBeInTheDocument();
});
