// How far the page has to scroll in one direction before detached controls hide or
// show, so a small jitter of the finger does not toggle them.
const HIDE_DISTANCE = 8;
const SHOW_DISTANCE = 12;

/**
 * `inFlow` keeps the controls in the page flow; `shown` and `hidden` detach them,
 * stuck to the top of the viewport, either visible or slid out of view.
 */
export type ControlsPlacement = "inFlow" | "shown" | "hidden";

export interface ControlsState {
  placement: ControlsPlacement;
  shouldAnimate: boolean;
  upwardDistance: number;
  downwardDistance: number;
}

/** The controls' geometry in viewport pixels after the latest scroll. */
export interface ControlsLayout {
  /** The top of the controls' box where the page flow puts it. */
  flowTop: number;
  height: number;
  /** The top of the controls' box while detached and shown. */
  stuckTop: number;
}

export const initialControlsState: ControlsState = {
  placement: "inFlow",
  shouldAnimate: false,
  upwardDistance: 0,
  downwardDistance: 0,
};

/**
 * The state for a position the page jumped to rather than scrolled to, such as one
 * restored after Back: in the flow where the flow puts the controls in place, else
 * hidden, so the result does not depend on where the jump came from.
 */
export function makeRestoredControlsState(layout: ControlsLayout): ControlsState {
  return layout.flowTop >= layout.stuckTop
    ? initialControlsState
    : { ...initialControlsState, placement: "hidden" };
}

/** Returns `state` itself when nothing changes. */
export function makeNextControlsState(
  state: ControlsState,
  layout: ControlsLayout,
  scrollDelta: number,
): ControlsState {
  // Shown controls reach this point exactly where they are stuck, so they rejoin the
  // flow without moving.
  if (layout.flowTop >= layout.stuckTop) {
    return state.placement === "inFlow" ? state : initialControlsState;
  }

  if (state.placement === "inFlow") {
    // Waits until the flow has carried the controls out of view, so detaching them
    // hidden does not move anything on screen.
    return layout.flowTop + layout.height <= 0
      ? { ...initialControlsState, placement: "hidden" }
      : state;
  }

  if (scrollDelta > 0) {
    const downwardDistance = state.downwardDistance + scrollDelta;
    if (state.placement === "shown" && downwardDistance >= HIDE_DISTANCE) {
      return { ...initialControlsState, placement: "hidden", shouldAnimate: true };
    }
    return { ...state, upwardDistance: 0, downwardDistance };
  }
  if (scrollDelta < 0) {
    const upwardDistance = state.upwardDistance - scrollDelta;
    if (state.placement === "hidden" && upwardDistance >= SHOW_DISTANCE) {
      return { ...initialControlsState, placement: "shown", shouldAnimate: true };
    }
    return { ...state, upwardDistance, downwardDistance: 0 };
  }
  return state;
}
