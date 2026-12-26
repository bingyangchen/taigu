import { type ReactNode, useRef } from "react";
import { flushSync } from "react-dom";

import { Skeleton } from "../../../components";
import RippleButton from "../../../components/Ripple/RippleButton";
import * as Icons from "../../../icons";
import type { MaterialFact } from "../../../types";
import { formatTaiwanDate, parseDateTime } from "../../../utils/date";
import styles from "./CompanySection.module.scss";
import Section, { SectionLoadError, SectionTextButton } from "./Section";
import { useCompanyInfo } from "./useCompanyInfo";

const RECENT_FACT_COUNT = 3;

interface Props {
  sid: string;

  /** Whether it lists every material fact, not only the newest three (STOCK-R10). */
  areAllFactsShown: boolean;
  onShowAllFacts: () => void;
  onOpenFact: (fact: MaterialFact) => void;
}

/** What the company does and its material facts, newest first (STOCK-R9). */
export default function CompanySection({ sid, ...factsProps }: Props) {
  const { companyInfo, status, failure } = useCompanyInfo(sid);

  let content: ReactNode;
  if (status === "loading") {
    content = <Skeleton className={styles.skeleton} />;
  } else if (failure) {
    content = <SectionLoadError text="無法取得公司資料。" failure={failure} />;
  } else {
    content = (
      <>
        <p className={styles.business}>
          {companyInfo?.business ? companyInfo.business : "目前沒有公司業務摘要。"}
        </p>
        <MaterialFacts facts={companyInfo?.material_facts} {...factsProps} />
      </>
    );
  }
  return <Section title="公司與重大消息">{content}</Section>;
}

function MaterialFacts({
  facts = [],
  areAllFactsShown,
  onShowAllFacts,
  onOpenFact,
}: { facts: MaterialFact[] | undefined } & Omit<Props, "sid">) {
  const listRef = useRef<HTMLDivElement>(null);
  const sortedFacts = [...facts].sort(
    (a, b) =>
      parseDateTime(b.date_time).getTime() - parseDateTime(a.date_time).getTime(),
  );
  const shownFacts = areAllFactsShown
    ? sortedFacts
    : sortedFacts.slice(0, RECENT_FACT_COUNT);

  // The button leaves with the click, so focus moves to the first fact it revealed
  // instead of falling back to the page.
  const showAllFacts = (): void => {
    flushSync(onShowAllFacts);
    const firstRevealed = listRef.current?.children[RECENT_FACT_COUNT];
    if (firstRevealed instanceof HTMLElement) firstRevealed.focus();
  };

  if (shownFacts.length === 0) {
    return <div className={styles.no_facts}>目前沒有重大消息</div>;
  }
  return (
    <>
      <div ref={listRef} className={styles.fact_list}>
        {shownFacts.map((fact, index) => (
          <RippleButton
            key={`${fact.date_time}-${index}`}
            className={styles.fact_row}
            onClick={() => onOpenFact(fact)}
          >
            <time dateTime={fact.date_time}>{formatTaiwanDate(fact.date_time)}</time>
            <span className={styles.fact_title}>{fact.title}</span>
            <Icons.IconChevronRight sideLength="14" />
          </RippleButton>
        ))}
      </div>
      {shownFacts.length < sortedFacts.length && (
        <SectionTextButton className={styles.show_all} onClick={showAllFacts}>
          顯示全部 {sortedFacts.length} 則
        </SectionTextButton>
      )}
    </>
  );
}
