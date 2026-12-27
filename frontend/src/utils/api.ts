import { openPlanUpsell } from "../redux/slices/PlanUpsellSlice";
import { pushToast } from "../redux/slices/ToastSlice";
import type { AppDispatch } from "../redux/store";
import LocalDatabase from "../storage/localDatabase";
import type { PlanQuotaResource } from "../types";
import {
  handleRejectedRequest,
  holdReloadDuring,
  recordAcceptedRequest,
  waitForReloadDecision,
} from "./appUpdate";
import Env from "./env";
import { announceSave } from "./latestRead";
import { requestCloseActiveModal } from "./modal";
import Nav from "./nav";
import { clearRecentSids, getRecentSids } from "./recentStocks";
import { clearReturnUrl } from "./returnUrl";
import {
  clearServiceWorkerAccountData,
  ServiceWorkerReplyError,
} from "./serviceWorkerAccountData";
import {
  acceptCurrentSession,
  ACCOUNT_DATA_CLEARED,
  assertCurrentSession,
  getDocumentSessionVersion,
  getSessionVersion,
  SESSION_CLEANUP_KEY,
  SESSION_VERSION_KEY,
  SessionChangedError,
  withAccountDataLock,
  withSessionLock,
} from "./session";

type ApiErrorPayload = {
  code?: string;
  resource?: PlanQuotaResource;
  message?: string;
};

// Raise it by one with every change that would break the frontend that is already
// deployed. See 「不相容的 API 修改」 in docs/specs/architecture/deployment.md.
const API_VERSION = 1;

const FRONTEND_TOO_OLD_CODE = "FRONTEND_TOO_OLD";

const CSRF_FAILED_MESSAGE = "無法完成操作，請重新整理後再試一次。";

export class ApiError extends Error {
  public readonly code?: string;
  public readonly resource?: PlanQuotaResource;
  public readonly status?: number;

  /** The reason the backend wrote for the user, or null when the response has none. */
  public readonly reason: string | null;

  public constructor(payload: ApiErrorPayload, status?: number) {
    super(payload.message ?? "Unknown error occurred");
    this.name = "ApiError";

    // An empty message gives the user no reason either.
    this.reason = payload.message ? payload.message : null;
    this.code = payload.code;
    this.resource = payload.resource;
    this.status = status;
  }
}

// A string, not the class's own name, which the production build minifies.
export const CONNECTION_ERROR_NAME = "ConnectionError";

/**
 * A request that ended without a response, such as when the backend's domain does not
 * resolve or the connection is refused (ACCT-R18's 「連不上後端」). It extends
 * `TypeError`, which is what `fetch` rejects with, so callers that check for that
 * still match.
 */
export class ConnectionError extends TypeError {
  public constructor(cause: TypeError) {
    super(cause.message, { cause });
    this.name = CONNECTION_ERROR_NAME;
  }
}

interface RequestOptions {
  silentOnFailure?: boolean;
  redirectOnNotFound?: boolean;
  redirectOnUnauthorized?: boolean;

  /**
   * Whether the user waits for this request to know if what they did is done, such as
   * saving or exporting, and not reading data to show (UPDATE-R4). The page does not
   * reload into a newer version meanwhile, nor when the backend rejects the request.
   */
  isUserAction?: boolean;
}

/**
 * Whether the backend rejected the request because the frontend is too old (UPDATE-R3).
 * It also takes the error of a thunk's `unwrap()`, a plain object that keeps only the
 * code and the message.
 */
function isFrontendTooOldError(error: unknown): error is { message: string } {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === FRONTEND_TOO_OLD_CODE
  );
}

/**
 * Picks the message for a user action that failed, on a page with a message of its own
 * for it: `pageFailureMessage`, unless the frontend is too old (UPDATE-R4).
 */
export function getActionFailureMessage(
  error: unknown,
  pageFailureMessage: string,
): string {
  return isFrontendTooOldError(error) ? error.message : pageFailureMessage;
}

async function fetchOrThrowConnectionError(
  input: string,
  init: RequestInit,
): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch (error) {
    if (error instanceof TypeError) throw new ConnectionError(error);
    throw error;
  }
}

