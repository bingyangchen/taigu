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

const OPTIONS = [
  { label: "新增交易紀錄", Icon: Icons.IconPencilSquare, name: "createTradeRecord" },
  { label: "新增現金股利", Icon: Icons.IconCoin, name: "createCashDividendRecord" },
  { label: "新增買賣計畫", Icon: Icons.IconThumbtack, name: "createTradePlan" },
  { label: "搜尋", Icon: Icons.IconMagnifier, name: "search" },
] as const;

// The blur decides how far apart two drops still join, and the contrast turns the
// blurred edge back into a sharp one. The offset puts that edge where the blurred alpha
// is about 0.47, just inside a lone shape's own edge, so only the bridges between shapes
// show and a shape at rest keeps its exact size.
const GOO_BLUR = 7;
const GOO_ALPHA_CONTRAST = 18;
const GOO_ALPHA_OFFSET = -8;

// The area the filter draws, measured from the button's top left corner: up past every
// option's height and gap, left past the longest label, and right past the button. Each
// side has room for the overshoot and a margin of three times the blur. On the iOS 26.2
// simulator, a margin the blur reached past gave the shapes pointed sides. The browser
// filters the whole area on every frame, so it is no larger than it has to be.
// Percentages are of the button's size, and ems are of the labels' font size.
const GOO_MARGIN_PERCENT = 35;
const GOO_REACH_UP_PERCENT = OPTIONS.length * 120 + GOO_MARGIN_PERCENT;
const GOO_REACH_LEFT_EM = Math.max(...OPTIONS.map(({ label }) => label.length)) + 3;
const GOO_REACH_RIGHT_EM = 6;

function makeOptionStyle(label: string, index: number): CSSProperties {
  return { "--option-index": index, "--label-length": label.length } as CSSProperties;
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
  const lastHashRef = useRef(location.hash);
  const gooFilterId = useId();

  // The button recoils when the menu closes, but not when the page first shows it.
  const [hasOpened, setHasOpened] = useState(isActive);
  if (isActive && !hasOpened) setHasOpened(true);

  const latestRenderRef = useLatestRef({ isActive, location, navigate });

  // Closing the menu makes the options inert, which takes focus out of them, and no
  // hook runs between the render and that DOM update, so the render reads whether
  // focus was in them while the DOM still shows the open menu.
  const focusWasInOptions =
    lastHashRef.current === SPEED_DIAL_HASH &&
    !isActive &&
    (optionsRef.current?.contains(document.activeElement) ?? false);

  const hide = useCallback((): void => {
    const { isActive: latestIsActive, location: latestLocation } =
      latestRenderRef.current;
    if (!latestIsActive) return;
    if (latestLocation.state?.speedDialOpen === true) {
      latestRenderRef.current.navigate(-1);
    } else {
      latestRenderRef.current.navigate(
        { search: latestLocation.search, hash: "" },
        { replace: true, state: latestLocation.state },
      );
    }
  }, [latestRenderRef]);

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
    event.stopPropagation();
    if (isActive) {
      hide();
      return;
    }
    navigate(
      { search: location.search, hash: SPEED_DIAL_HASH },
      { state: { ...location.state, speedDialOpen: true } },
    );
  };

  // Tabbing out of the open menu closes it, as a menu button's menu does, instead of
  // focusing the page under the backdrop. A tap on the backdrop moves focus nowhere,
  // so it leaves this to the backdrop's own click handler.
  const handleBlur = (event: FocusEvent<HTMLDivElement>): void => {
    const nextFocus = event.relatedTarget;
    if (nextFocus instanceof Node && !event.currentTarget.contains(nextFocus)) hide();
  };

  // Replaces the open menu's history entry, so Back from the page skips the menu.
  const makeNavigationHandler =
    (name: AddOrSearchModalName) =>
    (e: MouseEvent): void => {
      e.stopPropagation();
      openAddOrSearchPage(name, { replace: isActive });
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
        <svg className={styles.liquid} aria-hidden="true">
          <filter
            id={gooFilterId}
            filterUnits="userSpaceOnUse"
            x={`-${GOO_REACH_LEFT_EM}em`}
            y={`-${GOO_REACH_UP_PERCENT}%`}
            width={`${GOO_REACH_LEFT_EM + GOO_REACH_RIGHT_EM}em`}
            height={`${GOO_REACH_UP_PERCENT + 100 + GOO_MARGIN_PERCENT}%`}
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
            <g>
              {OPTIONS.map(({ label, name }, index) => (
                <rect
                  key={name}
                  className={styles.option_drop}
                  style={makeOptionStyle(label, index)}
                />
              ))}
            </g>
            <circle cx="50%" cy="50%" r="50%" />
          </g>
        </svg>
        <Tooltip content="新增或搜尋" side="left">
          <button
            type="button"
            className={styles.trigger}
            ref={triggerRef}
            aria-label="新增或搜尋"
            aria-expanded={isActive}
            onClick={toggle}
          >
            <Icons.IconPlus sideLength="26" />
          </button>
        </Tooltip>
        <div className={styles.button_container} ref={optionsRef} inert={!isActive}>
          {OPTIONS.map(({ label, Icon, name }, index) => (
            <button
              key={name}
              type="button"
              className={styles.button}
              style={makeOptionStyle(label, index)}
              onClick={makeNavigationHandler(name)}
            >
              <Icon />
              <span className={styles.label}>{label}</span>
            </button>
          ))}
        </div>
      </div>
      <div className={styles.background} onClick={hide} />
    </RemoveScroll>
  );
}
