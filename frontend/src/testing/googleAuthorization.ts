import type { FetchStub } from "./fetch";

/** The query string Google brings back to Taigu after the user agrees. */
export const GOOGLE_RESULT = "code=google-code&state=google-state";

/** Google's authorization page that the backend's authorization URL points to. */
export const AUTHORIZATION_URL =
  "https://accounts.google.com/o/oauth2/auth?state=google-state";

/** Answers the request for the authorization URL as the backend does. */
export function answerAuthorizationUrl(backend: FetchStub): void {
  backend.on("get", "account/authorization-url", {
    body: { authorization_url: AUTHORIZATION_URL },
  });
}
