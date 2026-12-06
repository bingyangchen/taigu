import * as Icons from "../../icons";
import styles from "./ListRowSheetActions.module.scss";

interface Props {
  onClickEdit: () => void;
  onClickDelete: () => void;
}

/** The edit and delete actions in the bottom sheet that a long press on a list row opens. */
export default function ListRowSheetActions({ onClickEdit, onClickDelete }: Props) {
  return (
    <>
      <button type="button" className={styles.tab} onClick={onClickEdit}>
        <Icons.IconPencilSquare sideLength="18" />
        編輯
      </button>
      <button
        type="button"
        className={`${styles.tab} ${styles.dangerous}`}
        onClick={onClickDelete}
      >
        <Icons.IconTrash sideLength="18" />
        刪除
      </button>
    </>
  );
}