export default class Api {
  // The store imports the slices, which import this module, so the store's dispatch
  // is handed over at startup instead of imported.
  private static storeDispatch: AppDispatch | null = null;
  private static safeMethods = ["get", "head", "options"];
  private static refreshRequest: Promise<boolean> | null = null;
  private static cleanupRequest: Promise<void> | null = null;

  public static connectStore(dispatch: AppDispatch): void {
    Api.storeDispatch = dispatch;
  }

  private static get dispatch(): AppDispatch {
    if (!Api.storeDispatch) throw new Error("Api.connectStore() has not been called");
    return Api.storeDispatch;
  }

  public static async clearAccountData({
    preserveReturnUrl = false,
    onlyIfPending = false,
  }: { preserveReturnUrl?: boolean; onlyIfPending?: boolean } = {}): Promise<void> {
    if (Api.cleanupRequest === null) {
      Api.cleanupRequest = withAccountDataLock(async () => {
        const isPending = localStorage.getItem(SESSION_CLEANUP_KEY) !== null;
        if (onlyIfPending && !isPending) return;
        if (!isPending) {
          localStorage.setItem(SESSION_CLEANUP_KEY, "1");
          localStorage.setItem(SESSION_VERSION_KEY, crypto.randomUUID());
        }
        acceptCurrentSession();
        await Api.clearLocalAccountData(preserveReturnUrl);
        localStorage.removeItem(SESSION_CLEANUP_KEY);
      }).finally(() => {
        Api.cleanupRequest = null;
      });
    }
    await Api.cleanupRequest;
  }

  public static clearAccountMemory(preserveReturnUrl = false): void {
    LocalDatabase.invalidateAccount();
    Api.dispatch({ type: ACCOUNT_DATA_CLEARED });
    if (!preserveReturnUrl) clearReturnUrl();
  }

  private static async clearLocalAccountData(
    preserveReturnUrl: boolean,
  ): Promise<void> {
    Api.clearAccountMemory(preserveReturnUrl);
    clearRecentSids();
    localStorage.removeItem("accountId");
    try {
      await clearServiceWorkerAccountData();
    } finally {
      await LocalDatabase.clearAll();
    }
  }

  public static get hasCsrfToken(): boolean {
    return Api.getCookie("csrftoken") !== null;
  }

  private static getCookie(name: string): string | null {
    const cookies = document.cookie.split(";").map((cookie) => cookie.trim());
    for (const cookie of cookies) {
      if (cookie.startsWith(name + "=")) {
        return decodeURIComponent(cookie.substring(name.length + 1));
      }
    }
    return null;
  }

