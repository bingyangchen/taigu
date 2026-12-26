import BottomSheet from "../../../components/BottomSheet/BottomSheet";
import Modal from "../../../components/Modal/Modal";
import type { MaterialFact } from "../../../types";
import { formatTaiwanDateTime } from "../../../utils/date";
import { useIsNarrowLayout } from "../../../utils/mediaQuery";
import styles from "./MaterialFactDialog.module.scss";

interface Props {
  fact: MaterialFact;
  onClose: () => void;
}

export default function MaterialFactDialog({ fact, onClose }: Props) {
  const isNarrowLayout = useIsNarrowLayout();
  const content = (
    <div className={`${styles.main} ${isNarrowLayout ? styles.mobile : ""}`}>
      <div className={styles.title}>{fact.title}</div>
      <div className={styles.date_time}>
        {formatTaiwanDateTime(fact.date_time, { withSeconds: true })}
      </div>
      <div className={styles.description}>
        {fact.description.split("\n").map((line, index) => (
          <div key={index}>{line}</div>
        ))}
      </div>
    </div>
  );
  return isNarrowLayout ? (
    <BottomSheet onClickBackground={onClose} canMaximize>
      {content}
    </BottomSheet>
  ) : (
    <Modal
      title="重大消息"
      discardButtonProps={{
        // noFooter hides the button, so only onClick matters: the modal runs it
        // when it is closed.
        children: "",
        variant: "transparent",
        onClick: onClose,
      }}
      layout="auto"
      noFooter
    >
      {content}
    </Modal>
  );
}
