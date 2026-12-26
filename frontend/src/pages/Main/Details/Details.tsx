import { memo, useRef } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";

import { PageHeader, RoundButton } from "../../../components";
import * as Icons from "../../../icons";
import { useAppDispatch, useAppSelector } from "../../../redux/hooks";
import {
  type AccountDataKind,
  useLoadStatus,
} from "../../../redux/slices/LoadStatusSlice";
import { addToFavorites, removeFromFavorites } from "../../../redux/slices/MemoSlice";
import { pushToast } from "../../../redux/slices/ToastSlice";
import Env from "../../../utils/env";
import {
  CAN_HOVER_QUERY,
  useIsNarrowLayout,
  useMediaQuery,
} from "../../../utils/mediaQuery";
import { navigateBack } from "../../../utils/router";
import { useHasChanged } from "../../../utils/useHasChanged";
import styles from "./Details.module.scss";
import StockContent from "./StockContent";
import { useStockSwipe } from "./useStockSwipe";
import { type StockSwitching, useStockSwitching } from "./useStockSwitching";

const FAVORITES_DATA_KINDS: AccountDataKind[] = ["favorites"];

/**
 * The stock details page: the header, which stays while the user steps through the
 * market tab's list (STOCK-R16), above the content of the current stock.
 */
function Details() {
  const sid = useParams().sid ?? "";
  const location = useLocation();
  const navigate = useNavigate();
  const isNarrowLayout = useIsNarrowLayout();
  const canHover = useMediaQuery(CAN_HOVER_QUERY);
  const stockName = useAppSelector(
    (rootState) => rootState.stockInfo.sidStockInfoMap[sid]?.name,
  );
  const switching = useStockSwitching(sid);
  const { swipeHandlers, pendingDirection } = useStockSwipe((direction) =>
    switching?.switchStock(direction),
  );
  const hasSwitched = useHasChanged(sid);
  const headingRef = useRef<HTMLHeadingElement>(null);
  return (
    <>
      <PageHeader
        className={styles.page_header}
        title={stockName || sid}
        titleAddon={stockName && <span className={styles.header_sid}>{sid}</span>}
        backHint="返回"
        onBack={() =>
          navigateBack({ location, navigate }, `${Env.frontendRootPath}market`)
        }
        titleRevealTargetRef={headingRef}
        actions={
          <>
            {switching && (!isNarrowLayout || canHover) && (
              <StockStepper switching={switching} />
            )}
            <FavoriteButton sid={sid} />
          </>
        }
      />
      <StockContent
        key={sid}
        sid={sid}
        headingRef={headingRef}
        isEntering={!hasSwitched}
        swipeHandlers={switching ? swipeHandlers : undefined}
      />
      <div
        className={`${styles.switch_hint} ${styles.left} ${
          pendingDirection === "previous" ? styles.active : ""
        }`}
      />
      <div
        className={`${styles.switch_hint} ${styles.right} ${
          pendingDirection === "next" ? styles.active : ""
        }`}
      />
    </>
  );
}

function StockStepper({ switching }: { switching: StockSwitching }) {
  const { position, count, canSwitch, switchStock } = switching;
  return (
    <div className={styles.stock_stepper}>
      <RoundButton
        className={styles.stepper_button}
        hint_text="上一檔"
        disabled={!canSwitch.previous}
        onClick={() => switchStock("previous")}
      >
        <Icons.IconChevronLeft sideLength="16" />
      </RoundButton>
      {position !== null && (
        <span className={styles.stock_position}>
          {position} / {count}
        </span>
      )}
      <RoundButton
        className={styles.stepper_button}
        hint_text="下一檔"
        disabled={!canSwitch.next}
        onClick={() => switchStock("next")}
      >
        <Icons.IconChevronRight sideLength="16" centered />
      </RoundButton>
    </div>
  );
}

function FavoriteButton({ sid }: { sid: string }) {
  const dispatch = useAppDispatch();
  const isFavorite = useAppSelector((rootState) =>
    rootState.memo.favorites.includes(sid),
  );
  const { status } = useLoadStatus(FAVORITES_DATA_KINDS);
  if (status !== "ready") return null;

  const toggle = async (): Promise<void> => {
    try {
      await dispatch(
        isFavorite ? removeFromFavorites(sid) : addToFavorites(sid),
      ).unwrap();
    } catch {
      dispatch(pushToast({ type: "error", text: "關注更新失敗，請稍後再試。" }));
    }
  };
  return (
    <RoundButton
      size="l"
      className={isFavorite ? styles.favorite_active : undefined}
      hint_text={isFavorite ? "取消關注" : "加入關注"}
      onClick={toggle}
    >
      {isFavorite ? (
        <Icons.IconHeartFill sideLength="18" />
      ) : (
        <Icons.IconHeart sideLength="18" />
      )}
    </RoundButton>
  );
}

export default memo(Details);
