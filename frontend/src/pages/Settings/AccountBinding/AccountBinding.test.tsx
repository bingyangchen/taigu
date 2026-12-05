import { render, screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { expect, test, vi } from "vitest";

import { fetchAccountInfo } from "../../../redux/slices/AccountSlice";
import { store } from "../../../redux/store";
import { mockViewport, PHONE_PORTRAIT } from "../../../testing/viewport";
import type { Account } from "../../../types";
import Api, { ConnectionError } from "../../../utils/api";
import AccountBinding from "./AccountBinding";

vi.mock("../../../utils/api", () => ({
  ApiError: class extends Error {},
  ConnectionError: class extends TypeError {},
  UNKNOWN_API_ERROR_MESSAGE: "Unknown error occurred",
  default: { sendRequest: vi.fn() },
}));

const GOOGLE_RESULT_PATH =
  "/settings/account-binding?code=google-code&state=google-state";
const ORIGINAL_EMAIL = "original@example.com";

test("[ACCT-R13.7] shows the binding failure when the backend cannot be reached", async () => {
  mockViewport(PHONE_PORTRAIT);
  vi.mocked(Api.sendRequest).mockRejectedValue(
    new ConnectionError(new TypeError("Failed to fetch")),
  );
  // The store keeps a thunk's result only when its pending action came first.
  store.dispatch(fetchAccountInfo.pending("request-id"));
  store.dispatch(
    fetchAccountInfo.fulfilled({ email: ORIGINAL_EMAIL } as Account, "request-id"),
  );
  window.history.replaceState({}, "", GOOGLE_RESULT_PATH);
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
    expect(store.getState().toast.toasts.map((toast) => toast.text)).toContain(
      "更換綁定的帳號失敗，請再試一次。",
    ),
  );
  expect(window.location.search).toBe("");
  expect(screen.getByText(ORIGINAL_EMAIL)).toBeInTheDocument();
});
