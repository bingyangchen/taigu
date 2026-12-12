import * as VisuallyHidden from "@radix-ui/react-visually-hidden";
import React, {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import * as Icons from "../../icons";
import {
  closeInstallPromptInThisTab,
  promptDirectInstall,
  type StepGuide,
  turnOffInstallPrompt,
  useCanStorageShowInstallPrompt,
  useInstallMethod,
} from "../../utils/appInstall";
import { makeWidthBelowQuery, useMediaQuery } from "../../utils/mediaQuery";
import { useKeyboardViewport } from "../../utils/useKeyboardViewport";
import Button from "../Button/Button";
import InstallGuide from "../InstallGuide/InstallGuide";
import { useIsLoadingScreenShown } from "../LoadingScreen/LoadingScreen";
import { useIsOfflineNoticeShown } from "../OfflineNotice/OfflineNotice";
import RoundButton from "../RoundButton/RoundButton";
import { useIsSpeedDialOpen } from "../SpeedDial/SpeedDial";
import toastStyles from "../ToastList/ToastList.module.scss";
import styles from "./InstallPrompt.module.scss";

const TITLE = "安裝 Taigu";
// The body keeps CJK words whole (`word-break: keep-all`), and Safari then wraps only
// at spaces, so a narrow prompt wraps the body only where the two clauses meet.
const BODY_CLAUSES = ["像 App 一樣直接開啟，", "不用經過瀏覽器。"] as const;
const BODY = BODY_CLAUSES.join("");

// How far a swipe toward the nearest edge goes before it closes the prompt.
const SWIPE_CLOSE_DISTANCE = 32;

type Phase = "hidden" | "shown" | "leaving";

/**
 * INSTALL-R2's prompt, which stays until the user handles it. It renders inside the
 * toast list, so the two stack instead of covering each other.
 */
export default function InstallPrompt({
  isOnNavigationPage,
}: {
  isOnNavigationPage: boolean;
}) {
  const method = useInstallMethod();
  const canStorageShow = useCanStorageShowInstallPrompt();
  const isDialogOpen = useIsDialogOpen();
  const isSpeedDialOpen = useIsSpeedDialOpen();
  const isKeyboardOpen = useIsKeyboardOpen();
  const isOfflineNoticeShown = useIsOfflineNoticeShown();
  const isLoadingScreenShown = useIsLoadingScreenShown();
  const [phase, setPhase] = useState<Phase>("hidden");
  const [shownGuide, setShownGuide] = useState<StepGuide | null>(null);
  const [hasAnnounced, setHasAnnounced] = useState(false);
  // Set when the step guide closes, so focus goes back to the 「安裝」 that opened it.
  const [shouldFocusInstall, setShouldFocusInstall] = useState(false);

  const isOffered = method.kind !== "none" && canStorageShow;
  // INSTALL-R3: these hide the prompt for a while, and it comes back once they go.
  const isCovered =
    isDialogOpen ||
    isSpeedDialOpen ||
    isKeyboardOpen ||
    isOfflineNoticeShown ||
    isLoadingScreenShown;
  const shouldShow = isOnNavigationPage && isOffered && !isCovered;

  // With reduced motion the prompt goes at once instead of sliding out.
  const leave = useCallback((): void => {
    setPhase(
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "hidden"
        : "leaving",
    );
  }, []);

  // Another page replaces this one at once, so the prompt goes without its animation.
  if (!isOnNavigationPage && phase !== "hidden") setPhase("hidden");

  useEffect(() => {
    if (shouldShow && phase !== "shown") {
      setPhase("shown");
      setHasAnnounced(true);
    } else if (!shouldShow && phase === "shown") {
      leave();
    }
  }, [shouldShow, phase, leave]);

  const handleInstall = (): void => {
    if (method.kind === "direct") void promptDirectInstall();
    else if (method.kind === "steps") setShownGuide(method.guide);
  };

  const handleClose = ({ wasSwiped }: { wasSwiped: boolean }): void => {
    // A swipe already moved the prompt away, so it goes without sliding again.
    if (wasSwiped) setPhase("hidden");
    closeInstallPromptInThisTab();
  };

  return (
    <>
      {phase !== "hidden" && (
        <PromptCard
          isLeaving={phase === "leaving"}
          shouldFocusInstall={shouldFocusInstall}
          onFocusedInstall={() => setShouldFocusInstall(false)}
          onLeft={() => setPhase("hidden")}
          onInstall={handleInstall}
          onClose={handleClose}
          onNeverShow={turnOffInstallPrompt}
        />
      )}
      {/* Read once, not again each time the prompt comes back from hiding. */}
      <VisuallyHidden.Root aria-live="polite">
        {hasAnnounced && isOffered ? `${TITLE}：${BODY}` : ""}
      </VisuallyHidden.Root>
      {shownGuide && (
        <InstallGuide
          guide={shownGuide}
          onClose={() => {
            setShownGuide(null);
            setShouldFocusInstall(true);
          }}
        />
      )}
    </>
  );
}

function PromptCard({
  isLeaving,
  shouldFocusInstall,
  onFocusedInstall,
  onLeft,
  onInstall,
  onClose,
  onNeverShow,
}: {
  isLeaving: boolean;
  shouldFocusInstall: boolean;
  onFocusedInstall: () => void;
  onLeft: () => void;
  onInstall: () => void;
  onClose: (options: { wasSwiped: boolean }) => void;
  onNeverShow: () => void;
}) {
  const titleId = useId();
  const installButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!shouldFocusInstall) return;
    // The prompt can come back long after the guide closed; by then the user may
    // have moved focus elsewhere, and the prompt leaves it there.
    const focused = document.activeElement;
    if (!focused || focused === document.body) installButtonRef.current?.focus();
    onFocusedInstall();
  }, [shouldFocusInstall, onFocusedInstall]);
  const isAtTop = useMediaQuery(makeWidthBelowQuery("lg"));
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const [swipeOffset, setSwipeOffset] = useState(0);

  // Toward the edge the prompt sits at: up at the top, right at the bottom right.
  const getSwipeOffset = (event: React.PointerEvent): number => {
    const start = swipeStartRef.current;
    if (!start) return 0;
    return isAtTop
      ? Math.min(0, event.clientY - start.y)
      : Math.max(0, event.clientX - start.x);
  };

  return (
    <section
      className={`${toastStyles.toast} ${toastStyles.neutral} ${styles.main} ${isLeaving ? toastStyles.leaving : ""}`}
      aria-labelledby={titleId}
      style={
        swipeOffset !== 0
          ? {
              transform: isAtTop
                ? `translateY(${swipeOffset}px)`
                : `translateX(${swipeOffset}px)`,
            }
          : undefined
      }
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose({ wasSwiped: false });
      }}
      onPointerDown={(event) => {
        if (event.pointerType === "mouse") return;
        if (event.target instanceof Element && event.target.closest("button")) return;
        swipeStartRef.current = { x: event.clientX, y: event.clientY };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => setSwipeOffset(getSwipeOffset(event))}
      onPointerUp={(event) => {
        const offset = getSwipeOffset(event);
        swipeStartRef.current = null;
        if (Math.abs(offset) > SWIPE_CLOSE_DISTANCE) {
          onClose({ wasSwiped: true });
        } else {
          setSwipeOffset(0);
        }
      }}
      onPointerCancel={() => {
        swipeStartRef.current = null;
        setSwipeOffset(0);
      }}
      onAnimationEnd={(event) => {
        if (isLeaving && event.target === event.currentTarget) onLeft();
      }}
    >
      <img className={styles.app_icon} src="/logo-s.png" alt="" />
      <div className={styles.text}>
        <h2 id={titleId} className={styles.title}>
          {TITLE}
        </h2>
        <p className={styles.body}>
          {BODY_CLAUSES[0]}
          <wbr />
          {BODY_CLAUSES[1]}
        </p>
        <Button
          variant="transparent"
          size="xs"
          className={styles.never_button}
          onClick={onNeverShow}
        >
          不再顯示
        </Button>
      </div>
      <Button
        variant="primary_fill"
        round
        ref={installButtonRef}
        className={styles.install_button}
        onClick={onInstall}
      >
        安裝
      </Button>
      <RoundButton
        className={`${toastStyles.close_button} ${styles.close_button}`}
        size="l"
        hint_text="關閉"
        onClick={() => onClose({ wasSwiped: false })}
      >
        <Icons.IconXLarge sideLength="12" />
      </RoundButton>
    </section>
  );
}

