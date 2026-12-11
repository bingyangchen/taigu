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
import { onTestFinished, vi } from "vitest";

/** Where a router keeps its entries, which decides how the Back button reaches it. */
type HistoryKind = "memory" | "browser";

// jsdom moves through the history in a task or two, so more ticks mean no move.
const MAX_BACK_TICKS = 10;

const ChildrenContext = createContext<ReactNode>(null);
let current: { router: DataRouter; historyKind: HistoryKind } | null = null;
let shownPage: { router: DataRouter; unmount: () => void } | null = null;

function RoutedChildren(): ReactNode {
  return useContext(ChildrenContext);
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
 * Renders `routes` as the app renders its route table: in a router on the browser's
 * own history, so `window.location`, `window.history.state.idx` and `history.go`
 * behave as in the app (`Nav`, `navigateBack` and `goBackInHistory` read them). It
 * opens at `initialPath` by replacing the current entry, so the entries that earlier
 * tests of the file pushed stay behind it, as earlier sites stay behind a tab's page.
 * Rendering again in the same test replaces the page: the earlier one unmounts and
 * its router stops. It is not a reload, since the store and every module's state
 * stay as they were. Every router stops when the test ends, so none follows the
 * history of later tests.
 *
 * Under fake timers the browser moves through its history only as the timers advance.
 */
export function renderInBrowserRouter(
  routes: RouteObject[],
  { initialPath = "/", store }: { initialPath?: string; store?: Store } = {},
): DataRouter {
  if (shownPage) {
    shownPage.unmount();
    shownPage.router.dispose();
  }

  // A null state, as on a page the tab has just loaded, so the router numbers the
  // entry 0.
  window.history.replaceState(null, "", initialPath);
  const router = createBrowserRouter(routes);
  const entry = { router, historyKind: "browser" as const };
  current = entry;
  const routerElement = <RouterProvider router={router} />;
  const { unmount } = render(
    store ? <Provider store={store}>{routerElement}</Provider> : routerElement,
  );
  const page = { router, unmount };
  shownPage = page;
  onTestFinished(() => {
    router.dispose();
    if (current === entry) current = null;
    if (shownPage === page) shownPage = null;
  });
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
 * later; under fake timers it advances them by a millisecond at a time until then.
 */
export async function pressBack(): Promise<void> {
  const { router, historyKind } = getCurrent();
  await act(async () => {
    if (historyKind === "memory") {
      await router.navigate(-1);
      return;
    }
    let hasMoved = false;
    const moved = new Promise<void>((resolve) =>
      window.addEventListener(
        "popstate",
        () => {
          hasMoved = true;
          resolve();
        },
        { once: true },
      ),
    );
    window.history.back();
    if (vi.isFakeTimers()) {
      for (let tick = 0; !hasMoved; tick++) {
        if (tick === MAX_BACK_TICKS)
          throw new Error("The browser had no entry to go back to");
        await vi.advanceTimersByTimeAsync(1);
      }
    }
    await moved;
  });
}

export function getCurrentPath(): string {
  return getCurrent().router.state.location.pathname;
}
