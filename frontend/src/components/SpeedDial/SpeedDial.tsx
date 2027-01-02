import {
  type CSSProperties,
  type FocusEvent,
  type MouseEvent,
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { RemoveScroll } from "react-remove-scroll";
import { useLocation, useNavigate } from "react-router-dom";

import * as Icons from "../../icons";
import { useIsNarrowLayout } from "../../utils/mediaQuery";
import { SPEED_DIAL_HASH } from "../../utils/router";
import { useLatestRef } from "../../utils/useLatestRef";
import {
  type AddOrSearchModalName,
  useAddOrSearchPageOpener,
} from "../AddOrSearchModal/useAddOrSearchPageOpener";
import Tooltip from "../Tooltip/Tooltip";
import styles from "./SpeedDial.module.scss";

interface Props {
  defaultSid?: string;
}

// Labels are in Chinese characters only: a pill's width is worked out from the label's
// length, at one full-width character each, so letters, digits and spaces would leave a
// gap on the right.
const OPTIONS = [
  { label: "新增交易紀錄", Icon: Icons.IconPencilSquare, name: "createTradeRecord" },
  { label: "新增現金股利", Icon: Icons.IconCoin, name: "createCashDividendRecord" },
  { label: "新增買賣計畫", Icon: Icons.IconThumbtack, name: "createTradePlan" },
  { label: "搜尋", Icon: Icons.IconMagnifier, name: "search" },
] as const;

// The blur decides how far apart two drops still join, and the contrast turns the
// blurred edge back into a sharp one. An offset of minus half the contrast starts the
// goo where the blurred alpha is 0.5, which is where a lone shape's straight edge is, so
// only the bridges between shapes show and a shape at rest keeps its exact size.
const GOO_BLUR = 7;
const GOO_ALPHA_CONTRAST = 18;
const GOO_ALPHA_OFFSET = -GOO_ALPHA_CONTRAST / 2;

// The room for the blur around the shapes, as a percentage of their bounding box. The
// box is never smaller than the 52px drops, which the closed menu's button bounces down
// to, so this is at least three times the blur. On the iOS 26.2 simulator, a margin the
// blur reached past gave the shapes pointed sides.
const GOO_MARGIN_PERCENT = 41;

function makeOptionStyle(label: string, index: number): CSSProperties {
  return { "--option-index": index, "--label-length": label.length } as CSSProperties;
}

/** A press already bounced the button, unless the click came from Enter or Space. */
function isFromKeyboard(event: MouseEvent): boolean {
  return event.detail === 0;
}

/** Whether the add button's menu is open, which the menu keeps in the URL's hash. */
export function useIsSpeedDialOpen(): boolean {
  return useLocation().hash === SPEED_DIAL_HASH;
}

/** The add button of the narrow layout (REC-R10); the wide layout has the sidebar. */
export default function SpeedDial(props: Props) {
  return useIsNarrowLayout() ? <NarrowSpeedDial {...props} /> : null;
}

function NarrowSpeedDial({ defaultSid }: Props) {
  const location = useLocation();
  const navigate = useNavigate();
  const openAddOrSearchPage = useAddOrSearchPageOpener(defaultSid);
  const isActive = useIsSpeedDialOpen();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionsRef = useRef<HTMLDivElement>(null);
  const keyboardOpenerRef = useRef<HTMLInputElement>(null);
  const lastHashRef = useRef(location.hash);
  const isHistoryMovingRef = useRef(false);
  const gooFilterId = useId();

  // The button recoils when the menu closes, but not when the page first shows it.
  const [hasOpened, setHasOpened] = useState(isActive);
  if (isActive && !hasOpened) setHasOpened(true);

  // A press bounces a button once, and a click from the keyboard, which has no press,
  // does too. A clicked option opens its page once its bounce is over, unless the menu
  // closes first. The end of a bounce renders at once, with `flushSync`: React leaves the
  // updates of `animationend` to a later task, and a press or click before that task
  // would count on a bounce that has already ended.
  const [isTriggerBouncing, setIsTriggerBouncing] = useState(false);
  const [bouncingOption, setBouncingOption] = useState<{
    name: AddOrSearchModalName;
    isClicked: boolean;
  } | null>(null);
  if (!isActive && bouncingOption) setBouncingOption(null);

  const latestRenderRef = useLatestRef({ isActive, location, navigate });

  // Closing the menu makes the options inert, which takes focus out of them, and no
  // hook runs between the render and that DOM update, so the render reads whether
  // focus was in them while the DOM still shows the open menu.
  const focusWasInOptions =
    lastHashRef.current === SPEED_DIAL_HASH &&
    !isActive &&
    (optionsRef.current?.contains(document.activeElement) ?? false);

  /**
   * Opens or closes the menu by `move`, unless an earlier move has yet to show. The
   * screen follows the history only after the browser has moved, and until then a second
   * request, such as the second click of a double click, would move it again: closing the
   * menu twice would leave the page.
   */
  const moveHistoryOnce = useCallback((move: () => void): void => {
    if (isHistoryMovingRef.current) return;
    isHistoryMovingRef.current = true;
    move();
  }, []);

  useLayoutEffect(() => {
    isHistoryMovingRef.current = false;
  }, [location]);

  const hide = useCallback((): void => {
    const {
      isActive: latestIsActive,
      location: latestLocation,
      navigate: latestNavigate,
    } = latestRenderRef.current;
    if (!latestIsActive) return;
    moveHistoryOnce(() => {
      if (latestLocation.state?.speedDialOpen === true) {
        latestNavigate(-1);
      } else {
        latestNavigate(
          { search: latestLocation.search, hash: "" },
          { replace: true, state: latestLocation.state },
        );
      }
    });
  }, [latestRenderRef, moveHistoryOnce]);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      triggerRef.current?.focus();
      hide();
    },
    [hide],
  );

  useLayoutEffect(() => {
    if (!isActive) return;
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [isActive, handleKeyDown]);

  useLayoutEffect(() => {
    lastHashRef.current = location.hash;
    if (focusWasInOptions) triggerRef.current?.focus({ preventScroll: true });
  });

  const toggle = (event: MouseEvent): void => {
    if (isFromKeyboard(event)) setIsTriggerBouncing(true);
    if (isActive) {
      hide();
      return;
    }
    moveHistoryOnce(() =>
      navigate(
        { search: location.search, hash: SPEED_DIAL_HASH },
        { state: { ...location.state, speedDialOpen: true } },
      ),
    );
  };

  // Tabbing out of the open menu closes it, as a menu button's menu does, instead of
  // focusing the page under the backdrop.
  const handleBlur = (event: FocusEvent<HTMLDivElement>): void => {
    const nextFocus = event.relatedTarget;
    if (nextFocus instanceof Node && !event.currentTarget.contains(nextFocus)) hide();
  };

  // A press on an option or the backdrop leaves focus where it is. It would otherwise
  // move focus to the page's content, which `handleBlur` takes for tabbing out: on the
  // backdrop by touch in Chrome 159, where one tap then closed the menu twice, and on an
  // option in Safari on the iOS 26.2 simulator, which gives a pressed button no focus, so
  // a second tap on 「搜尋」 closed the menu before the search page opened.
  const keepFocus = (event: MouseEvent): void => event.preventDefault();

  const handleOptionPress = (name: AddOrSearchModalName): void => {
    if (!bouncingOption?.isClicked) setBouncingOption({ name, isClicked: false });
  };

  // Replaces the open menu's history entry, so Back from the page skips the menu.
  const openOptionPage = (name: AddOrSearchModalName): void =>
    openAddOrSearchPage(name, { replace: true });

  const handleOptionClick = (event: MouseEvent, name: AddOrSearchModalName): void => {
    if (bouncingOption?.isClicked) return;
    // The search page focuses its field too late for iOS to open the keyboard, so a
    // field here opens it during the click and the search page's field takes it over
    // (「螢幕鍵盤」 in docs/specs/architecture/frontend-ui.md).
    if (name === "search") keyboardOpenerRef.current?.focus({ preventScroll: true });
    if (bouncingOption || isFromKeyboard(event)) {
      setBouncingOption({ name, isClicked: true });
    } else {
      openOptionPage(name);
    }
  };

  const handleOptionBounceEnd = (): void => {
    flushSync(() => setBouncingOption(null));
    if (bouncingOption?.isClicked) openOptionPage(bouncingOption.name);
  };

  return (
    <RemoveScroll enabled={isActive} allowPinchZoom className={styles.scroll_lock}>
      <div
        className={`${styles.main} ${isActive ? styles.active : ""} ${
          hasOpened && !isActive ? styles.recoiling : ""
        }`}
        style={{ "--option-count": OPTIONS.length } as CSSProperties}
        onBlur={handleBlur}
      >
        <svg className={styles.liquid}>
          <filter
            id={gooFilterId}
            x={`-${GOO_MARGIN_PERCENT}%`}
            y={`-${GOO_MARGIN_PERCENT}%`}
            width={`${100 + 2 * GOO_MARGIN_PERCENT}%`}
            height={`${100 + 2 * GOO_MARGIN_PERCENT}%`}
            colorInterpolationFilters="sRGB"
          >
            <feGaussianBlur stdDeviation={GOO_BLUR} />
            <feColorMatrix
              values={`1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 ${GOO_ALPHA_CONTRAST} ${GOO_ALPHA_OFFSET}`}
              result="goo"
            />
            <feMerge>
              <feMergeNode in="goo" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <g filter={`url(#${gooFilterId})`}>
            <circle
              className={isTriggerBouncing ? styles.bouncing : ""}
              cx="50%"
              cy="50%"
              r="50%"
            />
            {OPTIONS.map(({ label, name }, index) => (
              <rect
                key={name}
                className={`${styles.option_drop} ${
                  bouncingOption?.name === name ? styles.bouncing : ""
                }`}
                style={makeOptionStyle(label, index)}
              />
            ))}
          </g>
        </svg>
        <Tooltip content="新增或搜尋" side="left">
          <button
            type="button"
            className={styles.trigger}
            ref={triggerRef}
            aria-label="新增或搜尋"
            aria-expanded={isActive}
            onPointerDown={() => setIsTriggerBouncing(true)}
            onAnimationEnd={() => flushSync(() => setIsTriggerBouncing(false))}
            onClick={toggle}
          >
            <span
              className={`${styles.face} ${isTriggerBouncing ? styles.bouncing : ""}`}
            >
              <Icons.IconPlus sideLength="26" />
            </span>
          </button>
        </Tooltip>
        <div
          className={styles.button_container}
          ref={optionsRef}
          inert={!isActive}
          onMouseDown={keepFocus}
        >
          <input
            ref={keyboardOpenerRef}
            className={styles.keyboard_opener}
            tabIndex={-1}
            autoComplete="off"
          />
          {OPTIONS.map(({ label, Icon, name }, index) => (
            <button
              key={name}
              type="button"
              className={styles.button}
              style={makeOptionStyle(label, index)}
              onPointerDown={() => handleOptionPress(name)}
              onAnimationEnd={handleOptionBounceEnd}
              onClick={(event) => handleOptionClick(event, name)}
            >
              <span
                className={`${styles.face} ${
                  bouncingOption?.name === name ? styles.bouncing : ""
                }`}
              >
                <Icon />
                <span className={styles.label}>{label}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
      <div className={styles.background} onMouseDown={keepFocus} onClick={hide} />
    </RemoveScroll>
  );
}
