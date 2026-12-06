import { MouseEvent, MouseEventHandler } from "react";

import * as Icons from "../../icons";
import styles from "./ListRowActionBar.module.scss";

interface Props {
  onClickEdit: MouseEventHandler;
  onClickDelete: MouseEventHandler;
}

/** The list row's edit and delete actions, shown in the bottom sheet that a long press opens. */
export default function ListRowActionBar({ onClickEdit, onClickDelete }: Props) {
  const handleClickEdit = (e: MouseEvent): void => {
    e.stopPropagation();
    onClickEdit(e);
  };
  const handleClickDelete = (e: MouseEvent): void => {
    e.stopPropagation();
    onClickDelete(e);
  };

  return (
    <>
      <button type="button" className={styles.tab} onClick={handleClickEdit}>
        <Icons.IconPencilSquare sideLength="18" />
        編輯
      </button>
      <button
        type="button"
        className={`${styles.tab} ${styles.dangerous}`}
        onClick={handleClickDelete}
      >
        <Icons.IconTrash sideLength="18" />
        刪除
      </button>
    </>
  );
}
