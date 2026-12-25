import { configureStore } from "@reduxjs/toolkit";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React, { useState } from "react";
import { Provider } from "react-redux";
import { useLocation } from "react-router-dom";
import { beforeEach, expect, test, vi } from "vitest";

import memoReducer, { fetchCompanyInfo } from "../../redux/slices/MemoSlice";
import toastReducer from "../../redux/slices/ToastSlice";
import { stubFetch } from "../../testing/fetch";
import { pressBack, TestRouter } from "../../testing/router";
import { DESKTOP, mockViewport, PHONE_PORTRAIT } from "../../testing/viewport";
import Api from "../../utils/api";
import StockMemoEditor from "./StockMemoEditor";

const user = userEvent.setup();

vi.mock("../../utils/api", () => ({ default: { sendRequest: vi.fn() } }));
const sendRequest = vi.mocked(Api.sendRequest);

let pathname = "";

function RouterCapture(): null {
  pathname = useLocation().pathname;
  return null;
}

function EditorOnStockPage({ savedNote }: { savedNote: string }): React.ReactElement {
  const [isOpen, setIsOpen] = useState(true);
  return (
    <>
      <RouterCapture />
      {isOpen ? (
        <StockMemoEditor
          sid="2330"
          defaultValue={savedNote}
          hideModal={() => setIsOpen(false)}
        />
      ) : (
        <p>編輯器已關閉</p>
      )}
    </>
  );
}

async function openEditor({
  savedNote,
  isNarrow = false,
}: {
  savedNote: string;
  isNarrow?: boolean;
}) {
  mockViewport(isNarrow ? PHONE_PORTRAIT : DESKTOP);
  const store = configureStore({ reducer: { memo: memoReducer, toast: toastReducer } });
  render(
    <Provider store={store}>
      <TestRouter initialEntries={["/market", "/market/2330"]} initialIndex={1}>
        <EditorOnStockPage savedNote={savedNote} />
      </TestRouter>
    </Provider>,
  );

  // The sheet and the modal push their history entry on the next task.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve));
  });
  return { store };
}

/** Opens the editor and sends its requests to a backend it cannot reach. */
async function openEditorWithoutBackend({ savedNote }: { savedNote: string }) {
  const { default: RealApi } =
    await vi.importActual<typeof import("../../utils/api")>("../../utils/api");
  stubFetch("network-error");
  sendRequest.mockImplementation(RealApi.sendRequest);
  const { store } = await openEditor({ savedNote });
  RealApi.connectStore(store.dispatch);
  return { store };
}

function getTextbox(): HTMLElement {
  return screen.getByRole("textbox");
}

function getBackdrop(): Element {
  const backdrop = Array.from(document.querySelectorAll('[data-state="open"]')).find(
    (element) => !element.hasAttribute("role"),
  );
  if (!backdrop) throw new Error("No open backdrop");
  return backdrop;
}

function isEditorOpen(): boolean {
  return screen.queryByText("編輯器已關閉") === null;
}

beforeEach(() => {
  sendRequest.mockReset();
  sendRequest.mockImplementation(async (_path, _method, body) => ({
    sid: "2330",
    ...JSON.parse(body as string),
  }));
});

test("[STOCK-R14.4] keeps the save button disabled while the note only gains spaces", async () => {
  await openEditor({ savedNote: "等法說會" });
  await user.click(getTextbox());
  await user.keyboard("{End} ");
  expect(getTextbox()).toHaveValue("等法說會 ");
  expect(screen.getByRole("button", { name: "儲存筆記" })).toBeDisabled();
});

test("[STOCK-R14.7] saves a note only once it has 4,096 characters or fewer", async () => {
  await openEditor({ savedNote: "" });
  await user.click(getTextbox());
  await user.paste("測".repeat(4097));

  expect(getTextbox()).toHaveAccessibleDescription(
    "筆記不能超過 4,096 個字，目前 4,097 個字",
  );
  expect(screen.getByRole("button", { name: "新增筆記" })).toBeDisabled();

  await user.keyboard("{Backspace}");
  expect(getTextbox()).toHaveAccessibleDescription("");
  await user.click(screen.getByRole("button", { name: "新增筆記" }));

  await waitFor(() => expect(isEditorOpen()).toBe(false));
  expect(sendRequest).toHaveBeenCalledWith(
    "stock-memo/2330",
    "post",
    JSON.stringify({ sid: "2330", note: "測".repeat(4096) }),
  );
});

