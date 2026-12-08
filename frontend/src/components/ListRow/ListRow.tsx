import {
  type MouseEvent,
  MouseEventHandler,
  ReactNode,
  TouchEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { useNavigate } from "react-router-dom";

import { BottomSheet, ListRowSheetActions } from "../../components";
import {
  CashDividendRecord,
  HandlingFeeDiscount,
  TradePlan,
  TradeRecord,
} from "../../types";
import { useIsNarrowLayout } from "../../utils/mediaQuery";
import { DRAG_MIN_DISTANCE, LONG_PRESS_MIN_DURATION } from "../../utils/touch";
import Ripple from "../Ripple/Ripple";
import { useRipple } from "../Ripple/useRipple";
import styles from "./ListRow.module.scss";

interface Props {
  target: TradeRecord | CashDividendRecord | TradePlan | HandlingFeeDiscount;
  children: ReactNode;
  editModal: ((_hideModal: MouseEventHandler) => ReactNode) | null;
  deleteModal: ((_hideModal: MouseEventHandler) => ReactNode) | null;
  editPath: string;
}

/**
 * A long press opens the sheet without a click, so Safari would take a plain `focus()`
 * for keyboard focus and draw the focus ring.
 */
function focusFirstButtonWithoutRing(event: Event): void {
  event.preventDefault();
  const firstButton = (event.target as HTMLElement).querySelector("button");
  if (!firstButton) throw new Error("The list row's sheet has no button");
  firstButton.focus({ preventScroll: true, focusVisible: false });
}

/** A list row that opens its editor when clicked (REC-R11) and offers deleting (REC-R9). */
export default function ListRow({ children, editModal, deleteModal, editPath }: Props) {
  const navigate = useNavigate();
  const isNarrowLayout = useIsNarrowLayout();
  const contentId = useId();
  const [isBottomSheetOpen, setIsBottomSheetOpen] = useState(false);
  const { rippleProps, startRipple, pressRipple, releasePress, cancelPress } =
    useRipple();
  const [activeModalName, setActiveModalName] = useState<"edit" | "checkDelete" | null>(
    null,
  );
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hasLongPressedRef = useRef(false);
  const touchStartRef = useRef({ x: 0, y: 0 });

  const hideModal = (): void => setActiveModalName(null);
  const openEditor = (): void => {
    if (isNarrowLayout) {
      navigate(editPath);
      return;
    }
    setActiveModalName("edit");
  };
  const handleClickDelete = (): void => setActiveModalName("checkDelete");

  // A click shows its ripple before the editor opens, as the other lists do.
  const handleClick = (e: MouseEvent<HTMLButtonElement>): void => {
    startRipple(e, openEditor);
  };

  useEffect(() => () => clearTimeout(timerRef.current), []);

  // A touch that scrolls, pinches, or that the browser cancels, as for a system
  // gesture, neither presses nor opens the sheet.
  const dropTouch = (): void => {
    clearTimeout(timerRef.current);
    hasLongPressedRef.current = false;
    cancelPress();
  };

  // A press ripple fills the row just as the long press acts.
  const handleTouchStart = (e: TouchEvent<HTMLButtonElement>): void => {
    // A second finger starts a pinch, not a press.
    if (e.touches.length > 1) {
      dropTouch();
      return;
    }
    clearTimeout(timerRef.current);
    pressRipple(e, LONG_PRESS_MIN_DURATION);
    const touch = e.touches[0];
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
    hasLongPressedRef.current = false;
    timerRef.current = setTimeout(() => {
      hasLongPressedRef.current = true;
      if (isNarrowLayout) setIsBottomSheetOpen(true);
    }, LONG_PRESS_MIN_DURATION);
  };
  const handleTouchEnd = (e: TouchEvent): void => {
    clearTimeout(timerRef.current);
    if (!hasLongPressedRef.current) {
      releasePress();
      return;
    }
    cancelPress();

    // A long press opens the bottom sheet in the narrow layout and acts as a tap in
    // the wide one. Whether the browser still sends a click after a long press
    // differs between browsers, so the row handles the press itself and cancels that
    // click.
    e.preventDefault();
    if (!isNarrowLayout) openEditor();
  };

  // A touch that moves is a scroll, even after the long press time has passed. A
  // finger that only trembles still presses.
  const handleTouchMove = (e: TouchEvent): void => {
    const touch = e.touches[0];
    const start = touchStartRef.current;
    const distance = Math.hypot(touch.clientX - start.x, touch.clientY - start.y);
    if (distance <= DRAG_MIN_DISTANCE) return;
    dropTouch();
  };

  let activeModal: ReactNode = null;
  if (activeModalName === "edit") {
    activeModal = editModal ? editModal(hideModal) : null;
  } else if (activeModalName === "checkDelete") {
    activeModal = deleteModal ? deleteModal(hideModal) : null;
  }

  return (
    <>
      {activeModal}
      <div
        data-scroll-anchor={editPath}
        className={`${styles.main} ${isBottomSheetOpen ? styles.active : ""}`}
      >
        <button
          type="button"
          className={styles.mask}
          aria-labelledby={contentId}
          onClick={handleClick}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          onTouchMove={handleTouchMove}
          onTouchCancel={dropTouch}
        >
          {rippleProps && <Ripple {...rippleProps} />}
        </button>
        <div id={contentId} className={styles.content}>
          {children}
        </div>
        {isBottomSheetOpen && (
          <BottomSheet
            onClickBackground={() => setIsBottomSheetOpen(false)}
            onOpenAutoFocus={focusFirstButtonWithoutRing}
          >
            {(closeBottomSheet) => (
              <ListRowSheetActions
                onClickEdit={() => closeBottomSheet(openEditor)}
                onClickDelete={() => closeBottomSheet(handleClickDelete)}
              />
            )}
          </BottomSheet>
        )}
      </div>
    </>
  );
}
