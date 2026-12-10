import { MouseEvent, MouseEventHandler } from "react";

import { Modal } from "../../components";

interface Props {
  hideModal: MouseEventHandler;
  onDelete: () => Promise<void>;
  isWaiting: boolean;
  title: string;
  description: string;
  submitLabel: string;
  nested?: boolean;
}

// The confirmation names only the kind of data and what deleting it changes, not the
// record's own fields: every delete entry sits in that record's editor, so the user
// has just seen the record, and its saved fields could differ from unsaved edits in
// the form. A delete entry outside the editor would need the record listed here again.
export default function CheckDeleteModal({
  hideModal,
  onDelete,
  isWaiting,
  title,
  description,
  submitLabel,
  nested,
}: Props) {
  const handleClickCheckDelete = async (e: MouseEvent): Promise<void> => {
    try {
      await onDelete();
    } catch {
      // The API layer reports a failed request with a toast, and the confirmation
      // stays open so the user can try again.
      return;
    }
    hideModal(e);
  };

  return (
    <Modal
      title={title}
      description={description}
      manageHistory={!nested}
      visualLayer={nested ? "nested" : "base"}
      discardButtonProps={{
        children: "取消",
        variant: "transparent",
        onClick: hideModal,
      }}
      submitButtonProps={{
        children: submitLabel,
        variant: "dangerous",
        disabled: isWaiting,
        waiting: isWaiting,
        onClick: handleClickCheckDelete,
      }}
      noX
    />
  );
}
