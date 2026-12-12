import type { FetchStub } from "./fetch";

/** The query string Google brings back to Taigu after the user agrees. */
export const GOOGLE_RESULT = "code=google-code&state=google-state";

export const AUTHORIZATION_URL =
  "https://accounts.google.com/o/oauth2/auth?state=google-state";

export function answerAuthorizationUrl(backend: FetchStub): void {
  backend.on("get", "account/authorization-url", {
    body: { authorization_url: AUTHORIZATION_URL },
  });
}
