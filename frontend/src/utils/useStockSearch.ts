import { useCallback, useEffect, useState } from "react";

import type { FailedLoad } from "../redux/slices/LoadStatusSlice";
import type { StockInfo, StockQuote } from "../types";
import Api from "./api";
import { getRecentSids } from "./recentStocks";

const SEARCH_DELAY_MILLISECONDS = 300;

export type StockList =
  | { status: "loading" }
  | { status: "ready"; stocks: StockQuote[] }
  | { status: "failed"; failure: FailedLoad };

/**
 * Searches the stocks that match `text` once the user stops typing, and returns null
 * when there is no text to search for (MKT-R16). The stocks always belong to the
 * current text: a change of the text goes back to "loading".
 */
export function useStockSearch(text: string): StockList | null {
  const keyword = text.trim();
  const list = useStockList(keyword, searchStocks, SEARCH_DELAY_MILLISECONDS);
  return keyword === "" ? null : list;
}

/** Reads the quotes of the recently picked stocks, the latest first (MKT-R18). */
export function useRecentStocks(): StockList {
  const [sids] = useState(() => getRecentSids().join(","));
  const list = useStockList(sids, readQuotes, 0);
  return sids === "" ? { status: "ready", stocks: [] } : list;
}

async function searchStocks(keyword: string): Promise<StockQuote[]> {
  const response = await Api.sendRequest(
    `market/search?keyword=${encodeURIComponent(keyword)}`,
    "get",
  );
  return response.data;
}

async function readQuotes(sids: string): Promise<StockQuote[]> {
  const sidToQuote: Record<string, StockInfo | undefined> = await Api.sendRequest(
    `market/current-stock-info?sids=${sids}`,
    "get",
  );
  return sids.split(",").flatMap((sid) => sidToQuote[sid] ?? []);
}

/**
 * Reads the stocks of `query` after `delay`, and nothing for an empty query. `read`
 * must be the same function in every render.
 */
function useStockList(
  query: string,
  read: (query: string) => Promise<StockQuote[]>,
  delay: number,
): StockList {
  const [answer, setAnswer] = useState<{
    query: string;
    stocks: StockQuote[] | "loading" | "failed";
  }>({ query, stocks: "loading" });

  // Drops the answer to the previous query before anything is drawn.
  if (answer.query !== query) setAnswer({ query, stocks: "loading" });

  const load = useCallback(async (): Promise<void> => {
    const stocks = await read(query).catch(() => "failed" as const);

    // The user may have changed the query while the backend was answering.
    setAnswer((latest) => (latest.query === query ? { query, stocks } : latest));
  }, [query, read]);

  useEffect(() => {
    if (query === "") return;
    const timer = setTimeout(load, delay);
    return () => clearTimeout(timer);
  }, [query, load, delay]);

  if (answer.stocks === "loading") return { status: "loading" };
  if (answer.stocks !== "failed") return { status: "ready", stocks: answer.stocks };
  const retry = (): void => {
    setAnswer({ query, stocks: "loading" });
    void load();
  };

  // The list goes back to "loading" while the retry runs.
  return { status: "failed", failure: { isRetrying: false, retry } };
}
