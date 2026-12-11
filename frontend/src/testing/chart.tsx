import type { EChartsOption } from "echarts";
import { type CSSProperties, type ReactElement, useLayoutEffect, useRef } from "react";

const elementToOption = new Map<HTMLDivElement, EChartsOption>();

/**
 * Stands in for echarts-for-react, whose charts draw on a canvas that jsdom lacks. A
 * test file mocks the module with this one:
 *
 * ```ts
 * vi.mock("echarts-for-react", () => import("../../testing/chart"));
 * ```
 *
 * Each chart then renders a `data-testid="chart"` element in place of the canvas and
 * keeps the last option the page gave it, which `getChartOption` reads. It draws
 * nothing and calls no `onChartReady`.
 */
export default function FakeReactECharts({
  option,
  className,
  style,
}: {
  option: EChartsOption;
  className?: string;
  style?: CSSProperties;
}): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (ref.current) elementToOption.set(ref.current, option);
  });
  useLayoutEffect(() => {
    const element = ref.current;
    return () => {
      if (element) elementToOption.delete(element);
    };
  }, []);

  // The class echarts-for-react gives its element, which pages look for.
  return (
    <div
      ref={ref}
      className={["echarts-for-react", className].filter(Boolean).join(" ")}
      style={style}
      data-testid="chart"
    />
  );
}

/**
 * The option of the one chart inside `container`, or null when it has none. Throws
 * when it has more than one, since the test would not know which it read.
 */
export function queryChartOption(
  container: Element = document.body,
): EChartsOption | null {
  const options = [...elementToOption]
    .filter(([element]) => container.contains(element))
    .map(([, option]) => option);
  if (options.length > 1) {
    throw new Error(`Found ${options.length} charts; pass the container of one`);
  }
  return options[0] ?? null;
}

/** Like `queryChartOption`, but throws when `container` has no chart. */
export function getChartOption(container: Element = document.body): EChartsOption {
  const option = queryChartOption(container);
  if (option === null) throw new Error("Found no chart");
  return option;
}
