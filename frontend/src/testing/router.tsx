// For tests: a memory router like the app's, a data router, which `useBlocker` needs
// and `MemoryRouter` is not. Children render on every path and follow rerenders.

import { act } from "@testing-library/react";
import React, {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";

const ChildrenContext = createContext<ReactNode>(null);
let currentRouter: ReturnType<typeof createMemoryRouter> | null = null;

function RoutedChildren(): ReactNode {
  return useContext(ChildrenContext);
}

/** Opens on the last of `initialEntries`; by default a page with one before it. */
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
    currentRouter = router;
    return () => {
      currentRouter = null;
    };
  }, [router]);
  return (
    <ChildrenContext.Provider value={children}>
      <RouterProvider router={router} />
    </ChildrenContext.Provider>
  );
}

/**
 * The browser's Back button. The act is async because the router renders the update
 * in a transition, which a synchronous act leaves unrendered.
 */
export async function pressBack(): Promise<void> {
  if (!currentRouter) throw new Error("Render a TestRouter first");
  const router = currentRouter;
  await act(async () => {
    await router.navigate(-1);
  });
}

/** The path the TestRouter is on. */
export function getCurrentPath(): string {
  if (!currentRouter) throw new Error("Render a TestRouter first");
  return currentRouter.state.location.pathname;
}
