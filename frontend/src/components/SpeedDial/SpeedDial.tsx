import {
  type CSSProperties,
  type FocusEvent,
  type MouseEvent,
  useCallback,
  useLayoutEffect,
  useRef,
} from "react";
import { RemoveScroll } from "react-remove-scroll";
import { useLocation, useNavigate } from "react-router-dom";

import { Tooltip } from "../../components";
import * as Icons from "../../icons";
import Env from "../../utils/env";
import { useIsNarrowLayout } from "../../utils/mediaQuery";
import { SPEED_DIAL_HASH } from "../../utils/router";
import { useLatestRef } from "../../utils/useLatestRef";
import styles from "./SpeedDial.module.scss";

interface Props {
  defaultSid?: string;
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
  const isActive = useIsSpeedDialOpen();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionsRef = useRef<HTMLDivElement>(null);
  const lastHashRef = useRef(location.hash);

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

  const defaultSidSearch = defaultSid ? `?sid=${encodeURIComponent(defaultSid)}` : "";
  const options = [
    {
      label: "新增交易紀錄",
      Icon: Icons.IconPencilSquare,
      path: `${Env.frontendRootPath}records/trade/new${defaultSidSearch}`,
    },
    {
      label: "新增現金股利",
      Icon: Icons.IconCoin,
      path: `${Env.frontendRootPath}records/cash-dividend/new${defaultSidSearch}`,
    },
    {
      label: "新增買賣計畫",
      Icon: Icons.IconThumbtack,
      path: `${Env.frontendRootPath}plans/new${defaultSidSearch}`,
    },
    { label: "搜尋", Icon: Icons.IconMagnifier, path: `${Env.frontendRootPath}search` },
  ];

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
    (path: string) =>
    (e: MouseEvent): void => {
      e.stopPropagation();
      navigate(path, { replace: isActive });
    };

  return (
    <RemoveScroll enabled={isActive} allowPinchZoom className={styles.scroll_lock}>
      <div
        className={`${styles.main} ${isActive ? styles.active : ""}`}
        onBlur={handleBlur}
      >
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
        <div
          className={styles.button_container}
          ref={optionsRef}
          inert={!isActive}
          style={{ "--option-count": options.length } as CSSProperties}
        >
          {options.map(({ label, Icon, path }, index) => (
            <button
              key={path}
              type="button"
              className={styles.button}
              style={{ "--option-index": index } as CSSProperties}
              onClick={makeNavigationHandler(path)}
            >
              <Icon sideLength="20" />
              <span className={styles.hint_text}>{label}</span>
            </button>
          ))}
        </div>
      </div>
      <div className={styles.background} onClick={hide} />
    </RemoveScroll>
  );
}
