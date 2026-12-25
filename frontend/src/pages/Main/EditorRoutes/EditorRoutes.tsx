import React, { useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";

import {
  CashDividendRecordEditor,
  FormPageShell,
  HandlingFeeDiscountEditor,
  TradePlanEditor,
  TradeRecordEditor,
} from "../../../components";
import { useAppSelector } from "../../../redux/hooks";
import Env from "../../../utils/env";
import { navigateBack } from "../../../utils/router";

function useCloseEditor(fallbackPath: string): () => void {
  const navigate = useNavigate();
  const location = useLocation();
  return () => navigateBack({ location, navigate }, fallbackPath);
}

/**
 * The item whose id is in the URL, as the store has it. From when the user confirms
 * deleting it on this page, the page holds on to it: the store drops a deleted item
 * before the browser has gone back, and until then the page still shows the editor.
 */
function useEditorTarget<Item extends { id: number | string }>(
  items: Item[],
  id: string | undefined,
): { target: Item | undefined; holdTarget: () => void } {
  const [heldItem, setHeldItem] = useState<Item>();
  const storedItem = items.find((item) => item.id.toString() === id);
  return {
    target: storedItem ?? (heldItem?.id.toString() === id ? heldItem : undefined),
    holdTarget: () => setHeldItem(storedItem),
  };
}

function MissingEditorTarget({
  title,
  fallbackPath,
}: {
  title: string;
  fallbackPath: string;
}) {
  const closeEditor = useCloseEditor(fallbackPath);
  return (
    <FormPageShell title={title} backHint="返回" onBack={closeEditor}>
      找不到這筆資料，可能已經被刪除或尚未載入完成。
    </FormPageShell>
  );
}

export function TradeRecordCreateRoute(): React.ReactElement {
  const [searchParams] = useSearchParams();
  const closeEditor = useCloseEditor(`${Env.frontendRootPath}records`);
  return (
    <TradeRecordEditor
      defaultSid={searchParams.get("sid") ?? undefined}
      hideModal={closeEditor}
      presentation="page"
    />
  );
}

export function TradeRecordEditRoute(): React.ReactElement {
  const { recordId } = useParams();
  const { target: record, holdTarget } = useEditorTarget(
    useAppSelector((state) => state.tradeRecord.tradeRecords),
    recordId,
  );
  const closeEditor = useCloseEditor(`${Env.frontendRootPath}records`);

  if (!record) {
    return (
      <MissingEditorTarget
        title="編輯交易紀錄"
        fallbackPath={`${Env.frontendRootPath}records`}
      />
    );
  }
  return (
    <TradeRecordEditor
      record={record}
      hideModal={closeEditor}
      onDeleteStart={holdTarget}
      presentation="page"
    />
  );
}

export function CashDividendRecordCreateRoute(): React.ReactElement {
  const [searchParams] = useSearchParams();
  const closeEditor = useCloseEditor(`${Env.frontendRootPath}records`);
  return (
    <CashDividendRecordEditor
      defaultSid={searchParams.get("sid") ?? undefined}
      hideModal={closeEditor}
      presentation="page"
    />
  );
}

export function CashDividendRecordEditRoute(): React.ReactElement {
  const { recordId } = useParams();
  const { target: record, holdTarget } = useEditorTarget(
    useAppSelector((state) => state.cashDividend.cashDividendRecords),
    recordId,
  );
  const closeEditor = useCloseEditor(`${Env.frontendRootPath}records`);

  if (!record) {
    return (
      <MissingEditorTarget
        title="編輯現金股利"
        fallbackPath={`${Env.frontendRootPath}records`}
      />
    );
  }
  return (
    <CashDividendRecordEditor
      record={record}
      hideModal={closeEditor}
      onDeleteStart={holdTarget}
      presentation="page"
    />
  );
}

export function TradePlanCreateRoute(): React.ReactElement {
  const [searchParams] = useSearchParams();
  const closeEditor = useCloseEditor(`${Env.frontendRootPath}plans`);
  return (
    <TradePlanEditor
      defaultSid={searchParams.get("sid") ?? undefined}
      hideModal={closeEditor}
      presentation="page"
    />
  );
}

export function TradePlanEditRoute(): React.ReactElement {
  const { planId } = useParams();
  const { target: plan, holdTarget } = useEditorTarget(
    useAppSelector((state) => state.tradePlan.tradePlans),
    planId,
  );
  const closeEditor = useCloseEditor(`${Env.frontendRootPath}plans`);

  if (!plan) {
    return (
      <MissingEditorTarget
        title="編輯買賣計畫"
        fallbackPath={`${Env.frontendRootPath}plans`}
      />
    );
  }
  return (
    <TradePlanEditor
      plan={plan}
      hideModal={closeEditor}
      onDeleteStart={holdTarget}
      presentation="page"
    />
  );
}

export function HandlingFeeDiscountCreateRoute(): React.ReactElement {
  const closeEditor = useCloseEditor(`${Env.frontendRootPath}handling-fee`);
  return <HandlingFeeDiscountEditor hideModal={closeEditor} presentation="page" />;
}

export function HandlingFeeDiscountEditRoute(): React.ReactElement {
  const { discountId } = useParams();
  const { target: discount, holdTarget } = useEditorTarget(
    useAppSelector((state) => state.handlingFeeDiscount.handlingFeeDiscountRecords),
    discountId,
  );
  const closeEditor = useCloseEditor(`${Env.frontendRootPath}handling-fee`);

  if (!discount) {
    return (
      <MissingEditorTarget
        title="編輯折讓紀錄"
        fallbackPath={`${Env.frontendRootPath}handling-fee`}
      />
    );
  }
  return (
    <HandlingFeeDiscountEditor
      record={discount}
      hideModal={closeEditor}
      onDeleteStart={holdTarget}
      presentation="page"
    />
  );
}
