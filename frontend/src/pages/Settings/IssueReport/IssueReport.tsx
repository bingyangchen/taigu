import React, { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import AutoResizeTextarea from "../../../components/AutoResizeTextarea/AutoResizeTextarea";
import type { Props as ButtonProps } from "../../../components/Button/Button";
import DiscardChangesModal from "../../../components/DiscardChangesModal/DiscardChangesModal";
import FormPageShell from "../../../components/FormPageShell/FormPageShell";
import Modal from "../../../components/Modal/Modal";
import { useAppDispatch } from "../../../redux/hooks";
import { pushToast } from "../../../redux/slices/ToastSlice";
import Api from "../../../utils/api";
import { returnToSettings } from "../../../utils/router";
import { getLengthProblem } from "../../../utils/text";
import Util from "../../../utils/util";
import styles from "./IssueReport.module.scss";

const BODY_MAX_LENGTH = 5000;

interface IssueReportEditorProps {
  hideModal: () => void;
  presentation?: "modal" | "page";
}

export function IssueReportEditor({
  hideModal,
  presentation = "modal",
}: IssueReportEditorProps): React.ReactElement {
  const dispatch = useAppDispatch();
  const [body, setBody] = useState("");
  const [isWaiting, setIsWaiting] = useState(false);
  const [isConfirmingDiscard, setIsConfirmingDiscard] = useState(false);

  const trimmedBody = body.trim();
  const isDirty = trimmedBody !== "";
  const bodyProblem = getLengthProblem("內容", trimmedBody, BODY_MAX_LENGTH);
  const canSubmit = !isWaiting && isDirty && bodyProblem === null;

  const discardButtonProps: ButtonProps = {
    children: "取消",
    variant: "transparent",
    onClick: hideModal,
  };
  const submitButtonProps: ButtonProps = {
    children: "送出",
    variant: "primary_fill",
    disabled: !canSubmit,
    waiting: isWaiting,
    onClick: handleClickSubmit,
  };
  const form = (
    <div className={styles.form}>
      <AutoResizeTextarea
        value={body}
        onChange={(event) => setBody((event.target as HTMLTextAreaElement).value)}
        placeholder="請描述你遇到的問題或建議。"
        error={bodyProblem}
        autoFocus
      />
    </div>
  );

  async function handleClickSubmit(): Promise<void> {
    if (!canSubmit) return;
    setIsWaiting(true);
    try {
      await Api.sendRequest(
        "issue-reports",
        "post",
        JSON.stringify({ body: trimmedBody, platform: Util.platform }),
        { isUserAction: true },
      );
    } catch {
      // The API layer reports a failed request with a toast, and the editor keeps the
      // text so the user can send it again.
      return;
    } finally {
      setIsWaiting(false);
    }
    dispatch(pushToast({ type: "success", text: "問題回報已送出，感謝你的回饋。" }));
    hideModal();
  }

  if (presentation === "page") {
    return (
      <FormPageShell
        title="問題回報"
        backHint="回帳號與設定"
        onBack={hideModal}
        isDirty={isDirty}
        submitButtonProps={submitButtonProps}
      >
        {form}
      </FormPageShell>
    );
  }

  // The cancel button, Escape and Back all run the discard button (ISSUE-R6).
  const requestClose = (): void => {
    if (isDirty) setIsConfirmingDiscard(true);
    else hideModal();
  };
  return (
    <>
      <Modal
        title="問題回報"
        discardButtonProps={{ ...discardButtonProps, onClick: requestClose }}
        submitButtonProps={submitButtonProps}
        layout="compact"
        noX
        silentBackground
        onCloseByApp={hideModal}
      >
        {form}
      </Modal>
      {isConfirmingDiscard && (
        <DiscardChangesModal
          onKeepEditing={() => setIsConfirmingDiscard(false)}
          onDiscard={hideModal}
        />
      )}
    </>
  );
}

export default function IssueReport(): React.ReactElement {
  const location = useLocation();
  const navigate = useNavigate();

  return (
    <IssueReportEditor
      presentation="page"
      hideModal={() => returnToSettings({ location, navigate })}
    />
  );
}
