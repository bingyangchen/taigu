import {
  CashDividendRecord,
  HandlingFeeDiscount,
  Platform,
  TradePlan,
  TradeRecord,
} from "../types";
import { PWA_QUERY } from "./mediaQuery";

export default class Util {
  public static get isPWA(): boolean {
    return window.matchMedia(PWA_QUERY).matches;
  }

  public static get platform(): Platform {
    return Util.isPWA ? "pwa" : "web";
  }

  public static addPageReturnListener(listener: () => void): () => void {
    const handleVisibilityChange = (): void => {
      if (document.visibilityState === "visible") listener();
    };
    const handlePageShow = (event: PageTransitionEvent): void => {
      if (event.persisted) listener();
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pageshow", handlePageShow);
    };
  }

  public static debounce = <T>(
    func: (..._args: T[]) => void,
    delay: number,
  ): ((..._args: T[]) => void) => {
    let timer: ReturnType<typeof setTimeout>;
    return (...params: T[]) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => func(...params), delay);
    };
  };

  public static isTradeRecord(
    target: TradeRecord | CashDividendRecord | TradePlan | HandlingFeeDiscount,
  ): target is TradeRecord {
    return "deal_quantity" in target && "deal_time" in target;
  }

  public static validateAndSanitizeUrl(url: string): string | null {
    try {
      const urlObj = new URL(url);
      if (urlObj.protocol !== "http:" && urlObj.protocol !== "https:") {
        return null;
      }
      return urlObj.href;
    } catch {
      return null;
    }
  }
}
