import { screen } from "@testing-library/react";
import { expect } from "vitest";

import { type AppStore, store } from "../redux/store";
import { waitForMainStartup } from "./mainStartup";
import { getCurrentPath } from "./router";

/**
 * Waits until the dashboard of an account with no data, as `stubAppBackend` answers
 * for it, shows and has loaded. After `reloadApp`, pass the store it returns.
 */
export async function waitForEmptyDashboard(appStore: AppStore = store): Promise<void> {
  expect(await screen.findByText("年化報酬率")).toBeInTheDocument();
  expect(getCurrentPath()).toBe("/");
  await waitForMainStartup(appStore);
}
