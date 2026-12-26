import { type RefObject, useLayoutEffect, useState } from "react";

import { SpeedDial, StockMemoEditor } from "../../../components";
import { useAddOrSearchOpener } from "../../../components/AddOrSearchModal/AddOrSearchModal";
import { useAppDispatch } from "../../../redux/hooks";
import { fetchCompanyInfo } from "../../../redux/slices/MemoSlice";
import type { MaterialFact } from "../../../types";
import {
  makeWidthAtLeastQuery,
  useIsNarrowLayout,
  useMediaQuery,
} from "../../../utils/mediaQuery";
import CompanySection from "./CompanySection";
import styles from "./Details.module.scss";
import InventorySection from "./InventorySection";
import MaterialFactDialog from "./MaterialFactDialog";
import NoteSection from "./NoteSection";
import PriceSection from "./PriceSection";
import RecordsSection from "./RecordsSection";
import SummarySection from "./SummarySection";
import { useCompanyInfo } from "./useCompanyInfo";
import { useStockPrices } from "./useStockPrices";
import type { SwipeHandlers } from "./useStockSwipe";

interface Props {
  sid: string;
  headingRef: RefObject<HTMLHeadingElement | null>;

  /** Whether the sections play the animation of a page that opens. */
  isEntering: boolean;

  /** For the sections only: a swipe in a dialog opened from them switches nothing. */
  swipeHandlers: SwipeHandlers | undefined;
}

/**
 * Everything the page shows of one stock, below the header. It lasts for one stay on
 * the stock's page: the page mounts another one, with none of its state, for another
 * stock.
 */
export default function StockContent({
  sid,
  headingRef,
  isEntering,
  swipeHandlers,
}: Props) {
  const dispatch = useAppDispatch();
  const { openAddOrSearch, addOrSearchModal } = useAddOrSearchOpener(sid);
  const isNarrowLayout = useIsNarrowLayout();
  const isTwoColumnLayout =
    useMediaQuery(makeWidthAtLeastQuery("2xl")) && !isNarrowLayout;
  const { chartMode, didQuoteFail, refresh, fetchChartPrices } = useStockPrices(sid);
  const note = useCompanyInfo(sid).companyInfo?.note ?? "";

  // Here and not in the sections, which mount again when the window's width moves them
  // to another column and would lose the text being typed.
  const [isEditingNote, setIsEditingNote] = useState(false);
  const [openedFact, setOpenedFact] = useState<MaterialFact | null>(null);
  const [areAllFactsShown, setAreAllFactsShown] = useState(false);

  // Before the first paint, so the page never flashes a failure of an earlier stay.
  useLayoutEffect(() => void dispatch(fetchCompanyInfo(sid)), [dispatch, sid]);

  const createTradeRecord = (): void => openAddOrSearch("createTradeRecord");
  const priceSection = (
    <PriceSection
      sid={sid}
      headingRef={headingRef}
      chartMode={chartMode}
      onRetryChart={fetchChartPrices}
    />
  );
  const summarySection = (
    <SummarySection
      sid={sid}
      isInSideColumn={isTwoColumnLayout}
      onCreateTradeRecord={createTradeRecord}
    />
  );
  const inventorySection = <InventorySection sid={sid} />;
  const recordsSection = (
    <RecordsSection sid={sid} onCreateTradeRecord={createTradeRecord} />
  );
  const noteSection = <NoteSection sid={sid} onEdit={() => setIsEditingNote(true)} />;
  const companySection = (
    <CompanySection
      sid={sid}
      areAllFactsShown={areAllFactsShown}
      onShowAllFacts={() => setAreAllFactsShown(true)}
      onOpenFact={setOpenedFact}
    />
  );
  return (
    <>
      {isEditingNote && (
        <StockMemoEditor
          sid={sid}
          defaultValue={note}
          hideModal={() => setIsEditingNote(false)}
        />
      )}
      {openedFact && (
        <MaterialFactDialog fact={openedFact} onClose={() => setOpenedFact(null)} />
      )}
      {addOrSearchModal}
      {didQuoteFail && (
        <div className={styles.inline_notice}>
          <span>資料暫時無法更新，畫面顯示的是最近一次取得的資訊。</span>
          <button type="button" onClick={refresh}>
            重試
          </button>
        </div>
      )}
      <div
        className={[
          styles.main,
          isTwoColumnLayout && styles.two_columns,
          isEntering && styles.entering,
        ]
          .filter(Boolean)
          .join(" ")}
        {...swipeHandlers}
      >
        {/* The sections follow the layout in the DOM, not only on screen, so the
            keyboard meets them in the order the user sees. */}
        {isTwoColumnLayout ? (
          <>
            <div className={styles.column}>
              {priceSection}
              {inventorySection}
              {companySection}
            </div>
            <div className={styles.column}>
              {summarySection}
              {recordsSection}
              {noteSection}
            </div>
          </>
        ) : (
          <>
            {priceSection}
            {summarySection}
            {inventorySection}
            {recordsSection}
            {noteSection}
            {companySection}
          </>
        )}
        <SpeedDial defaultSid={sid} />
      </div>
    </>
  );
}
