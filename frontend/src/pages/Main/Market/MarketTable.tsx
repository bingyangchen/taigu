import * as VisuallyHidden from "@radix-ui/react-visually-hidden";
import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { Skeleton } from "../../../components";
import Ripple from "../../../components/Ripple/Ripple";
import { useRipple } from "../../../components/Ripple/useRipple";
import * as Icons from "../../../icons";
import type { MarketSort, MarketSortKey, MarketTab } from "../../../types";
import { formatHeldShares } from "../../../utils/recordEditor";
import {
  formatClose,
  formatVolumeLots,
  formatXirr,
  getChangeTone,
  getReturnTone,
  type MarketRow,
  SKELETON_ROW_COUNT,
  toneToChangeWord,
} from "./marketRow";
import styles from "./MarketTable.module.scss";

type ColumnKey = "stock" | "price" | "shares" | "marketValue" | "xirr" | "volume";

const tabToColumnKeys: Record<MarketTab, ColumnKey[]> = {
  holding: ["stock", "price", "shares", "marketValue", "xirr"],
  favorites: ["stock", "price", "volume"],
};

// The price column holds two headers, 價格 and 漲跌, each sorting by its own value.
const columnKeyToHeader: Record<
  Exclude<ColumnKey, "price">,
  { sortKey: MarketSortKey; label: string }
> = {
  stock: { sortKey: "name", label: "股票" },
  shares: { sortKey: "shares", label: "庫存" },
  marketValue: { sortKey: "marketValue", label: "市值" },
  xirr: { sortKey: "xirr", label: "年化報酬率" },
  volume: { sortKey: "volume", label: "成交量（張）" },
};

interface Props {
  tab: MarketTab;
  rows: MarketRow[];
  isLoading: boolean;
  sort: MarketSort;
  onSortChange: (key: MarketSortKey) => void;
  makeDetailPath: (sid: string) => string;
}

