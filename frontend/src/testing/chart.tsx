import type { EChartsOption } from "echarts";
import { type CSSProperties, type ReactElement, useLayoutEffect, useRef } from "react";

const elementToOption = new Map<HTMLDivElement, EChartsOption>();
let renderedOptions: EChartsOption[] = [];

/**
 * Stands in for echarts-for-react, whose charts draw on a canvas that jsdom lacks.
 * `setupTests.ts` mocks the module with this one for every test file; a file that
 * tests the chart component itself mocks it with its own.
 *
 * Each chart renders a `data-testid="chart"` element in place of the canvas and keeps
 * the last option the page gave it, which `getChartOption` reads. It draws nothing
 * and calls no `onChartReady`.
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
    renderedOptions.push(option);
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
 * The option of the one chart inside `container`. Throws when it has none, or more
 * than one, since the test would not know which it read.
 */
export function getChartOption(container: Element = document.body): EChartsOption {
  const options = [...elementToOption]
    .filter(([element]) => container.contains(element))
    .map(([, option]) => option);
  if (options.length !== 1) {
    throw new Error(`Found ${options.length} charts; pass the container of one`);
  }
  return options[0];
}

/**
 * Every option a chart received during the current test, in order, including those
 * of charts no longer on the page, so a test can tell that none was ever drawn.
 */
export function getRenderedChartOptions(): EChartsOption[] {
  return renderedOptions;
}

/** For `setupTests.ts`: starts each test with no rendered option. */
export function forgetRenderedChartOptions(): void {
  renderedOptions = [];
}
