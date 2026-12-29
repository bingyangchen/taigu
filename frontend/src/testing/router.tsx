// Each router here is a data router like the app's, which `useBlocker` needs and
// `MemoryRouter` is not. `pressBack` and `getCurrentPath` act on the one rendered
// last.

/// <reference types="vitest/jsdom" />
/* global jsdom -- the jsdom instance that Vitest's jsdom environment exposes */
import { act, render } from "@testing-library/react";
import React, {
  createContext,
  type JSXElementConstructor,
  type ReactNode,
  startTransition,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
} from "react";
import { flushSync } from "react-dom";
import {
  createBrowserRouter,
  createMemoryRouter,
  type DataRouter,
  type Location,
  type RouteObject,
  RouterProvider,
} from "react-router-dom";
import { onTestFinished, vi } from "vitest";

type HistoryKind = "memory" | "browser";

const ChildrenContext = createContext<ReactNode>(null);
let current: { router: DataRouter; historyKind: HistoryKind } | null = null;
let shownPage: { router: DataRouter; unmount: () => void } | null = null;

const routerToShownLocation = new WeakMap<DataRouter, Location>();

function RoutedChildren(): ReactNode {
  return useContext(ChildrenContext);
}

/**
 * The router's own state is ahead of the page on the screen: `RouterProvider` renders a
 * move in a transition, after the state has changed, or at once if the move asks for
 * `flushSync`. This follows the router in the same way, so it changes with the page.
 */
function ShownLocationRecorder({ router }: { router: DataRouter }): null {
  const [location, setLocation] = useState(router.state.location);
  useLayoutEffect(
    () =>
      router.subscribe((state, { flushSync: isSync }) => {
        const follow = (): void => setLocation(state.location);
        if (isSync) flushSync(follow);
        else startTransition(follow);
      }),
    [router],
  );
  useLayoutEffect(() => {
    routerToShownLocation.set(router, location);
  }, [router, location]);
  return null;
}

function RouterPage({ router }: { router: DataRouter }): React.ReactElement {
  return (
    <>
      <RouterProvider router={router} />
      <ShownLocationRecorder router={router} />
    </>
  );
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
      <RouterPage router={router} />
    </ChildrenContext.Provider>
  );
}

export type PageWrapper = JSXElementConstructor<{ children: ReactNode }>;

/**
 * Drops the moves through the history that the browser has not made yet, as closing
 * a page does, so they do not move the page shown next: a modal that unmounts goes
 * back from its history entry, which jsdom makes a task or two later. jsdom has no
 * public way to cancel them.
 */
function cancelPendingHistoryMoves(): void {
  const { _sessionHistory: sessionHistory } = jsdom.window as unknown as {
    _sessionHistory?: { clearHistoryTraversalTasks?: () => void };
  };
  if (typeof sessionHistory?.clearHistoryTraversalTasks !== "function") {
    throw new Error(
      "This jsdom cannot cancel history moves; update testing/router.tsx",
    );
  }
  sessionHistory.clearHistoryTraversalTasks();
}

/** Unmounts the page that a browser router shows, and stops its router. */
export function closePage(): void {
  if (!shownPage) return;
  shownPage.unmount();
  shownPage.router.dispose();
  shownPage = null;
  cancelPendingHistoryMoves();
}

/**
 * Renders a browser router that the caller made, for a helper that makes it as the
 * app does (see `reloadApp`). It closes the page shown before, and `pressBack` and
 * `getCurrentPath` act on the new one. The router stops when the test ends.
 */
export function showBrowserRouter(
  router: DataRouter,
  { wrapper }: { wrapper?: PageWrapper } = {},
): DataRouter {
  closePage();
  const entry = { router, historyKind: "browser" as const };
  current = entry;
  const { unmount } = render(<RouterPage router={router} />, { wrapper });
  const page = { router, unmount };
  shownPage = page;

  // Testing Library's cleanup has unmounted the page by now.
  onTestFinished(() => {
    router.dispose();
    if (current === entry) current = null;
    if (shownPage === page) shownPage = null;
    cancelPendingHistoryMoves();
  });
  return router;
}

export function makeBrowserRouter(
  routes: RouteObject[],
  initialPath: string,
): DataRouter {
  closePage();
  // A null state, as on a page the tab has just loaded, so the router numbers the
  // entry 0.
  window.history.replaceState(null, "", initialPath);
  return createBrowserRouter(routes);
}

/**
 * Renders `routes` as the app renders its route table: in a router on the browser's
 * own history, so `window.location`, `window.history.state.idx` and `history.go`
 * behave as in the app (`Nav`, `navigateBack` and `goBackInHistory` read them). It
 * opens at `initialPath` by replacing the current entry, so the entries that earlier
 * tests of the file pushed stay behind it, as earlier sites stay behind a tab's page.
 * `wrapper` puts the page in a context, as RTL's `render` option does.
 *
 * Rendering again in the same test replaces the page: the earlier one unmounts and
 * its router stops. It is not a reload, since the store and every module's state
 * stay as they were. Every router stops when the test ends, so none follows the
 * history of later tests.
 *
 * Under a fake `setTimeout` the browser moves through its history only as the timers
 * advance.
 */
export function renderInBrowserRouter(
  routes: RouteObject[],
  { initialPath = "/", wrapper }: { initialPath?: string; wrapper?: PageWrapper } = {},
): DataRouter {
  return showBrowserRouter(makeBrowserRouter(routes, initialPath), { wrapper });
}

function getCurrent(): NonNullable<typeof current> {
  if (!current) throw new Error("Render a test router first");
  return current;
}

/**
 * The browser's Back button. The act is async because the router renders the update
 * in a transition, which a synchronous act leaves unrendered. On the browser's
 * history it resolves once the browser has moved to the entry, for which it advances
 * a fake `setTimeout`.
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
    // jsdom moves in `setTimeout`s, which stay real in a test that fakes only `Date`,
    // though `vi.isFakeTimers()` is true there. A fake `setTimeout` carries a `clock`.
    if (Object.hasOwn(setTimeout, "clock")) {
      // The move is a zero-delay timer that another one sets, due 1 ms after it.
      await vi.advanceTimersByTimeAsync(1);
      if (!hasMoved) throw new Error("The browser had no entry to go back to");
    }
    await moved;
  });
}

/** The location of the page on the screen, which changes once a move is rendered. */
export function getCurrentLocation(): Location {
  const location = routerToShownLocation.get(getCurrent().router);
  if (!location) throw new Error("The router has not shown a page yet");
  return location;
}

export function getCurrentPath(): string {
  return getCurrentLocation().pathname;
}
