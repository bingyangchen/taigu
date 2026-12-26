import Chart from "../Chart/Chart";
import type { ChartOption } from "../Chart/echarts";
import styles from "./MarketIndexChart.module.scss";

interface Props {
  label: string;
  option: ChartOption;
}

export default function MarketIndexChart({ label, option }: Props) {
  return (
    <div aria-label={label} className={styles.chart} role="img">
      <Chart
        option={option}
        style={{ height: "100%", width: "100%" }}
        notMerge={true}
      />
    </div>
  );
}
