import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React, { useState } from "react";
import {
  MemoryRouter,
  type NavigateFunction,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { expect, test, vi } from "vitest";

import { pressBack, TestRouter } from "../../testing/router";
import { requestCloseActiveModal } from "../../utils/modal";
import Modal from "./Modal";

const user = userEvent.setup();

// The components barrel loads the store, which this test does not need.
vi.mock("../../components", () => ({
  Button: (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props} />
  ),
  RoundButton: (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props} />
  ),
}));

let navigate: NavigateFunction = () => {};

function NavigateCapture(): null {
  navigate = useNavigate();
  return null;
}

function StackedModals(): React.ReactElement {
  const [isLowerOpen, setIsLowerOpen] = useState(true);
  const [isUpperOpen, setIsUpperOpen] = useState(false);
  return (
    <>
      <NavigateCapture />
      {isLowerOpen && (
        <Modal
          title="下層視窗"
          noFooter
          discardButtonProps={{ children: null, onClick: () => setIsLowerOpen(false) }}
        >
          <button type="button" onClick={() => setIsUpperOpen(true)}>
            開啟上層視窗
          </button>
        </Modal>
      )}
      {isUpperOpen && (
        <Modal
          title="上層視窗"
          noFooter
          visualLayer="nested"
          discardButtonProps={{ children: null, onClick: () => setIsUpperOpen(false) }}
        />
      )}
    </>
  );
}

async function openStackedModals(): Promise<void> {
  render(
    <MemoryRouter initialEntries={["/records"]}>
      <StackedModals />
    </MemoryRouter>,
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve));
  });
  await user.click(screen.getByRole("button", { name: "開啟上層視窗" }));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve));
  });
}

test("Back closes only the modal on top of another modal", async () => {
  await openStackedModals();
  act(() => navigate(-1));
  await waitFor(() => expect(screen.queryByText("上層視窗")).not.toBeInTheDocument());
  expect(screen.getByText("下層視窗")).toBeInTheDocument();
  act(() => navigate(-1));
  await waitFor(() => expect(screen.queryByText("下層視窗")).not.toBeInTheDocument());
});

/**
 * Picking 「繼續編輯」 in a dialog over the modal closes that dialog before Radix,
 * which on touch waits for the click after a tap, decides whether the tap was outside
 * the modal. Taking it as outside would run the modal's discard button.
 */
test("stays open after a tap on a dialog that the tap closed", async () => {
  render(
    <MemoryRouter initialEntries={["/records"]}>
      <StackedModals />
    </MemoryRouter>,
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve));
  });
  const buttonOfClosedDialog = document.createElement("button");
  document.body.append(buttonOfClosedDialog);
  fireEvent.pointerDown(buttonOfClosedDialog, { pointerType: "touch" });
  buttonOfClosedDialog.remove();
  fireEvent.click(document);

  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve));
  });
  expect(screen.getByText("下層視窗")).toBeInTheDocument();
});

test("closing every modal reports the history entries they leave", async () => {
  await openStackedModals();
  act(() => navigate(-1));
  await waitFor(() => expect(screen.queryByText("上層視窗")).not.toBeInTheDocument());
  let historyEntryCount = 0;
  await act(async () => {
    historyEntryCount = await requestCloseActiveModal("navigation");
  });
  expect(historyEntryCount).toBe(1);
});

function ModalOpenedByButton(): React.ReactElement {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setIsOpen(true)}>
        開啟視窗
      </button>
      {isOpen && (
        <Modal
          title="視窗"
          noFooter
          discardButtonProps={{ children: null, onClick: () => setIsOpen(false) }}
        >
          {/* Takes focus before Radix's own open handling, like the issue report. */}
          <textarea aria-label="內容" autoFocus />
        </Modal>
      )}
    </>
  );
}

/**
 * A keyboard user who closes a dialog continues from where they opened it, instead of
 * from the top of the page (ui-guidelines.md).
 */
test("returns focus to the element that opened it when it closes", async () => {
  render(
    <MemoryRouter initialEntries={["/records"]}>
      <ModalOpenedByButton />
    </MemoryRouter>,
  );
  const opener = screen.getByRole("button", { name: "開啟視窗" });
  await user.click(opener);
  expect(await screen.findByRole("dialog", { name: "視窗" })).toBeInTheDocument();

  await user.keyboard("{Escape}");

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(opener).toHaveFocus();
});

function PageWithConfirmation({
  onSubmit,
  onDiscard,
  isDiscardDisabled,
}: {
  onSubmit?: () => unknown;
  onDiscard?: () => void;
  isDiscardDisabled?: boolean;
}): React.ReactElement {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  return (
    <>
      <p>{pathname}</p>
      <Modal
        title="捨棄變更？"
        manageHistory={false}
        visualLayer="nested"
        discardButtonProps={{
          children: "繼續編輯",
          disabled: isDiscardDisabled,
          onClick: onDiscard,
        }}
        submitButtonProps={{ children: "捨棄變更", onClick: onSubmit }}
        onSubmitted={() => navigate(-1)}
      />
    </>
  );
}

/**
 * A confirmation without a history entry of its own turns Back into its discard
 * button, but 「捨棄變更」 on an editor page leaves by going back itself.
 */
test("goes back itself once its submit succeeds", async () => {
  render(
    <TestRouter initialEntries={["/records", "/records/new"]}>
      <PageWithConfirmation />
    </TestRouter>,
  );
  await user.click(screen.getByRole("button", { name: "捨棄變更" }));
  await waitFor(() => expect(screen.getByText("/records")).toBeInTheDocument());
});

test("answers Back with its discard button while it submits and after that fails", async () => {
  const onDiscard = vi.fn();
  let failSubmit = (): void => {};
  render(
    <TestRouter initialEntries={["/records", "/records/new"]}>
      <PageWithConfirmation
        onDiscard={onDiscard}
        onSubmit={() =>
          new Promise((resolve) => {
            failSubmit = () => resolve(false);
          })
        }
      />
    </TestRouter>,
  );
  await user.click(screen.getByRole("button", { name: "捨棄變更" }));

  await pressBack();
  expect(onDiscard).toHaveBeenCalledTimes(1);

  await act(async () => failSubmit());
  await pressBack();
  expect(onDiscard).toHaveBeenCalledTimes(2);
  expect(screen.getByText("/records/new")).toBeInTheDocument();
});

test("cannot be cancelled in any way while its discard button is disabled", async () => {
  const onDiscard = vi.fn();
  const renderPage = (isDiscardDisabled: boolean): React.ReactElement => (
    <TestRouter initialEntries={["/records", "/records/new"]}>
      <PageWithConfirmation
        onDiscard={onDiscard}
        isDiscardDisabled={isDiscardDisabled}
      />
    </TestRouter>
  );
  const { rerender } = render(renderPage(true));

  await user.keyboard("{Escape}");
  await user.click(screen.getByRole("button", { name: "關閉" }));
  await pressBack();
  expect(onDiscard).not.toHaveBeenCalled();
  expect(screen.getByText("/records/new")).toBeInTheDocument();

  rerender(renderPage(false));
  await user.keyboard("{Escape}");
  expect(onDiscard).toHaveBeenCalledTimes(1);
});
