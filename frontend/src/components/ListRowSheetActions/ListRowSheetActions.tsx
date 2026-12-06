import * as Icons from "../../icons";
import styles from "./ListRowSheetActions.module.scss";

interface Props {
  onClickEdit: () => void;
  onClickDelete: () => void;
}

export default function ListRowSheetActions({ onClickEdit, onClickDelete }: Props) {
  return (
    <>
      <button type="button" className={styles.action_button} onClick={onClickEdit}>
        <Icons.IconPencilSquare sideLength="18" />
        編輯
      </button>
      <button
        type="button"
        className={`${styles.action_button} ${styles.dangerous}`}
        onClick={onClickDelete}
      >
        <Icons.IconTrash sideLength="18" />
        刪除
      </button>
    </>
  );
}