/** Whether a modal or a bottom sheet is open; both render into #modal-root. */
function useIsDialogOpen(): boolean {
  const [isOpen, setIsOpen] = useState(() => hasOpenDialog(getDialogRoot()));
  useEffect(() => {
    const root = getDialogRoot();
    const update = (): void => setIsOpen(hasOpenDialog(root));
    update();
    const observer = new MutationObserver(update);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return isOpen;
}

function getDialogRoot(): HTMLElement {
  return document.getElementById("modal-root") ?? document.body;
}

function hasOpenDialog(root: HTMLElement): boolean {
  return root.querySelector('[role="dialog"], [role="alertdialog"]') !== null;
}

interface VirtualKeyboard extends EventTarget {
  boundingRect: DOMRect;
}

function getVirtualKeyboard(): VirtualKeyboard | undefined {
  return (navigator as Navigator & { virtualKeyboard?: VirtualKeyboard })
    .virtualKeyboard;
}

function subscribeVirtualKeyboard(onChange: () => void): () => void {
  const virtualKeyboard = getVirtualKeyboard();
  virtualKeyboard?.addEventListener("geometrychange", onChange);
  return () => virtualKeyboard?.removeEventListener("geometrychange", onChange);
}

/**
 * Whether the on-screen keyboard is open. src/index.tsx lets the keyboard overlay
 * the page where the browser has the VirtualKeyboard API, as Android Chrome does, so
 * there the visual viewport keeps its height and only the API reports the keyboard.
 */
function useIsKeyboardOpen(): boolean {
  const hasShrunkViewport = useKeyboardViewport(true) !== null;
  const hasOverlayKeyboard = useSyncExternalStore(
    subscribeVirtualKeyboard,
    () => (getVirtualKeyboard()?.boundingRect.height ?? 0) > 0,
    () => false,
  );
  return hasShrunkViewport || hasOverlayKeyboard;
}
