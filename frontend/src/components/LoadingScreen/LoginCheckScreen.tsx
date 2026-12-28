import { useSyncExternalStore } from "react";
import { Outlet, useLoaderData, useNavigation } from "react-router-dom";

import {
  addLoginCheckScreenListener,
  getLoginCheckScreenState,
  type requireLogin,
  retryLoginCheck,
} from "../../utils/loginCheck";
import LoadingScreen from "./LoadingScreen";

function useLoginCheckScreenState() {
  return useSyncExternalStore(addLoginCheckScreenListener, getLoginCheckScreenState);
}

export default function LoginCheckScreen() {
  const { status, isRetrying } = useLoginCheckScreenState();
  return (
    <LoadingScreen
      problem={
        status === "loading"
          ? undefined
          : { kind: status, isRetrying, onRetry: retryLoginCheck }
      }
    />
  );
}

/**
 * The layout around every page. When the user moves from a page that needs no login to
 * one that does, it shows the login check's loading screen, which React Router would
 * otherwise leave out, keeping the old page on screen until the check ends. The page
 * drawn on first load shows it as its `HydrateFallback`.
 */
export function LoginCheckLayout() {
  const navigation = useNavigation();
  const { isChecking } = useLoginCheckScreenState();
  return (
    <>
      <Outlet />
      {navigation.state === "loading" && isChecking && <LoginCheckScreen />}
    </>
  );
}

export function LoggedInLayout() {
  const { isReloading } = useLoaderData<typeof requireLogin>();

  // The pages' code may not be downloaded when the page is going to reload.
  return isReloading ? <LoadingScreen /> : <Outlet />;
}
