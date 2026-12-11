import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DataRouter } from "react-router-dom";
import { beforeEach, expect, test, vi } from "vitest";

import Overview from "../../pages/Settings/Overview/Overview";
import { store } from "../../redux/store";
import { endRipples } from "../../testing/animation";
import { pressBack, renderInBrowserRouter } from "../../testing/router";
import { mockViewport, PHONE_PORTRAIT } from "../../testing/viewport";
import HeaderForSettings from "./HeaderForSettings";

vi.mock("../../utils/api", () => ({
  ApiError: class extends Error {},
  default: { sendRequest: vi.fn() },
}));

const user = userEvent.setup();

function renderSettings(initialPath = "/"): DataRouter {
  return renderInBrowserRouter(
    [
      { path: "/", element: <p>儀表板</p> },
      { path: "/settings", element: <Overview /> },
      { path: "/settings/data-controls", element: <HeaderForSettings /> },
    ],
    { initialPath, store },
  );
}

beforeEach(() => {
  mockViewport(PHONE_PORTRAIT);
});

test("Back on the settings page leaves it after returning from a subpage", async () => {
  // The user went to settings from the dashboard, so Back on the settings page has
  // to return there rather than show the settings page again.
  const router = renderSettings();
  await act(() => router.navigate("/settings"));
  await user.click(screen.getByRole("button", { name: "資料控制" }));
  endRipples();

  await user.click(await screen.findByRole("button", { name: "回帳號與設定" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/settings"));

  await pressBack();
  expect(router.state.location.pathname).toBe("/");
});

test("a subpage opened directly returns to the settings page in its place", async () => {
  const router = renderSettings("/settings/data-controls");
  const historyLength = window.history.length;

  await user.click(screen.getByRole("button", { name: "回帳號與設定" }));

  expect(router.state.location.pathname).toBe("/settings");
  expect(window.history.length).toBe(historyLength);
});
