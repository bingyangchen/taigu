import { type MouseEvent, MouseEventHandler, ReactNode, useId, useState } from "react";
import { useNavigate } from "react-router-dom";

import { useIsNarrowLayout } from "../../utils/mediaQuery";
import Ripple from "../Ripple/Ripple";
import { useRipple } from "../Ripple/useRipple";
import styles from "./ListRow.module.scss";

interface Props {
  children: ReactNode;
  editModal: ((_hideModal: MouseEventHandler) => ReactNode) | null;
  editPath: string;
}

/** A list row that opens its editor when clicked (REC-R11). */
export default function ListRow({ children, editModal, editPath }: Props) {
  const navigate = useNavigate();
  const isNarrowLayout = useIsNarrowLayout();
  const contentId = useId();
  const { rippleProps, startRipple } = useRipple();
  const [isEditorOpen, setIsEditorOpen] = useState(false);

  const openEditor = (): void => {
    if (isNarrowLayout) {
      navigate(editPath);
      return;
    }
    setIsEditorOpen(true);
  };

  // A click shows its ripple before the editor opens, as the other lists do.
  const handleClick = (e: MouseEvent<HTMLButtonElement>): void => {
    startRipple(e, openEditor);
  };

  return (
    <>
      {isEditorOpen && editModal?.(() => setIsEditorOpen(false))}
      <div data-scroll-anchor={editPath} className={styles.main}>
        <button
          type="button"
          className={styles.mask}
          aria-labelledby={contentId}
          onClick={handleClick}
        >
          {rippleProps && <Ripple {...rippleProps} />}
        </button>
        <div id={contentId} className={styles.content}>
          {children}
        </div>
      </div>
    </>
  );
}
