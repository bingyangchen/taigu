import { ChangeEvent, memo, useState } from "react";

import { AutoResizeTextarea, BottomSheet, Button, Modal } from "../../components";
import { useAppDispatch, useAppSelector } from "../../redux/hooks";
import { updateOrCreateMemo } from "../../redux/slices/MemoSlice";
import { pushToast } from "../../redux/slices/ToastSlice";
import { useIsNarrowLayout } from "../../utils/mediaQuery";
import DiscardChangesModal from "../DiscardChangesModal/DiscardChangesModal";
import styles from "./StockMemoEditor.module.scss";

interface Props {
  sid: string;
  defaultValue: string;
  hideModal: () => void;
}

/**
 * Opening a saved note shows it without focusing the text box, so reading it does
 * not bring up the on-screen keyboard; the dialog itself takes focus instead.
 */
function focusDialogInsteadOfField(event: Event): void {
  event.preventDefault();
  if (event.target instanceof HTMLElement) event.target.focus({ preventScroll: true });
}

function StockMemoEditor({ sid, defaultValue, hideModal }: Props) {
  const isWaiting = useAppSelector((state) => state.memo.isWaiting);
  const dispatch = useAppDispatch();
  const isNarrowLayout = useIsNarrowLayout();
  const [initialSid] = useState(sid);
  const [value, setValue] = useState(defaultValue);
  const [confirmation, setConfirmation] = useState<"discard" | "clear" | null>(null);
  const savedNote = defaultValue.trim();
  const note = value.trim();
  const isDirty = note !== savedNote; // STOCK-R17
  const hasSavedNote = savedNote !== "";
  const canSubmit = !isWaiting && isDirty;

  /** Returns whether the note was saved; on failure the request layer shows the error. */
  const save = async (): Promise<boolean> => {
    const result = await dispatch(updateOrCreateMemo({ sid: initialSid, note }));
    if (!updateOrCreateMemo.fulfilled.match(result)) return false;
    dispatch(pushToast({ type: "success", text: "筆記已更新" }));
    hideModal();
    return true;
  };
  const handleClickSubmit = async (): Promise<void> => {
    if (!canSubmit) return;
    if (hasSavedNote && note === "") {
      setConfirmation("clear");
      return;
    }
    await save();
  };
  const confirmClear = async (): Promise<void> => {
    // STOCK-R15 returns to the editor after a failed save.
    if (!(await save())) setConfirmation(null);
  };
  const requestClose = (): void => {
    // Back while 「清空筆記？」 is open cancels it, as Escape does (STOCK-R14).
    if (confirmation === "clear") setConfirmation(null);
    else if (isDirty) setConfirmation("discard");
    else hideModal();
  };

  const submitLabel = hasSavedNote ? "儲存筆記" : "新增筆記";
  const memoTextarea = (
    <AutoResizeTextarea
      value={value}
      onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setValue(e.target.value)}
      placeholder="還沒有筆記，可以記下你的觀察或交易想法。"
    />
  );
  const onOpenAutoFocus = hasSavedNote ? focusDialogInsteadOfField : undefined;

  const confirmationModal =
    confirmation === "discard" ? (
      <DiscardChangesModal
        onKeepEditing={() => setConfirmation(null)}
        onDiscard={hideModal}
      />
    ) : confirmation === "clear" ? (
      <Modal
        title="清空筆記？"
        description="儲存後，這檔股票的筆記會被清空。"
        discardButtonProps={{
          children: "取消",
          variant: "transparent",
          onClick: () => setConfirmation(null),
        }}
        submitButtonProps={{
          children: "清空筆記",
          variant: "dangerous",
          disabled: isWaiting,
          waiting: isWaiting,
          onClick: confirmClear,
        }}
        noX
        visualLayer="nested"
        manageHistory={false}
      />
    ) : null;

  if (isNarrowLayout) {
    return (
      <>
        <BottomSheet
          title="筆記"
          onClickBackground={hideModal}
          onBlockedClose={isDirty ? requestClose : undefined}
          onOpenAutoFocus={onOpenAutoFocus}
          canMaximize
        >
          <div className={styles.sheet_content}>
            <div className={styles.sheet_header}>
              <h2>筆記</h2>
            </div>
            <div className={styles.sheet_body}>{memoTextarea}</div>
            <div className={styles.sheet_footer}>
              <Button variant="transparent" size="action" onClick={requestClose}>
                捨棄
              </Button>
              <Button
                variant="primary_fill"
                size="action"
                disabled={!canSubmit}
                waiting={isWaiting}
                onClick={handleClickSubmit}
              >
                {submitLabel}
              </Button>
            </div>
          </div>
        </BottomSheet>
        {confirmationModal}
      </>
    );
  }

  return (
    <>
      <Modal
        title="筆記"
        discardButtonProps={{
          children: "捨棄",
          variant: "transparent",
          onClick: requestClose,
        }}
        submitButtonProps={{
          children: submitLabel,
          variant: "primary",
          disabled: !canSubmit,
          waiting: isWaiting,
          onClick: handleClickSubmit,
        }}
        layout="compact"
        noX
        silentBackground
        onOpenAutoFocus={onOpenAutoFocus}
        onCloseByApp={hideModal}
      >
        {memoTextarea}
      </Modal>
      {confirmationModal}
    </>
  );
}

export default memo(StockMemoEditor);
