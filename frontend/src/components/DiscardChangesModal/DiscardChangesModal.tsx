import React from "react";

import Modal from "../Modal/Modal";

interface Props {
  onKeepEditing: () => void;
  onDiscard: () => void;
}

export default function DiscardChangesModal({
  onKeepEditing,
  onDiscard,
}: Props): React.ReactElement {
  return (
    <Modal
      title="捨棄變更？"
      description="離開後，尚未送出的內容不會被儲存。"
      discardButtonProps={{
        children: "繼續編輯",
        variant: "transparent",
        onClick: onKeepEditing,
      }}
      submitButtonProps={{ children: "捨棄變更", variant: "dangerous" }}
      onSubmitted={onDiscard}
      noX
      visualLayer="nested"
      manageHistory={false}
    />
  );
}
