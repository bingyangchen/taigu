import React, { useState } from "react";
import { useNavigate } from "react-router-dom";

import {
  CashDividendRecordEditor,
  StockSearchModal,
  TradePlanEditor,
  TradeRecordEditor,
} from "../../components";
import Env from "../../utils/env";
import { useIsNarrowLayout } from "../../utils/mediaQuery";

export type AddOrSearchModalName =
  | "createTradeRecord"
  | "createCashDividendRecord"
  | "createTradePlan"
  | "search";

// Where each one opens in the narrow layout: the editors' pages (REC-R11) and the
// search page (MKT-R17).
const nameToNarrowPath: Record<AddOrSearchModalName, string> = {
  createTradeRecord: "records/trade/new",
  createCashDividendRecord: "records/cash-dividend/new",
  createTradePlan: "plans/new",
  search: "search",
};

interface Props {
  modalName: AddOrSearchModalName;
  hideModal: () => void;
}

export default function AddOrSearchModal({ modalName, hideModal }: Props) {
  switch (modalName) {
    case "createTradeRecord":
      return <TradeRecordEditor hideModal={hideModal} />;
    case "createCashDividendRecord":
      return <CashDividendRecordEditor hideModal={hideModal} />;
    case "createTradePlan":
      return <TradePlanEditor hideModal={hideModal} />;
    case "search":
      return <StockSearchModal hideModal={hideModal} />;
  }
}

/**
 * Opens a new record's or plan's editor as REC-R11 says, or the stock search as
 * MKT-R17 says: as its page in the narrow layout, and as a modal in the wide one,
 * which the caller renders as `addOrSearchModal`.
 */
export function useAddOrSearchOpener(): {
  openAddOrSearch: (name: AddOrSearchModalName) => void;
  addOrSearchModal: React.ReactNode;
} {
  const navigate = useNavigate();
  const isNarrowLayout = useIsNarrowLayout();
  const [openedName, setOpenedName] = useState<AddOrSearchModalName | null>(null);
  const openAddOrSearch = (name: AddOrSearchModalName): void => {
    if (isNarrowLayout) {
      navigate(`${Env.frontendRootPath}${nameToNarrowPath[name]}`);
      return;
    }
    setOpenedName(name);
  };
  return {
    openAddOrSearch,
    addOrSearchModal: openedName && (
      <AddOrSearchModal modalName={openedName} hideModal={() => setOpenedName(null)} />
    ),
  };
}