  /**
   * Silent failures suppress toasts and upsells, but confirmed login expiry still
   * clears account data and redirects. A disabled 404 redirect throws instead. A
   * disabled login redirect resolves `undefined` once account data is cleared.
   *
   * A write must say whether it is the user's action, since most are and the user
   * would lose what they filled in if one was forgotten.
   */
  public static async sendRequest(
    endpoint: string,
    method: "get",
    requestBody?: undefined,
    options?: RequestOptions, // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ): Promise<any>;
  public static async sendRequest(
    endpoint: string,
    method: "post" | "put" | "delete",
    requestBody: URLSearchParams | string | undefined,
    options: RequestOptions & { isUserAction: boolean }, // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ): Promise<any>;
  public static async sendRequest(
    endpoint: string,
    method: "get" | "post" | "put" | "delete",
    requestBody?: URLSearchParams | string,
    {
      silentOnFailure = false,
      redirectOnNotFound = true,
      redirectOnUnauthorized = true,
      isUserAction = false,
    }: RequestOptions = {},
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ): Promise<any> {
    if (method === "post" && requestBody === undefined) {
      throw Error("requestBody is needed in POST request");
    }
    let sessionVersion = getDocumentSessionVersion();
    const sessionEndpoint = endpoint.replace(/\/$/, "");
    const needsLock = [
      "account/change-binding",
      "account/logout",
      "account/google-login",
    ].includes(sessionEndpoint);
    const operation = async () => {
      assertCurrentSession(sessionVersion);
      if (localStorage.getItem(SESSION_CLEANUP_KEY)) {
        await Api.clearAccountData({
          preserveReturnUrl: Nav.isAtLoginPage,
          onlyIfPending: true,
        });
        sessionVersion = getDocumentSessionVersion();
      }
      const recovery = { attempted: false };
      let response = await Api.fetchWithCsrf(
        endpoint,
        method,
        requestBody,
        recovery,
        sessionVersion,
      );
      assertCurrentSession(sessionVersion);
      if (response.status === 401 && !Api.isSessionEndpoint(endpoint)) {
        if (await Api.refreshAccessToken(needsLock)) {
          assertCurrentSession(sessionVersion);
          response = await Api.fetchWithCsrf(
            endpoint,
            method,
            requestBody,
            recovery,
            sessionVersion,
          );
        }
      }
      assertCurrentSession(sessionVersion);
      const result = await Api.handleResponse(
        response,
        redirectOnNotFound,
        redirectOnUnauthorized,
      );
      if (result !== undefined) assertCurrentSession(sessionVersion);
      if (!Api.safeMethods.includes(method)) announceSave(sessionEndpoint);
      if (sessionEndpoint === "account/me" && result?.id) {
        localStorage.setItem("accountId", result.id);
      }
      if (sessionEndpoint === "account/logout") await Api.clearAccountData();
      if (sessionEndpoint === "account/google-login") {
        await Api.clearAccountData({ preserveReturnUrl: true });
      }
      return result;
    };
    const send = async () => {
      try {
        return needsLock ? await withSessionLock(operation) : await operation();
      } catch (error) {
        if (isFrontendTooOldError(error)) {
          const isReloading = await handleRejectedRequest({ isUserAction });
          if (isReloading) await waitForReloadDecision();
        }
        if (
          (method !== "get" || error instanceof ServiceWorkerReplyError) &&
          !silentOnFailure &&
          !(error instanceof SessionChangedError)
        ) {
          if (Api.isQuotaExceededError(error)) {
            await requestCloseActiveModal("quotaExceeded");
            Api.dispatch(
              openPlanUpsell({ resource: error.resource, message: error.message }),
            );
          } else {
            Api.dispatch(
              pushToast({
                type: "error",
                text:
                  error instanceof Error ? error.message : "Error when sending request",
              }),
            );
          }
        }
        throw error;
      }
    };
    return isUserAction ? await holdReloadDuring(send) : await send();
  }

  /**
   * Every request to the backend goes through here: it carries the API version, waits
   * while the page may be about to reload, and throws an `ApiError` that
   * `isFrontendTooOldError` recognizes when the backend rejects the frontend.
   */
  private static async fetchBackend(
    endpoint: string,
    init: RequestInit,
    sessionVersion: string,
  ): Promise<Response> {
    await waitForReloadDecision();
    assertCurrentSession(sessionVersion);
    const headers = new Headers(init.headers);
    headers.set("Accept", `application/json; version=${API_VERSION}`);
    const response = await fetchOrThrowConnectionError(`${Env.backendUrl}${endpoint}`, {
      ...init,
      headers,
      credentials: "include",
    });
    await waitForReloadDecision();
    if (response.status === 406) {
      const error = await response
        .clone()
        .json()
        .catch(() => null);
      if (isFrontendTooOldError(error)) throw new ApiError(error, response.status);
    }

    // Any other status may come from the reverse proxy, which checks no API version.
    if (response.ok || response.status === 401) recordAcceptedRequest();
    return response;
  }

  private static async fetchWithCsrf(
    endpoint: string,
    method: string,
    requestBody: URLSearchParams | string | undefined,
    recovery: { attempted: boolean },
    sessionVersion: string,
  ): Promise<Response> {
    const headers = new Headers();
    if (typeof requestBody === "string") {
      headers.set("Content-Type", "application/json");
    }
    if (!Api.safeMethods.includes(method)) {
      const csrfToken = Api.getCookie("csrftoken");
      if (csrfToken) headers.set("X-CSRFToken", csrfToken);
    }
    const response = await Api.fetchBackend(
      endpoint,
      { method, headers, body: requestBody },
      sessionVersion,
    );
    if (response.status === 403 && !recovery.attempted) {
      const error = await response
        .clone()
        .json()
        .catch(() => null);
      if (error?.code === "CSRF_TOKEN_RECOVERABLE") {
        recovery.attempted = true;
        try {
          const csrfResponse = await Api.fetchBackend(
            "account/csrf-token",
            { cache: "no-store" },
            sessionVersion,
          );
          if (!csrfResponse.ok) throw new Error(CSRF_FAILED_MESSAGE);
        } catch (error) {
          if (isFrontendTooOldError(error) || error instanceof SessionChangedError) {
            throw error;
          }
          throw new ApiError({ message: CSRF_FAILED_MESSAGE }, 403);
        }
        return await Api.fetchWithCsrf(
          endpoint,
          method,
          requestBody,
          recovery,
          sessionVersion,
        );
      }
    }
    return response;
  }

  private static isQuotaExceededError(
    error: unknown,
  ): error is ApiError & { resource: PlanQuotaResource } {
    return (
      error instanceof ApiError && error.code === "QUOTA_EXCEEDED" && !!error.resource
    );
  }

  private static isSessionEndpoint(endpoint: string): boolean {
    return ["account/refresh-token", "account/logout", "account/google-login"].includes(
      endpoint.replace(/\/$/, ""),
    );
  }

  private static async refreshAccessToken(alreadyLocked: boolean): Promise<boolean> {
    if (alreadyLocked) return await Api.sendRefreshRequest();
    if (Api.refreshRequest === null) {
      const version = getSessionVersion();
      Api.refreshRequest = holdReloadDuring(() =>
        withSessionLock(async () => {
          assertCurrentSession(version);
          return await Api.sendRefreshRequest();
        }),
      ).finally(() => {
        Api.refreshRequest = null;
      });
    }
    return await Api.refreshRequest;
  }

  private static async sendRefreshRequest(): Promise<boolean> {
    const version = getDocumentSessionVersion();

    // A previous 401 can predate another tab's refresh or binding cookie update.
    const current = await Api.fetchBackend(
      "account/me?check_session=1",
      { cache: "no-store" },
      version,
    );
    if (current.ok) return true;
    if (current.status !== 401) throw await Api.makeRefreshError(current);
    const response = await Api.fetchWithCsrf(
      "account/refresh-token",
      "post",
      new URLSearchParams(),
      { attempted: false },
      version,
    );
    if (response.status === 401) return false;
    if (!response.ok) throw await Api.makeRefreshError(response);
    return true;
  }

  private static async makeRefreshError(response: Response): Promise<ApiError> {
    const error =
      response.status === 429 ? await response.json().catch(() => null) : null;
    return new ApiError(
      { message: error?.message ?? CSRF_FAILED_MESSAGE },
      response.status,
    );
  }

  private static async handleResponse(
    response: Response,
    redirectOnNotFound: boolean,
    redirectOnUnauthorized: boolean,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ): Promise<any> {
    if (response.status === 404 && redirectOnNotFound) Nav.goTo404Page();
    else if (response.status === 401) {
      if (Nav.isAtLoginPage) {
        if (
          localStorage.getItem("accountId") ||
          getRecentSids().length > 0 ||
          (await LocalDatabase.hasAccountData())
        ) {
          await Api.clearAccountData();
        }
        return undefined;
      }
      if (!redirectOnUnauthorized) {
        await Api.clearAccountData();
        return undefined;
      }
      const from = window.location.pathname + window.location.search;
      await Api.clearAccountData();
      Nav.goToWelcomePage(from);
      throw new SessionChangedError("Account session ended");
    } else if (!response.ok) {
      const error = await response.json().catch(() => null);
      throw new ApiError(
        response.status === 403
          ? { ...error, message: CSRF_FAILED_MESSAGE }
          : (error ?? {}),
        response.status,
      );
    } else return await response.json();
  }
}
