import { configureStore } from "@reduxjs/toolkit";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Provider } from "react-redux";
import { useLocation } from "react-router-dom";
import { afterEach, expect, test, vi } from "vitest";

import toastReducer from "../../../redux/slices/ToastSlice";
import { pressBack, TestRouter } from "../../../testing/router";
import { IssueReportEditor } from "./IssueReport";

afterEach(() => {
  vi.unstubAllGlobals();
});

const user = userEvent.setup();

vi.mock("../../../utils/api", () => ({ default: { sendRequest: vi.fn() } }));

test("[ISSUE-R6.2] asks before Escape closes a report with content", async () => {
  const hideModal = vi.fn();
  render(
    <Provider store={configureStore({ reducer: { toast: toastReducer } })}>
      <TestRouter>
        <IssueReportEditor hideModal={hideModal} />
      </TestRouter>
    </Provider>,
  );
  await user.type(screen.getByRole("textbox"), "畫面一直轉圈");

  await user.keyboard("{Escape}");

  const confirmation = screen.getByRole("dialog", { name: "捨棄變更？" });
  await user.click(within(confirmation).getByRole("button", { name: "繼續編輯" }));

  expect(screen.queryByRole("dialog", { name: "捨棄變更？" })).not.toBeInTheDocument();
  expect(screen.getByRole("dialog", { name: "問題回報" })).toBeInTheDocument();
  expect(screen.getByRole("textbox")).toHaveValue("畫面一直轉圈");
  expect(hideModal).not.toHaveBeenCalled();
});

let currentPath = "";

function RouterCapture(): null {
  currentPath = useLocation().pathname;
  return null;
}

test("[ISSUE-R6.3] asks before Back closes a report with content", async () => {
  const hideModal = vi.fn();
  render(
    <Provider store={configureStore({ reducer: { toast: toastReducer } })}>
      <TestRouter initialEntries={["/settings"]}>
        <RouterCapture />
        <IssueReportEditor hideModal={hideModal} />
      </TestRouter>
    </Provider>,
  );
  await user.type(screen.getByRole("textbox"), "畫面一直轉圈");

  for (let attempt = 0; attempt < 2; attempt++) {
    await pressBack();
    const confirmation = await screen.findByRole("dialog", { name: "捨棄變更？" });
    await user.click(within(confirmation).getByRole("button", { name: "繼續編輯" }));

    expect(
      screen.queryByRole("dialog", { name: "捨棄變更？" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "問題回報" })).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("畫面一直轉圈");
  }
  expect(currentPath).toBe("/settings");
  expect(hideModal).not.toHaveBeenCalled();
});

test("[ISSUE-R5.5] keeps editing when the user goes Back from 捨棄變更？", async () => {
  // Back returns focus to the back button, whose tooltip measures itself.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  const hideModal = vi.fn();
  render(
    <Provider store={configureStore({ reducer: { toast: toastReducer } })}>
      <TestRouter initialEntries={["/settings", "/settings/issue-report"]}>
        <RouterCapture />
        <IssueReportEditor presentation="page" hideModal={hideModal} />
      </TestRouter>
    </Provider>,
  );
  await user.type(screen.getByRole("textbox"), "畫面一直轉圈");
  await user.click(screen.getByRole("button", { name: "回帳號與設定" }));
  expect(screen.getByRole("dialog", { name: "捨棄變更？" })).toBeInTheDocument();

  await pressBack();

  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: "捨棄變更？" }),
    ).not.toBeInTheDocument(),
  );
  expect(screen.getByRole("textbox")).toHaveValue("畫面一直轉圈");
  expect(currentPath).toBe("/settings/issue-report");
  expect(hideModal).not.toHaveBeenCalled();
});
