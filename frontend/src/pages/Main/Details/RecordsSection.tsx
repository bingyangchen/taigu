import type { ComponentType, ReactNode } from "react";

import { Button, Skeleton } from "../../../components";
import RippleLink from "../../../components/Ripple/RippleLink";
import * as Icons from "../../../icons";
import { useAppSelector } from "../../../redux/hooks";
import {
  type AccountDataKind,
  type LoadStatus,
  useLoadStatus,
} from "../../../redux/slices/LoadStatusSlice";
import { COLORS } from "../../../styles/tokens";
import Env from "../../../utils/env";
import { useIsNarrowLayout } from "../../../utils/mediaQuery";
import styles from "./RecordsSection.module.scss";
import Section, { SectionLoadError } from "./Section";
import { useStockRecordCount } from "./useStockRecordCount";

const TRADE_PLANS_DATA_KINDS: AccountDataKind[] = ["tradePlans"];

interface Props {
  sid: string;
  onCreateTradeRecord: () => void;
}

/** Leads to the user's records and trade plans of the stock (STOCK-R8). */
export default function RecordsSection({ sid, onCreateTradeRecord }: Props) {
  const isNarrowLayout = useIsNarrowLayout();
  const { recordCount, status: recordsStatus } = useStockRecordCount(sid);
  const tradePlansLoad = useLoadStatus(TRADE_PLANS_DATA_KINDS);
  const tradePlanCount = useAppSelector(
    (rootState) =>
      rootState.tradePlan.tradePlans.filter((plan) => plan.sid === sid).length,
  );
  return (
    <Section title="紀錄與計畫">
      <div className={styles.link_list}>
        <LinkRow
          path={`records?sid=${sid}`}
          Icon={Icons.IconClockHistory}
          label="歷史紀錄"
          status={recordsStatus}
          countText={recordCount > 0 ? `${recordCount} 筆` : "尚無紀錄"}
        />
        <LinkRow
          path={`plans?sid=${sid}`}
          Icon={Icons.IconThumbtack}
          label="買賣計畫"
          status={tradePlansLoad.status}
          countText={tradePlanCount > 0 ? `${tradePlanCount} 個` : "尚無計畫"}
        />
      </div>
      {/* A failed record load offers its retry in the summary; the plans, which only
          this section shows, offer theirs here. */}
      {tradePlansLoad.failure && (
        <SectionLoadError
          text="無法取得你的買賣計畫。"
          failure={tradePlansLoad.failure}
        />
      )}
      {/* The narrow layout adds a record from the speed dial instead. */}
      {!isNarrowLayout && recordsStatus === "ready" && recordCount > 0 && (
        <Button
          variant="light"
          size="l"
          className={styles.add_record}
          onClick={onCreateTradeRecord}
        >
          <Icons.IconPlus sideLength="14" />
          新增交易紀錄
        </Button>
      )}
    </Section>
  );
}

function LinkRow({
  path,
  Icon,
  label,
  status,
  countText,
}: {
  path: string;
  Icon: ComponentType<{ sideLength?: string; color?: string }>;
  label: string;
  status: LoadStatus;
  countText: string;
}) {
  let count: ReactNode = countText;
  if (status === "loading") count = <Skeleton className={styles.count_skeleton} />;
  else if (status === "failed") count = "無法取得";
  return (
    <RippleLink to={`${Env.frontendRootPath}${path}`} className={styles.link_row}>
      <Icon sideLength="20" color={COLORS.textPrimary} />
      <span>{label}</span>
      <span className={styles.link_count}>{count}</span>
      <Icons.IconChevronRight sideLength="14" />
    </RippleLink>
  );
}
