import {
  type KeyboardEvent,
  type MouseEventHandler,
  type ReactElement,
  useId,
  useRef,
  useState,
} from "react";

import * as Icons from "../../icons";
import type { StockQuote } from "../../types";
import { getNextHighlightedIndex, isImeComposing } from "../../utils/keyboard";
import { DELISTED_TEXT, getDailyDirection, isDelisted } from "../../utils/market";
import { addRecentSid, getRecentSids } from "../../utils/recentStocks";
import { useScrollIntoViewAfterCommit } from "../../utils/useScrollIntoViewAfterCommit";
import { useRecentStocks, useStockSearch } from "../../utils/useStockSearch";
import DollarSign from "../DollarSign/DollarSign";
import EmptyState from "../EmptyState/EmptyState";
import Ripple from "../Ripple/Ripple";
import { useRipple } from "../Ripple/useRipple";
import RoundButton from "../RoundButton/RoundButton";
import SearchKeywordInput, {
  type SearchKeywordInputHandle,
} from "../SearchKeywordInput/SearchKeywordInput";
import Skeleton from "../Skeleton/Skeleton";
import { formatStockChange } from "../stockPriceFormat";
import styles from "./StockSearchContent.module.scss";

const DEFAULT_SKELETON_ROW_COUNT = 5;

interface Props {
  variant: "dialog" | "page";
  onClose?: MouseEventHandler;
  onSelectStock: (sid: string) => void;
}

