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
  // PERF-R2: an account with no trade records gets the onboarding.
  expect(
    await screen.findByRole("heading", { name: "記下你的第一筆交易" }),
  ).toBeInTheDocument();
  expect(getCurrentPath()).toBe("/");
  await waitForMainStartup(appStore);
}
