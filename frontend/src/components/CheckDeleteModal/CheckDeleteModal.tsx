import { Modal } from "../../components";

interface Props {
  title: string;
  description: string;
  submitLabel: string;
  isWaiting: boolean;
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
  isWaiting,
  onCancel,
  onDelete,
  onDeleted,
}: Props) {
  const handleClickCheckDelete = async (): Promise<void> => {
    try {
      await onDelete();
    } catch {
      // The API layer reports a failed request with a toast, and the confirmation
      // stays open so the user can try again.
      return;
    }
    onDeleted();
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
        onClick: onCancel,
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
