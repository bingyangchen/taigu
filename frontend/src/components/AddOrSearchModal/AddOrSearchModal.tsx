import React, { useState } from "react";

import { useIsNarrowLayout } from "../../utils/mediaQuery";
import CashDividendRecordEditor from "../CashDividendRecordEditor/CashDividendRecordEditor";
import StockSearchModal from "../StockSearchModal/StockSearchModal";
import TradePlanEditor from "../TradePlanEditor/TradePlanEditor";
import TradeRecordEditor from "../TradeRecordEditor/TradeRecordEditor";
import type { AddOrSearchModalName } from "./addOrSearchPath";
import { useAddOrSearchPageOpener } from "./useAddOrSearchPageOpener";

export type { AddOrSearchModalName };

interface Props {
  modalName: AddOrSearchModalName;
  hideModal: () => void;

  /** The stock an editor opens with. */
  defaultSid?: string;
}

export default function AddOrSearchModal({ modalName, hideModal, defaultSid }: Props) {
  switch (modalName) {
    case "createTradeRecord":
      return <TradeRecordEditor defaultSid={defaultSid} hideModal={hideModal} />;
    case "createCashDividendRecord":
      return <CashDividendRecordEditor defaultSid={defaultSid} hideModal={hideModal} />;
    case "createTradePlan":
      return <TradePlanEditor defaultSid={defaultSid} hideModal={hideModal} />;
    case "search":
      return <StockSearchModal hideModal={hideModal} />;
  }
}

/**
 * Opens a new record's or plan's editor as REC-R11 says, or the stock search as
 * MKT-R17 says: as its page in the narrow layout, and as a modal in the wide one,
 * which the caller renders as `addOrSearchModal`. An editor opens with `defaultSid`.
 */
export function useAddOrSearchOpener(defaultSid?: string): {
  openAddOrSearch: (name: AddOrSearchModalName) => void;
  addOrSearchModal: React.ReactNode;
} {
  const openAddOrSearchPage = useAddOrSearchPageOpener(defaultSid);
  const isNarrowLayout = useIsNarrowLayout();
  const [openedName, setOpenedName] = useState<AddOrSearchModalName | null>(null);
  const openAddOrSearch = (name: AddOrSearchModalName): void => {
    if (isNarrowLayout) {
      openAddOrSearchPage(name);
      return;
    }
    setOpenedName(name);
  };
  return {
    openAddOrSearch,
    addOrSearchModal: openedName && (
      <AddOrSearchModal
        modalName={openedName}
        defaultSid={defaultSid}
        hideModal={() => setOpenedName(null)}
      />
    ),
  };
}
