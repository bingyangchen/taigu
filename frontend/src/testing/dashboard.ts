import { screen } from "@testing-library/react";
import { expect } from "vitest";

import type { Account } from "../types";
import { stubLoginState, TEST_ACCOUNT } from "./account";
import { type FetchStub, stubFetch } from "./fetch";
import { stubMainStartup, waitForMainStartup } from "./mainStartup";
import { getCurrentPath } from "./router";

/**
 * Stubs a backend where `account` is logged in, or no one is for null, and the
 * account has no data yet, so the dashboard opens empty.
 */
export function stubEmptyAccount(account: Account | null = TEST_ACCOUNT): FetchStub {
  const backend = stubFetch();
  stubLoginState(backend, account);
  stubMainStartup(backend);
  return backend;
}

/** Waits until the dashboard of a `stubEmptyAccount` account shows and has loaded. */
export async function waitForEmptyDashboard(backend: FetchStub): Promise<void> {
  expect(await screen.findByText("年化報酬率")).toBeInTheDocument();
  expect(getCurrentPath()).toBe("/");
  await waitForMainStartup(backend);
}
