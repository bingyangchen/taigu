// Routers for tests. Each is a data router like the app's, which `useBlocker` needs
// and `MemoryRouter` is not. `pressBack` and `getCurrentPath` act on the one rendered
// last.

import type { Store } from "@reduxjs/toolkit";
import { act, render } from "@testing-library/react";
import React, {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";
import { Provider } from "react-redux";
import {
  createBrowserRouter,
  createMemoryRouter,
  type DataRouter,
  type RouteObject,
  RouterProvider,
} from "react-router-dom";
import { onTestFinished } from "vitest";

/** Where a router keeps its entries, which decides how the Back button reaches it. */
type HistoryKind = "memory" | "browser";

const ChildrenContext = createContext<ReactNode>(null);
let current: { router: DataRouter; historyKind: HistoryKind } | null = null;

function RoutedChildren(): ReactNode {
  return useContext(ChildrenContext);
}

/**
 * Makes `pressBack` and `getCurrentPath` act on `router` until the test ends, and
 * then stops it, so it no longer follows the history of later tests.
 */
export function setCurrentRouter(router: DataRouter, historyKind: HistoryKind): void {
  const entry = { router, historyKind };
  current = entry;
  onTestFinished(() => {
    router.dispose();
    if (current === entry) current = null;
  });
}

/**
 * Puts `children` in a memory router, rendered on every path and following rerenders,
 * for a component that needs a router but not the app's pages. Opens on the last of
 * `initialEntries`; by default a page with one before it.
 */
export function TestRouter({
  children,
  initialEntries = ["/previous", "/"],
  initialIndex,
}: {
  children: ReactNode;
  initialEntries?: string[];
  initialIndex?: number;
}): React.ReactElement {
  const [router] = useState(() =>
    createMemoryRouter([{ path: "*", element: <RoutedChildren /> }], {
      initialEntries,
      initialIndex: initialIndex ?? initialEntries.length - 1,
    }),
  );
  useEffect(() => {
    const entry = { router, historyKind: "memory" as const };
    current = entry;
    return () => {
      if (current === entry) current = null;
    };
  }, [router]);
  return (
    <ChildrenContext.Provider value={children}>
      <RouterProvider router={router} />
    </ChildrenContext.Provider>
  );
}

/**
 * Renders `routes` in a router on the browser's own history, as the app's router is,
 * for code that reads `window.history.state.idx` or calls `history.go`, such as
 * `navigateBack` and `goBackInHistory`. A memory router leaves both untouched. It
 * opens at `initialPath` by replacing the current entry, so the entries that earlier
 * tests of the file pushed stay behind it, as earlier sites stay behind a tab's page.
 */
export function renderInBrowserRouter(
  routes: RouteObject[],
  { initialPath = "/", store }: { initialPath?: string; store: Store },
): DataRouter {
  // A null state, as on a page the tab has just loaded, so the router numbers the
  // entry 0.
  window.history.replaceState(null, "", initialPath);
  const router = createBrowserRouter(routes);
  setCurrentRouter(router, "browser");
  render(
    <Provider store={store}>
      <RouterProvider router={router} />
    </Provider>,
  );
  return router;
}

function getCurrent(): NonNullable<typeof current> {
  if (!current) throw new Error("Render a test router first");
  return current;
}

/**
 * The browser's Back button. The act is async because the router renders the update
 * in a transition, which a synchronous act leaves unrendered. On the browser's
 * history it resolves once the browser has moved to the entry, which it does a task
 * later.
 */
export async function pressBack(): Promise<void> {
  const { router, historyKind } = getCurrent();
  await act(async () => {
    if (historyKind === "memory") {
      await router.navigate(-1);
      return;
    }
    const moved = new Promise((resolve) =>
      window.addEventListener("popstate", resolve, { once: true }),
    );
    window.history.back();
    await moved;
  });
}

export function getCurrentPath(): string {
  return getCurrent().router.state.location.pathname;
}
