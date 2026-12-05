import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, expect, test, vi } from "vitest";

import { fetchAccountInfo } from "../../../redux/slices/AccountSlice";
import { removeToast } from "../../../redux/slices/ToastSlice";
import { store } from "../../../redux/store";
import { mockViewport, PHONE_PORTRAIT } from "../../../testing/viewport";
import type { Account } from "../../../types";
import Api, { ApiError, ConnectionError } from "../../../utils/api";
import AccountBinding from "./AccountBinding";

vi.mock("../../../utils/api", () => ({
  // Like the real ApiError, a payload without a message gets the unknown message.
  ApiError: class extends Error {
    constructor(payload: { message?: string }) {
      super(payload.message ?? "Unknown error occurred");
    }
  },
  ConnectionError: class extends TypeError {},
  UNKNOWN_API_ERROR_MESSAGE: "Unknown error occurred",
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
  window.history.replaceState({}, "", GOOGLE_RESULT_PATH);
});

async function expectBindingFailureAfterGoogle(): Promise<void> {
  const router = createMemoryRouter(
    [{ path: "/settings/account-binding", element: <AccountBinding /> }],
    { initialEntries: [GOOGLE_RESULT_PATH] },
  );
  render(
    <Provider store={store}>
      <RouterProvider router={router} />
    </Provider>,
  );

  await waitFor(() =>
    expect(store.getState().toast.toasts.map((toast) => toast.text)).toEqual([
      "更換綁定的帳號失敗，請再試一次。",
    ]),
  );
  expect(window.location.search).toBe("");
  expect(screen.getByText(ORIGINAL_EMAIL)).toBeInTheDocument();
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

test("[ACCT-R13.10] shows that Taigu cannot be reached when starting the binding cannot reach the backend", async () => {
  const bindingPath = "/settings/account-binding";
  window.history.replaceState({}, "", bindingPath);
  vi.mocked(Api.sendRequest).mockRejectedValue(
    new ConnectionError(new TypeError("Failed to fetch")),
  );
  const router = createMemoryRouter(
    [{ path: bindingPath, element: <AccountBinding /> }],
    { initialEntries: [bindingPath] },
  );
  render(
    <Provider store={store}>
      <RouterProvider router={router} />
    </Provider>,
  );

  // BeautifulRow takes clicks on the mask in front of its content.
  const rowContent = screen.getByText("更換綁定的帳號");
  const rowMask = rowContent.parentElement?.parentElement?.firstElementChild;
  if (!rowMask) throw new Error("The row has no mask to click.");
  fireEvent.click(rowMask);
  fireEvent.click(await screen.findByText("綁定 Google 帳號"));

  await waitFor(() =>
    expect(store.getState().toast.toasts.map((toast) => toast.text)).toEqual([
      "無法連上 Taigu，請確認網路連線後再試一次。",
    ]),
  );
  expect(window.location.pathname).toBe(bindingPath);
  expect(screen.getByText(ORIGINAL_EMAIL)).toBeInTheDocument();
});