export default function MarketTable({
  tab,
  rows,
  isLoading,
  sort,
  onSortChange,
  makeDetailPath,
}: Props) {
  const navigate = useNavigate();
  const { rippleProps, startRipple } = useRipple();
  // The row whose ripple runs: the table keeps one ripple, drawn in that row.
  const [rippleSid, setRippleSid] = useState<string | null>(null);
  const columnKeys = tabToColumnKeys[tab];

  // 漲跌 sorts by the size of the move, which is neither ascending nor descending in
  // the signed values the column shows.
  const getAriaSort = (
    keys: MarketSortKey[],
  ): "ascending" | "descending" | "other" | undefined => {
    if (!keys.includes(sort.key)) return undefined;
    if (sort.key === "fluct") return "other";
    return sort.direction === "asc" ? "ascending" : "descending";
  };

  const renderSortButton = (key: MarketSortKey, label: string): React.ReactNode => (
    <button
      className={styles.sort_button}
      type="button"
      data-sorted={sort.key === key ? sort.direction : undefined}
      title={key === "fluct" ? "依今日漲跌幅的大小排序" : undefined}
      onClick={() => onSortChange(key)}
    >
      <Icons.IconSortArrows />
      {label}
    </button>
  );

  const renderHeaderCell = (columnKey: ColumnKey): React.ReactNode => {
    if (columnKey === "price") {
      return (
        <th key={columnKey} scope="col" aria-sort={getAriaSort(["price", "fluct"])}>
          <span className={styles.header_pair}>
            {renderSortButton("price", "價格")}
            <span aria-hidden="true">／</span>
            {renderSortButton("fluct", "漲跌")}
          </span>
        </th>
      );
    }
    const { sortKey, label } = columnKeyToHeader[columnKey];
    return (
      <th key={columnKey} scope="col" aria-sort={getAriaSort([sortKey])}>
        {renderSortButton(sortKey, label)}
      </th>
    );
  };

  const renderCell = (columnKey: ColumnKey, row: MarketRow): React.ReactNode => {
    switch (columnKey) {
      case "stock":
        return (
          <th key={columnKey} scope="row">
            <div className={styles.stock_cell}>
              <Link
                className={styles.stock_link}
                to={makeDetailPath(row.sid)}
                title={row.name}
                onClick={(event) => {
                  // A plain click is left to the row, which shows its ripple first; a
                  // click that opens a new tab or window stays the browser's.
                  if (
                    event.button !== 0 ||
                    event.metaKey ||
                    event.ctrlKey ||
                    event.shiftKey ||
                    event.altKey
                  ) {
                    return;
                  }
                  event.preventDefault();
                }}
              >
                {row.name}
              </Link>
              {rippleSid === row.sid && rippleProps && <Ripple {...rippleProps} />}
              <span className={styles.stock_meta}>
                <span>{row.sid}</span>
                {row.planText && (
                  <span className={styles.plan_hint}>{row.planText}</span>
                )}
              </span>
            </div>
          </th>
        );
      case "price": {
        const tone = getChangeTone(row);
        return (
          <td key={columnKey}>
            <div className={styles.price_cell}>
              <strong>{formatClose(row.close)}</strong>
              <span className={styles[tone]}>
                {row.close !== null && toneToChangeWord[tone] && (
                  <VisuallyHidden.Root>{toneToChangeWord[tone]}</VisuallyHidden.Root>
                )}
                {row.changeText}
              </span>
            </div>
          </td>
        );
      }
      case "shares":
        return <td key={columnKey}>{formatHeldShares(row.shares)}</td>;
      case "marketValue":
        return (
          <td key={columnKey}>
            {row.marketValue === null
              ? "--"
              : Math.round(row.marketValue).toLocaleString()}
          </td>
        );
      case "xirr":
        return (
          <td key={columnKey} className={styles[getReturnTone(row.xirr)]}>
            {formatXirr(row.xirr)}
          </td>
        );
      case "volume":
        return <td key={columnKey}>{formatVolumeLots(row.volume)}</td>;
    }
  };

  const renderSkeletonRows = (): React.ReactNode =>
    Array.from({ length: SKELETON_ROW_COUNT }, (_, index) => (
      <tr key={index} className={styles.skeleton_row}>
        {columnKeys.map((columnKey) =>
          columnKey === "stock" || columnKey === "price" ? (
            <td key={columnKey}>
              <div className={styles.skeleton_cell}>
                <Skeleton width={columnKey === "stock" ? 72 : 64} height={16} />
                <Skeleton width={columnKey === "stock" ? 40 : 88} height={12} />
              </div>
            </td>
          ) : (
            <td key={columnKey}>
              <Skeleton width={56} height={14} />
            </td>
          ),
        )}
      </tr>
    ));

  // The whole row opens the stock once its ripple ends, except right after the user
  // selected text in it, so its numbers stay selectable. Keyboard users reach each row
  // through its link, whose plain click is handed to the row by preventing its default.
  const handleRowClick = (
    event: React.MouseEvent<HTMLTableRowElement>,
    sid: string,
  ) => {
    const control = (event.target as Element).closest("a, button");
    if (control && !event.defaultPrevented) return;
    if (!control && window.getSelection()?.isCollapsed === false) return;
    setRippleSid(sid);
    startRipple(event, () => navigate(makeDetailPath(sid)));
  };

  const hasRowWithoutPrice = !isLoading && rows.some((row) => row.close === null);
  const hasRowWithoutVolume =
    !isLoading &&
    columnKeys.includes("volume") &&
    rows.some((row) => row.close !== null && !row.isDelisted && row.volume === null);

  return (
    <>
      <table className={styles.table}>
        <VisuallyHidden.Root asChild>
          <caption>{tab === "holding" ? "持股" : "關注的股票"}</caption>
        </VisuallyHidden.Root>
        <thead>
          <tr>{columnKeys.map(renderHeaderCell)}</tr>
        </thead>
        <tbody>
          {isLoading
            ? renderSkeletonRows()
            : rows.map((row) => (
                <tr
                  key={row.sid}
                  data-scroll-anchor={`${tab}/${row.sid}`}
                  onClick={(event) => handleRowClick(event, row.sid)}
                >
                  {columnKeys.map((columnKey) => renderCell(columnKey, row))}
                </tr>
              ))}
        </tbody>
      </table>
      {(hasRowWithoutPrice || hasRowWithoutVolume) && (
        <p className={styles.table_note}>
          {hasRowWithoutPrice &&
            "「--」表示還沒有取得這檔股票的價格，價格更新後就會顯示。"}
          {hasRowWithoutVolume && "成交量的「--」表示這檔股票目前還沒有成交。"}
        </p>
      )}
    </>
  );
}
