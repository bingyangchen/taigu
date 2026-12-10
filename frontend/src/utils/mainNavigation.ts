import type { Location, NavigationType } from "react-router-dom";

import Env from "./env";
import { UI_STATE_HASHES } from "./router";

export const mainTabNavigationState = { restoreMainTab: true } as const;

const mainTabPaths = new Set(["/", "/market", "/records", "/plans", "/settings"]);

const dashboardSubpagePaths = [
  `${Env.frontendRootPath}handling-fee`,
  `${Env.frontendRootPath}earning-analysis`,
  `${Env.frontendRootPath}market-index`,
];

function withoutTrailingSlash(pathname: string): string {
  return pathname.replace(/\/+$/u, "") || "/";
}

/** Whether the navigation highlights the tab of `tabPath` while `pathname` is open. */
export function isMainTabActive(pathname: string, tabPath: string): boolean {
  if (tabPath === Env.frontendRootPath) {
    return pathname === tabPath || dashboardSubpagePaths.includes(pathname);
  }
  return pathname === tabPath || pathname.startsWith(`${tabPath}/`);
}

/**
 * What the tab of `tabPath` tells screen readers while `pathname` is open: `"page"` on
 * the tab's own page, even with a query or a hash, and `"true"` on one of its subpages.
 */
export function getMainTabAriaCurrent(
  pathname: string,
  tabPath: string,
): "page" | "true" | undefined {
  if (!isMainTabActive(pathname, tabPath)) return undefined;
  return withoutTrailingSlash(pathname) === tabPath ? "page" : "true";
}

export function getMainTabPath(
  location: Pick<Location, "pathname" | "search" | "hash">,
): string | undefined {
  const { pathname, search, hash } = location;
  if (search || (hash && !UI_STATE_HASHES.includes(hash))) return undefined;
  const tabPath = withoutTrailingSlash(pathname);
  return mainTabPaths.has(tabPath) ? tabPath : undefined;
}

export function isSameUrlHistoryTraversal(
  previous: Location,
  current: Location,
  navigationType: NavigationType,
): boolean {
  return (
    navigationType === "POP" &&
    previous.key !== current.key &&
    previous.pathname === current.pathname &&
    previous.search === current.search &&
    !previous.hash &&
    !current.hash
  );
}
