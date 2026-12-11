import type { Location, NavigateFunction } from "react-router-dom";

import Env from "./env";

export const settingsPagePath = "settings";
export const adminPagePath = "admin";

export const settingsSubpageNavigationState = { fromSettings: true } as const;

// The hash of the history entry a modal, the speed dial, or a bottom sheet pushes while
// it is open, so that Back closes it.
export const MODAL_HASH = "##";
export const SPEED_DIAL_HASH = "#@";
export const BOTTOM_SHEET_HASH = "#!";
export const UI_STATE_HASHES = [MODAL_HASH, SPEED_DIAL_HASH, BOTTOM_SHEET_HASH];

/**
 * UI state resets on load, so its history marker goes before the router reads the
 * URL, such as the modal's hash a reload keeps after Back from ECPay's payment page
 * (macOS Chrome, version not recorded). Other hashes stay.
 */
export function dropUiStateHash(): void {
  const { hash, pathname, search } = window.location;
  if (UI_STATE_HASHES.includes(hash)) {
    window.history.replaceState(window.history.state, "", `${pathname}${search}`);
  }
}

type RouterHooks = { location: Location; navigate: NavigateFunction };

export function navigateBack(
  { location, navigate }: RouterHooks,
  fallbackPath: string,
): void {
  const index = window.history.state?.idx;

  // Replacing a deep link creates a key but keeps the router at its initial index.
  if (location.key === "default" || !Number.isInteger(index) || index <= 0) {
    navigate(fallbackPath, { replace: true });
    return;
  }
  navigate(-1);
}

/**
 * Leaves a settings subpage for the settings page. A subpage the settings page
 * opened goes back to that history entry, because replacing the subpage with a new
 * settings entry would leave two in a row, and Back on the settings page would land
 * on the same page.
 */
export function returnToSettings({ location, navigate }: RouterHooks): void {
  const settingsPath = `${Env.frontendRootPath}${settingsPagePath}`;
  if (location.state?.fromSettings === true) {
    navigateBack({ location, navigate }, settingsPath);
  } else {
    navigate(settingsPath, { replace: true });
  }
}