test("[STOCK-R14.3] clears the note only after the user confirms", async () => {
  const { store } = await openEditor({ savedNote: "等法說會" });
  await user.clear(getTextbox());
  await user.click(screen.getByRole("button", { name: "儲存筆記" }));

  expect(await screen.findByRole("dialog", { name: "清空筆記？" })).toHaveTextContent(
    "儲存後，這檔股票的筆記會被清空。",
  );
  expect(sendRequest).not.toHaveBeenCalled();

  await user.click(screen.getByRole("button", { name: "清空筆記" }));
  await waitFor(() => expect(isEditorOpen()).toBe(false));
  expect(sendRequest).toHaveBeenCalledWith(
    "stock-memo/2330",
    "post",
    JSON.stringify({ sid: "2330", note: "" }),
  );
  expect(store.getState().toast.toasts.map((toast) => toast.text)).toEqual([
    "筆記已更新",
  ]);
});

test.each([
  ["narrow", true],
  ["wide", false],
])(
  "keeps the confirmation open while the note is being cleared (%s)",
  async (_layout, isNarrow) => {
    await openEditor({ savedNote: "等法說會", isNarrow });
    await user.clear(getTextbox());
    await user.click(screen.getByRole("button", { name: "儲存筆記" }));
    const dialog = await screen.findByRole("dialog", { name: "清空筆記？" });
    let answerSave = (): void => {};
    sendRequest.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerSave = () => resolve({ sid: "2330", note: "" });
        }),
    );

    await user.click(screen.getByRole("button", { name: "清空筆記" }));
    await user.click(screen.getByRole("button", { name: "取消" }));
    await user.keyboard("{Escape}");
    await pressBack();
    expect(dialog).toBeInTheDocument();

    answerSave();
    await waitFor(() => expect(isEditorOpen()).toBe(false));
  },
);

test("[STOCK-R14.5] keeps the note and the emptied editor when the user cancels clearing", async () => {
  await openEditor({ savedNote: "等法說會" });
  await user.clear(getTextbox());
  await user.click(screen.getByRole("button", { name: "儲存筆記" }));
  await user.click(await screen.findByRole("button", { name: "取消" }));

  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: "清空筆記？" }),
    ).not.toBeInTheDocument(),
  );
  expect(isEditorOpen()).toBe(true);
  expect(getTextbox()).toHaveValue("");
  expect(sendRequest).not.toHaveBeenCalled();
});

test.each([
  ["narrow", true],
  ["wide", false],
])("cancels clearing when the user goes Back (%s)", async (_layout, isNarrow) => {
  await openEditor({ savedNote: "等法說會", isNarrow });
  await user.clear(getTextbox());
  await user.click(screen.getByRole("button", { name: "儲存筆記" }));
  expect(await screen.findByRole("dialog", { name: "清空筆記？" })).toBeInTheDocument();

  await pressBack();

  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: "清空筆記？" }),
    ).not.toBeInTheDocument(),
  );
  expect(screen.queryByRole("dialog", { name: "捨棄變更？" })).not.toBeInTheDocument();
  expect(isEditorOpen()).toBe(true);
  expect(getTextbox()).toHaveValue("");
  expect(pathname).toBe("/market/2330");
  expect(sendRequest).not.toHaveBeenCalled();
});

test("[STOCK-R15.1] keeps the editor and the text when saving fails", async () => {
  const { store } = await openEditorWithoutBackend({ savedNote: "" });

  await user.type(getTextbox(), "等法說會");
  await user.click(screen.getByRole("button", { name: "新增筆記" }));

  await waitFor(() =>
    expect(store.getState().toast.toasts.map((toast) => toast.type)).toEqual(["error"]),
  );
  expect(isEditorOpen()).toBe(true);
  expect(getTextbox()).toHaveValue("等法說會");
});

test("[STOCK-R15.2] returns to the emptied editor when clearing the note fails", async () => {
  const { store } = await openEditorWithoutBackend({ savedNote: "等法說會" });
  await user.clear(getTextbox());
  await user.click(screen.getByRole("button", { name: "儲存筆記" }));
  await user.click(await screen.findByRole("button", { name: "清空筆記" }));

  await waitFor(() =>
    expect(store.getState().toast.toasts.map((toast) => toast.type)).toEqual(["error"]),
  );
  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: "清空筆記？" }),
    ).not.toBeInTheDocument(),
  );
  expect(isEditorOpen()).toBe(true);
  expect(getTextbox()).toHaveValue("");
});

