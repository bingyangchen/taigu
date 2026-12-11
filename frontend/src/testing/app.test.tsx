import { waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";

import Api from "../utils/api";
import { stubLoginState } from "./account";
import { renderApp } from "./app";
import { stubFetch } from "./fetch";
import { stubResizeObserver } from "./resizeObserver";
import { getCurrentPath } from "./router";
import { mockViewport, PHONE_PORTRAIT } from "./viewport";

test("a logged-out user is sent to the welcome page", async () => {
  mockViewport(PHONE_PORTRAIT);
  stubResizeObserver();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  stubLoginState(stubFetch(), null);
  renderApp("/settings");
  await waitFor(() => expect(getCurrentPath()).toBe("/welcome"));
});

// The logout above leaves a new session version, which the reset must accept as a
// newly opened tab does, or `Api` refuses every request of this test.
test("the next test's requests still reach the backend after a logout", async () => {
  const backend = stubFetch();
  backend.on("get", "market/company-names", { body: {} });
  await Api.sendRequest("market/company-names", "get");
  expect(backend.requestsTo("get", "market/company-names")).toHaveLength(1);
});
