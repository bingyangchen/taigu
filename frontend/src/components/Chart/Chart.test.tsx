import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";

import Chart from "./Chart";
import { leaveChart } from "./leaveChart";

// leaveChart.test.tsx checks what leaving does to a real chart.
vi.mock("./leaveChart", () => ({ leaveChart: vi.fn() }));

type Handler = () => void;

// Stands in for the ECharts instance that echarts-for-react hands to onChartReady.
function makeFakeInstance(dom: HTMLElement) {
  const eventToHandlers = new Map<string, Set<Handler>>();
  return {
    getDom: () => dom,
    isDisposed: () => false,
    on: (event: string, handler: Handler) => {
      const handlers = eventToHandlers.get(event) ?? new Set<Handler>();
      handlers.add(handler);
      eventToHandlers.set(event, handlers);
    },
    off: (event: string, handler: Handler) => {
      eventToHandlers.get(event)?.delete(handler);
    },
    emit: (event: string) => {
      for (const handler of eventToHandlers.get(event) ?? []) handler();
    },
  };
}

let instance: ReturnType<typeof makeFakeInstance> | null = null;

vi.mock("echarts-for-react", async () => {
  const { useEffect, useRef } = await import("react");
  return {
    default: function FakeReactECharts({
      onChartReady,
    }: {
      onChartReady: (chart: unknown) => void;
    }) {
      const domRef = useRef<HTMLDivElement>(null);

      // Like echarts-for-react, calls onChartReady once, when the chart starts.
      const onChartReadyRef = useRef(onChartReady);
      useEffect(() => {
        if (!domRef.current) return;
        instance = makeFakeInstance(domRef.current);
        onChartReadyRef.current(instance);
      }, []);
      return (
        <div ref={domRef} data-testid="chart">
          <canvas data-testid="canvas" />
        </div>
      );
    },
  };
});

beforeEach(() => {
  instance = null;
  vi.mocked(leaveChart).mockClear();
});

function renderChartWithOutside() {
  const onChartReady = vi.fn();
  render(
    <>
      <Chart option={{}} onChartReady={onChartReady} />
      <button>outside</button>
    </>,
  );
  if (!instance) throw new Error("Expected the chart to be ready");
  return { chart: instance, onChartReady };
}

test("leaves the chart when the user presses outside a shown tooltip", () => {
  // A touch never leaves the chart, so without this the tooltip, axis pointer and
  // highlighted point stay after a tap.
  const { chart } = renderChartWithOutside();
  chart.emit("showTip");
  fireEvent.pointerDown(screen.getByRole("button", { name: "outside" }));
  expect(leaveChart).toHaveBeenCalledExactlyOnceWith(chart, expect.any(Event));
});

test("leaves the tooltip to ECharts when the press is on the chart", () => {
  // A press on the chart moves the tooltip to the pressed point.
  const { chart } = renderChartWithOutside();
  chart.emit("showTip");
  fireEvent.pointerDown(screen.getByTestId("canvas"));
  expect(leaveChart).not.toHaveBeenCalled();
});

test("does nothing on a press outside while no tooltip is shown", () => {
  // Most presses, such as those that scroll the page, find no tooltip to close.
  const { chart } = renderChartWithOutside();
  const outside = screen.getByRole("button", { name: "outside" });
  fireEvent.pointerDown(outside);
  chart.emit("showTip");
  chart.emit("hideTip");
  fireEvent.pointerDown(outside);
  expect(leaveChart).not.toHaveBeenCalled();
});

test("still calls the caller's onChartReady", () => {
  const { chart, onChartReady } = renderChartWithOutside();
  expect(onChartReady).toHaveBeenCalledWith(chart);
});
