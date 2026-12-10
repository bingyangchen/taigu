import React, { memo, useLayoutEffect, useRef, useState } from "react";

import { useAppSelector } from "../../redux/hooks";
import { useIsNarrowLayout } from "../../utils/mediaQuery";
import {
  type ControlsLayout,
  type ControlsState,
  initialControlsState,
  makeNextControlsState,
} from "./controlsState";
import styles from "./ScrollAwareFloatingControls.module.scss";

const STUCK_TOP = 18;

interface Props {
  children: React.ReactNode;
  className?: string;
}

function ScrollAwareFloatingControls({ children, className = "" }: Props) {
  const scrollTop = useAppSelector((state) => state.mainPage.scrollTop);
  const isScrollTopRestored = useAppSelector(
    (state) => state.mainPage.isScrollTopRestored,
  );
  const isNarrowLayout = useIsNarrowLayout();
  const [appearance, setAppearance] =
    useState<Pick<ControlsState, "placement" | "shouldAnimate">>(initialControlsState);
  const flowAnchorRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef(initialControlsState);
  const lastScrollTopRef = useRef(scrollTop);

  useLayoutEffect(() => {
    const scrollDelta = scrollTop - lastScrollTopRef.current;
    lastScrollTopRef.current = scrollTop;
    const flowAnchor = flowAnchorRef.current;
    const controls = controlsRef.current;
    if (!flowAnchor || !controls) return;

    let nextState = initialControlsState;
    if (isNarrowLayout) {
      const layout = getControlsLayout(flowAnchor, controls);
      // A restored position, such as after Back, is a jump from wherever the previous
      // page was, so the scroll so far says nothing about it: start over from the
      // flow, as if the user had scrolled here from the top. Resetting when the page
      // changes would not do, because Main restores the position only once the new
      // page's content has loaded, and that later jump would still count as a scroll.
      nextState = isScrollTopRestored
        ? makeNextControlsState(initialControlsState, layout, 0)
        : makeNextControlsState(stateRef.current, layout, scrollDelta);
    }
    if (nextState === stateRef.current) return;
    stateRef.current = nextState;
    setAppearance((previous) =>
      previous.placement === nextState.placement &&
      previous.shouldAnimate === nextState.shouldAnimate
        ? previous
        : { placement: nextState.placement, shouldAnimate: nextState.shouldAnimate },
    );
  }, [isNarrowLayout, isScrollTopRestored, scrollTop]);

  const isDetached = isNarrowLayout && appearance.placement !== "inFlow";
  return (
    <>
      {/* Marks where the page flow puts the controls while they are detached. */}
      <div ref={flowAnchorRef} />
      <div
        ref={controlsRef}
        className={`${styles.main} ${className} ${isDetached ? styles.detached : ""} ${
          isDetached && appearance.placement === "hidden" ? styles.hidden : ""
        } ${isNarrowLayout && !appearance.shouldAnimate ? styles.no_slide_transition : ""}`}
        style={isDetached ? { top: STUCK_TOP } : undefined}
      >
        {children}
      </div>
    </>
  );
}

export default memo(ScrollAwareFloatingControls);

function getControlsLayout(
  flowAnchor: HTMLElement,
  controls: HTMLElement,
): ControlsLayout {
  return {
    flowTop:
      flowAnchor.getBoundingClientRect().bottom +
      parseFloat(getComputedStyle(controls).marginTop),
    height: controls.offsetHeight,
    stuckTop: STUCK_TOP,
  };
}
