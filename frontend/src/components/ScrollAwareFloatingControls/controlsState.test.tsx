/** @vitest-environment node */

import { describe, expect, test } from "vitest";

import {
  type ControlsLayout,
  type ControlsState,
  initialControlsState,
  makeNextControlsState,
} from "./controlsState";

const HEIGHT = 48;
const STUCK_TOP = 18;

function makeLayout(flowTop: number): ControlsLayout {
  return { flowTop, height: HEIGHT, stuckTop: STUCK_TOP };
}

function makeState(placement: ControlsState["placement"]): ControlsState {
  return { ...initialControlsState, placement };
}

/** Applies each scroll step in turn, starting from `state` at `flowTop`. */
function scroll(
  state: ControlsState,
  flowTop: number,
  deltas: number[],
): ControlsState {
  let current = state;
  let currentFlowTop = flowTop;
  for (const delta of deltas) {
    currentFlowTop -= delta;
    current = makeNextControlsState(current, makeLayout(currentFlowTop), delta);
  }
  return current;
}

describe("in the page flow", () => {
  test("stays in the flow while any part of it is still in view", () => {
    const state = makeState("inFlow");

    expect(makeNextControlsState(state, makeLayout(-HEIGHT + 1), 10)).toBe(state);
  });

  test("detaches hidden, without animating, once the flow carries it out of view", () => {
    expect(
      makeNextControlsState(makeState("inFlow"), makeLayout(-HEIGHT), 10),
    ).toMatchObject({ placement: "hidden", shouldAnimate: false });
  });

  test("detaches hidden out of view even after a jump upward", () => {
    // A restored position after Back can land deep in the list from a deeper page.
    expect(
      makeNextControlsState(makeState("inFlow"), makeLayout(-500), -300),
    ).toMatchObject({ placement: "hidden" });
  });

  test("ignores scrolling up while it is still in view", () => {
    expect(scroll(makeState("inFlow"), 0, [-6, -6, -6])).toMatchObject({
      placement: "inFlow",
    });
  });
});

describe("rejoining the page flow", () => {
  test("keeps shown controls stuck until the flow reaches where they are stuck", () => {
    // Rejoining any earlier would jump the shown controls up from where they are stuck.
    expect(
      makeNextControlsState(makeState("shown"), makeLayout(STUCK_TOP - 1), -6),
    ).toMatchObject({ placement: "shown" });
    expect(
      makeNextControlsState(makeState("shown"), makeLayout(STUCK_TOP), -6),
    ).toMatchObject({ placement: "inFlow", shouldAnimate: false });
  });

  test("puts hidden controls back in the flow, without animating", () => {
    expect(
      makeNextControlsState(makeState("hidden"), makeLayout(STUCK_TOP + 30), -100),
    ).toMatchObject({ placement: "inFlow", shouldAnimate: false });
  });
});

describe("detached", () => {
  test("shows, animated, after scrolling up 12 pixels", () => {
    const hidden = makeState("hidden");

    expect(scroll(hidden, -500, [-6, -5])).toMatchObject({ placement: "hidden" });
    expect(scroll(hidden, -500, [-6, -6])).toMatchObject({
      placement: "shown",
      shouldAnimate: true,
    });
  });

  test("hides, animated, after scrolling down 8 pixels", () => {
    const shown = makeState("shown");

    expect(scroll(shown, -500, [4, 3])).toMatchObject({ placement: "shown" });
    expect(scroll(shown, -500, [4, 4])).toMatchObject({
      placement: "hidden",
      shouldAnimate: true,
    });
  });

  test("starts counting again when the direction changes", () => {
    expect(scroll(makeState("hidden"), -500, [-6, 4, -6])).toMatchObject({
      placement: "hidden",
    });
  });

  test("hides in the band where the flow position is partly in view", () => {
    // Between the stuck position and out of view, shown controls still follow the
    // scroll direction instead of jumping to the flow position.
    expect(scroll(makeState("shown"), 0, [4, 4])).toMatchObject({
      placement: "hidden",
    });
  });
});

test("returns the same state when nothing changes", () => {
  const state = makeState("shown");

  expect(makeNextControlsState(state, makeLayout(-500), 0)).toBe(state);
});
