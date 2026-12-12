import { expect, test } from "vitest";

import Env from "../utils/env";
import { STANDARD_ACCOUNT, stubLoginState, TEST_ACCOUNT } from "./account";
import { stubFetch } from "./fetch";

const send = (method: string, endpoint: string): Promise<Response> =>
  fetch(`${Env.backendUrl}${endpoint}`, { method });

// Write requests carry the cookie as the CSRF header, and `openSession` waits for
// `account/me` only when the cookie is missing.
test("a logged-in browser holds the csrftoken cookie", () => {
  stubLoginState(stubFetch(), TEST_ACCOUNT);
  expect(document.cookie).toBe("csrftoken=test-csrf-token");
});

// The test above leaves the cookie, which must not log this test's page in.
test("the cookie is gone once the test that set it ends", () => {
  expect(document.cookie).toBe("");
});

// A test that logs the user out midway must not keep the answers of the login.
test("a logout replaces the cookie and every answer of the login", async () => {
  const backend = stubFetch();
  stubLoginState(backend, STANDARD_ACCOUNT);
  stubLoginState(backend, null);

  expect(document.cookie).toBe("");
  for (const [method, endpoint] of [
    ["get", "account/me"],
    ["get", "account/me?check_session=1"],
    ["post", "account/refresh-token"],
    ["post", "account/open-session"],
  ]) {
    expect((await send(method, endpoint)).status).toBe(401);
  }
});