test("shows the save button as busy only while it saves", async () => {
  const { store } = await openEditor({ savedNote: "" });
  await user.type(getTextbox(), "等法說會");
  const saveButton = screen.getByRole("button", { name: "新增筆記" });
  let answer = (_response: object): void => {};
  sendRequest.mockImplementation(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  act(() => void store.dispatch(fetchCompanyInfo("2330")));
  expect(saveButton).not.toHaveAttribute("aria-busy");
  await act(async () => answer({}));

  await user.click(saveButton);
  expect(saveButton).toHaveAttribute("aria-busy", "true");
  await act(async () => answer({ sid: "2330", note: "等法說會" }));
  await waitFor(() => expect(isEditorOpen()).toBe(false));
});

test("[STOCK-R17.1] closes without asking when nothing changed", async () => {
  await openEditor({ savedNote: "等法說會", isNarrow: true });
  await user.click(getBackdrop());
  await waitFor(() => expect(isEditorOpen()).toBe(false));
  expect(screen.queryByRole("dialog", { name: "捨棄變更？" })).not.toBeInTheDocument();
});

test("[STOCK-R17.2] asks before discarding a changed note when the user taps outside the sheet", async () => {
  await openEditor({ savedNote: "等法說會", isNarrow: true });
  await user.clear(getTextbox());
  await user.type(getTextbox(), "法說會後再加碼");

  await user.click(getBackdrop());

  expect(await screen.findByRole("dialog", { name: "捨棄變更？" })).toBeInTheDocument();
  expect(isEditorOpen()).toBe(true);

  await user.click(screen.getByRole("button", { name: "捨棄變更" }));
  await waitFor(() => expect(isEditorOpen()).toBe(false));
  expect(sendRequest).not.toHaveBeenCalled();
});

test.each([
  ["narrow", true],
  ["wide", false],
])(
  "[STOCK-R17.3] keeps editing after the user picks 繼續編輯 (%s)",
  async (_layout, isNarrow) => {
    await openEditor({ savedNote: "等法說會", isNarrow });
    await user.clear(getTextbox());
    await user.type(getTextbox(), "法說會後再加碼");
    await user.click(screen.getByRole("button", { name: "捨棄" }));
    await user.click(await screen.findByRole("button", { name: "繼續編輯" }));

    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "捨棄變更？" }),
      ).not.toBeInTheDocument(),
    );
    expect(isEditorOpen()).toBe(true);
    expect(getTextbox()).toHaveValue("法說會後再加碼");
  },
);

test("[STOCK-R17.4] asks again on every Back while the note has changes", async () => {
  await openEditor({ savedNote: "等法說會", isNarrow: true });
  await user.clear(getTextbox());
  await user.type(getTextbox(), "法說會後再加碼");

  await pressBack();
  expect(await screen.findByRole("dialog", { name: "捨棄變更？" })).toBeInTheDocument();
  expect(pathname).toBe("/market/2330");
  await user.click(screen.getByRole("button", { name: "繼續編輯" }));
  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: "捨棄變更？" }),
    ).not.toBeInTheDocument(),
  );

  // The sheet put its history entry back, so Back reaches it again.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve));
  });
  await pressBack();
  expect(await screen.findByRole("dialog", { name: "捨棄變更？" })).toBeInTheDocument();
  expect(pathname).toBe("/market/2330");
  expect(isEditorOpen()).toBe(true);

  // The confirmation hides the sheet from the accessibility tree while it is open.
  expect(screen.getByRole("textbox", { hidden: true })).toHaveValue("法說會後再加碼");
});

test("keeps editing when the user goes Back from 捨棄變更？", async () => {
  await openEditor({ savedNote: "等法說會", isNarrow: true });
  await user.clear(getTextbox());
  await user.type(getTextbox(), "法說會後再加碼");
  await user.click(screen.getByRole("button", { name: "捨棄" }));
  expect(await screen.findByRole("dialog", { name: "捨棄變更？" })).toBeInTheDocument();

  await pressBack();

  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: "捨棄變更？" }),
    ).not.toBeInTheDocument(),
  );
  expect(isEditorOpen()).toBe(true);
  expect(getTextbox()).toHaveValue("法說會後再加碼");
  expect(pathname).toBe("/market/2330");
});

/** Reading a saved note on a phone should not bring up the on-screen keyboard. */
test("leaves the text box unfocused when opening a saved note", async () => {
  await openEditor({ savedNote: "等法說會", isNarrow: true });
  expect(getTextbox()).not.toHaveFocus();
});

/** With no note yet, the user opened the editor to write one. */
test("focuses the text box when there is no note yet", async () => {
  await openEditor({ savedNote: "", isNarrow: true });
  expect(getTextbox()).toHaveFocus();
});
