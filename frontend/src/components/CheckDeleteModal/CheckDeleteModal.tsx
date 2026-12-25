import { useState } from "react";

import { Modal } from "../../components";

interface Props {
  title: string;
  description: string;
  submitLabel: string;
  onCancel: () => void;
  onDelete: () => Promise<unknown>;

  /** Called once `onDelete` succeeds, to close the editor the record was open in. */
  onDeleted: () => void;
}

// Every delete entry sits in the record's editor, so the confirmation opens over the
// editor and names only the kind of data and what deleting it changes, not the record's
// own fields: the user has just seen the record, and its saved fields could differ from
// unsaved edits in the form. A delete entry outside the editor would need the record
// listed here again.
export default function CheckDeleteModal({
  title,
  description,
  submitLabel,
  onCancel,
  onDelete,
  onDeleted,
}: Props) {
  const [isDeleting, setIsDeleting] = useState(false);

  // Once deleted, the buttons stay disabled: the confirmation stays on screen until the
  // editor has closed, and a second request would be for a record that is gone.
  const handleClickCheckDelete = async (): Promise<boolean> => {
    setIsDeleting(true);
    try {
      await onDelete();
    } catch {
      // The API layer reports a failed request with a toast, and the confirmation
      // stays open so the user can try again.
      setIsDeleting(false);
      return false;
    }
    return true;
  };

  return (
    <Modal
      title={title}
      description={description}
      manageHistory={false}
      visualLayer="nested"
      discardButtonProps={{
        children: "取消",
        variant: "transparent",

        // Closing while the record is being deleted would look as if that had been
        // cancelled.
        disabled: isDeleting,
        onClick: onCancel,
      }}
      submitButtonProps={{
        children: submitLabel,
        variant: "dangerous",
        disabled: isDeleting,
        waiting: isDeleting,
        onClick: handleClickCheckDelete,
      }}
      onSubmitted={onDeleted}
      noX
    />
  );
}
