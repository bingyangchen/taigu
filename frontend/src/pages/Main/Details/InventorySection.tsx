import { memo } from "react";

import { InventoryHistogram } from "../../../components";
import { useAppSelector } from "../../../redux/hooks";
import { selectAccountLedger } from "../../../redux/slices/TradeRecordSlice";
import styles from "./InventorySection.module.scss";
import Section from "./Section";

/** STOCK-R7 */
function InventorySection({ sid }: { sid: string }) {
  const inventory = useAppSelector(selectAccountLedger).sidInventoryMap[sid];
  if (!inventory) return null;
  return (
    <Section title="庫存分佈">
      <div className={styles.histogram}>
        <InventoryHistogram lots={inventory} />
      </div>
    </Section>
  );
}

// The chart draws again whenever it renders.
export default memo(InventorySection);
