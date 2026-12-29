import { act, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";

import { getCurrentPath, pressBack, renderInBrowserRouter } from "./router";

// A test that waits for a path goes on to check the page of that path.
test("the current path changes only once its page is on the screen", async () => {
  const router = renderInBrowserRouter([
    { path: "/", element: <p>首頁</p> },
    { path: "/next", element: <p>下一頁</p> },
  ]);
  const shownAsRouterMoves: { path: string; isOldPageShown: boolean }[] = [];
  router.subscribe(() =>
    shownAsRouterMoves.push({
      path: getCurrentPath(),
      isOldPageShown: screen.queryByText("首頁") !== null,
    }),
  );

  await act(() => router.navigate("/next"));

  expect(shownAsRouterMoves).toEqual([{ path: "/", isOldPageShown: true }]);
  expect(getCurrentPath()).toBe("/next");
  expect(screen.getByText("下一頁")).toBeInTheDocument();
});

test("the browser's Back works in a test that fakes only the date", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const router = renderInBrowserRouter([{ path: "*", element: null }]);
  await act(() => router.navigate("/next"));

  await pressBack();

  expect(getCurrentPath()).toBe("/");
});
