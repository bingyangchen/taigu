import { useLayoutEffect, useState } from "react";

import Api, { ConnectionError, getActionFailureMessage } from "./api";
import { SessionChangedError } from "./session";

/**
 * Picks the message for an authorization that fails to start, which leaves the user
 * on the page that started it (ACCT-R13). Returns null when the account session
 * changed during the request, which shows no message, like other requests.
 */
export function getStartGoogleAuthorizationErrorMessage(
  error: unknown,
  pageFailureMessage: string,
): string | null {
  if (error instanceof SessionChangedError) return null;
  return error instanceof ConnectionError
    ? "無法連上 Taigu，請確認網路連線後再試一次。"
    : getActionFailureMessage(error, pageFailureMessage);
}

/**
 * Sends the browser to Google to sign in, and reports whether it is waiting for the
 * authorization URL. Google sends the browser back to `redirectPath` with a `code`.
 */
export function useGoogleAuthorization(redirectPath: string) {
  const [isRequestingAuthorizationUrl, setIsRequestingAuthorizationUrl] =
    useState(false);

  useLayoutEffect(() => {
    const handlePageShow = (event: PageTransitionEvent): void => {
      // Going back from Google may restore the page as it was left, still waiting.
      if (event.persisted) setIsRequestingAuthorizationUrl(false);
    };
    window.addEventListener("pageshow", handlePageShow);
    return () => window.removeEventListener("pageshow", handlePageShow);
  }, []);

  const startGoogleAuthorization = async (): Promise<void> => {
    setIsRequestingAuthorizationUrl(true);
    let response;
    try {
      response = await Api.sendRequest(
        `account/authorization-url?redirect_uri=${window.location.origin}${redirectPath}`,
        "get",
        undefined,
        { isUserAction: true },
      );
    } catch (error) {
      setIsRequestingAuthorizationUrl(false);
      throw error;
    }
    window.location = response.authorization_url;
  };

  return { isRequestingAuthorizationUrl, startGoogleAuthorization };
}

export function makeGoogleCodeRequestBody(
  searchParams: URLSearchParams,
  redirectPath: string,
): URLSearchParams {
  const requestBody = new URLSearchParams();
  requestBody.append("code", searchParams.get("code") as string);
  requestBody.append("state", searchParams.get("state") ?? "");
  requestBody.append("redirect_uri", `${window.location.origin}${redirectPath}`);
  return requestBody;
}
