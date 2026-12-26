import type { EChartsOption } from "echarts";

import Chart from "../Chart/Chart";
import styles from "./MarketIndexChart.module.scss";

interface Props {
  label: string;
  option: EChartsOption;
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
