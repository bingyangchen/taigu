import { ChangeEvent, memo, useState } from "react";

import { AutoResizeTextarea, BottomSheet, Button, Modal } from "../../components";
import { useAppDispatch } from "../../redux/hooks";
import { updateOrCreateMemo } from "../../redux/slices/MemoSlice";
import { pushToast } from "../../redux/slices/ToastSlice";
import { useIsNarrowLayout } from "../../utils/mediaQuery";
import { getLengthProblem } from "../../utils/text";
import DiscardChangesModal from "../DiscardChangesModal/DiscardChangesModal";
import styles from "./StockMemoEditor.module.scss";

const NOTE_MAX_LENGTH = 4096;

interface Props {
  sid: string;
  defaultValue: string;
  hideModal: () => void;
}

/** Keeps the on-screen keyboard down while the user reads a saved note. */
function focusDialogInsteadOfField(event: Event): void {
  event.preventDefault();
  if (event.target instanceof HTMLElement) event.target.focus({ preventScroll: true });
}

function StockMemoEditor({ sid, defaultValue, hideModal }: Props) {
  const dispatch = useAppDispatch();
  const isNarrowLayout = useIsNarrowLayout();
  const [initialSid] = useState(sid);
  const [value, setValue] = useState(defaultValue);
  const [confirmation, setConfirmation] = useState<"discard" | "clear" | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const savedNote = defaultValue.trim();
  const note = value.trim();
  const isDirty = note !== savedNote;
  const hasSavedNote = savedNote !== "";
  const noteProblem = getLengthProblem("筆記", note, NOTE_MAX_LENGTH);
  const canSubmit = !isSaving && isDirty && noteProblem === null;

  /** Returns whether the note was saved; on failure the request layer shows the error. */
  const save = async (): Promise<boolean> => {
    setIsSaving(true);
    const result = await dispatch(updateOrCreateMemo({ sid: initialSid, note }));
    setIsSaving(false);
    if (!updateOrCreateMemo.fulfilled.match(result)) return false;
    dispatch(pushToast({ type: "success", text: "筆記已更新" }));
    return true;
  };
  const handleClickSubmit = async (): Promise<void> => {
    if (!canSubmit) return;
    if (hasSavedNote && note === "") {
      setConfirmation("clear");
      return;
    }
    if (await save()) hideModal();
  };
  const confirmClear = async (): Promise<boolean> => {
    const isSaved = await save();

    // STOCK-R15 returns to the editor after a failed save.
    if (!isSaved) setConfirmation(null);
    return isSaved;
  };
  const requestClose = (): void => {
    if (isDirty) setConfirmation("discard");
    else hideModal();
  };

  const submitLabel = hasSavedNote ? "儲存筆記" : "新增筆記";
  const memoTextarea = (
    <AutoResizeTextarea
      value={value}
      onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setValue(e.target.value)}
      placeholder="還沒有筆記，可以記下你的觀察或交易想法。"
      error={noteProblem}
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
          disabled: isSaving,

          // Escape, a click outside and Back come here too. Closing while the note is
          // being cleared would look as if that had been cancelled.
          onClick: () => {
            if (!isSaving) setConfirmation(null);
          },
        }}
        submitButtonProps={{
          children: "清空筆記",
          variant: "dangerous",
          disabled: isSaving,
          waiting: isSaving,
          onClick: confirmClear,
        }}
        onSubmitted={hideModal}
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
                waiting={isSaving}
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
          waiting: isSaving,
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