export default function StockSearchContent({ variant, onClose, onSelectStock }: Props) {
  const [searchKeyword, setSearchKeyword] = useState("");
  const search = useStockSearch(searchKeyword);
  const recentStocks = useRecentStocks();
  const list = search ?? recentStocks;
  const stocks = list.status === "ready" ? list.stocks : [];

  // The dialog highlights the first stock so that Enter opens it at once. The page
  // waits for an arrow key, because a highlighted row on a touch screen looks like a
  // tap that got stuck. `movedIndex` is null until the user moves the highlight.
  const [movedIndex, setMovedIndex] = useState<number | null>(null);
  const defaultIndex = variant === "dialog" && stocks.length > 0 ? 0 : -1;
  const highlightedIndex = movedIndex ?? defaultIndex;
  const optionIdPrefix = useId();
  const getOptionId = (index: number): string => `${optionIdPrefix}-${index}`;
  const scrollIntoViewAfterCommit = useScrollIntoViewAfterCommit();

  // The skeleton first stands for the recently picked stocks. The dialog is as tall as
  // its rows, so it keeps their number while it searches. The page searches with a few
  // rows, which brings a page the user scrolled back to the top.
  const [skeletonRowCount, setSkeletonRowCount] = useState(
    () => getRecentSids().length || DEFAULT_SKELETON_ROW_COUNT,
  );

  // A clicked row shows its ripple before it opens the stock; the list keeps one
  // ripple, drawn in that row. A row picked with Enter opens at once.
  const { rippleProps, startRipple } = useRipple();
  const [rippleSid, setRippleSid] = useState<string | null>(null);

  const selectStock = (sid: string): void => {
    addRecentSid(sid);
    onSelectStock(sid);
  };

  const activeOptionId =
    highlightedIndex < 0 ? undefined : getOptionId(highlightedIndex);

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (isImeComposing(event) || stocks.length === 0) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const nextIndex = getNextHighlightedIndex(
        highlightedIndex,
        event.key === "ArrowDown" ? 1 : -1,
        stocks.length,
      );
      setMovedIndex(nextIndex);
      scrollIntoViewAfterCommit(getOptionId(nextIndex));
    } else if (event.key === "Enter" && highlightedIndex >= 0) {
      event.preventDefault();
      selectStock(stocks[highlightedIndex].sid);
    }
  };

  const searchInputRef = useRef<SearchKeywordInputHandle>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const handleRetry = (retry: () => void): void => {
    // 「重試」 goes away once it is pressed, and the keys that pick a stock work from
    // the search box. A tap never focuses the button (see `onMouseDown` below), so it
    // does not open a phone's keyboard.
    if (listRef.current?.contains(document.activeElement)) {
      searchInputRef.current?.focus();
    }
    retry();
  };

  const searchInput = (
    <SearchKeywordInput
      ref={searchInputRef}
      placeholder="輸入證券代號或名稱"
      keyword={searchKeyword}
      autoFocus
      size="l"
      role="combobox"
      aria-expanded={stocks.length > 0}
      aria-activedescendant={activeOptionId}
      onKeyDown={handleSearchKeyDown}
      onChange={(keyword) => {
        setSearchKeyword(keyword);
        setMovedIndex(null);
        if (list.status !== "loading") {
          const keptRowCount = variant === "dialog" ? stocks.length : 0;
          setSkeletonRowCount(keptRowCount || DEFAULT_SKELETON_ROW_COUNT);
        }
      }}
    />
  );

  const renderStocks = (): ReactElement => (
    <div
      // The recently picked stocks start from the top after the user scrolls the
      // results and clears the text.
      key={search ? "results" : "recent"}
      className={styles.result}
      role="listbox"
      aria-label="搜尋結果"
    >
      {stocks.map((quote, index) => {
        return (
          <div
            id={getOptionId(index)}
            className={getRowClassName(quote, index === highlightedIndex)}
            key={quote.sid}
            role="option"
            aria-selected={index === highlightedIndex}
            // Not mouseenter: it also fires when an arrow key scrolls a row under a
            // still pointer, which would take the highlight away.
            onMouseMove={() => {
              if (highlightedIndex !== index) setMovedIndex(index);
            }}
            onClick={(event) => {
              setRippleSid(quote.sid);
              startRipple(event, () => selectStock(quote.sid));
            }}
          >
            {rippleSid === quote.sid && rippleProps && <Ripple {...rippleProps} />}
            <div className={styles.company}>
              <div className={styles.name}>{quote.name}</div>
              <div className={styles.sid}>{quote.sid}</div>
            </div>
            <div className={styles.price}>
              <div className={styles.price}>
                <DollarSign />
                {quote.close}
              </div>
              <div className={styles.price_fluct}>
                {isDelisted(quote)
                  ? DELISTED_TEXT
                  : formatStockChange(
                      quote.fluct_price,
                      quote.close - quote.fluct_price,
                    )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );

  const renderListContent = (): ReactElement | null => {
    if (list.status === "loading") return <SkeletonRows count={skeletonRowCount} />;
    if (stocks.length > 0) return renderStocks();
    let notice: ReactElement;
    if (list.status === "failed") {
      const { retry } = list.failure;
      notice = (
        <EmptyState
          icon={<Icons.IconExclamation sideLength="32" />}
          title={search ? "目前無法搜尋股票" : "目前無法取得最近點選過的股票"}
          description="可能是網路或服務暫時出了問題，請稍後再試。"
          actions={[{ label: "重試", onClick: () => handleRetry(retry) }]}
          role="status"
        />
      );
    } else if (search) {
      notice = (
        <EmptyState
          icon={<Icons.IconMagnifier sideLength="32" />}
          title="找不到符合的股票"
          description="請確認證券代號或名稱是否正確，或換個關鍵字再試一次。"
          role="status"
        />
      );
    } else if (variant === "page") {
      notice = (
        <EmptyState
          icon={<Icons.IconMagnifier sideLength="32" />}
          title="搜尋台股"
          description="輸入證券代號或名稱，快速前往個股詳情頁查看價格、持股與相關紀錄。"
        />
      );
    } else return null;
    return <div className={styles.notice}>{notice}</div>;
  };

  const listContent = renderListContent();
  const listElement = listContent && (
    <div
      ref={listRef}
      className={styles.list}
      // Keeps the focus in the search box, where the arrow keys and Enter work.
      onMouseDown={(event) => event.preventDefault()}
    >
      {listContent}
    </div>
  );

  if (variant === "page") {
    return (
      <section className={styles.page}>
        <header className={styles.page_header}>
          <RoundButton aria-label="返回" size="l" onClick={onClose}>
            <Icons.IconChevronLeft sideLength="18" />
          </RoundButton>
          <div className={styles.page_search_input_outer}>{searchInput}</div>
        </header>
        {listElement}
      </section>
    );
  }

  return (
    <div className={styles.dialog}>
      <div className={styles.search_input_outer}>{searchInput}</div>
      {listElement}
    </div>
  );
}

/** Each row is as tall as a stock's, so the dialog keeps its height. */
function SkeletonRows({ count }: { count: number }) {
  return (
    <div className={styles.result}>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className={`${styles.row} ${styles.skeleton_row}`}>
          <div className={styles.company}>
            <Skeleton className={styles.skeleton} width={84} height={18} />
            <Skeleton className={styles.skeleton} width={40} height={14} />
          </div>
          <div className={styles.price}>
            <Skeleton className={styles.skeleton} width={56} height={18} />
            <Skeleton className={styles.skeleton} width={88} height={14} />
          </div>
        </div>
      ))}
    </div>
  );
}

function getRowClassName(quote: StockQuote, isHighlighted: boolean): string {
  const direction = getDailyDirection(quote);
  return [
    styles.row,
    direction > 0 && styles.red,
    direction < 0 && styles.green,
    isHighlighted && styles.highlighted,
  ]
    .filter(Boolean)
    .join(" ");
}
