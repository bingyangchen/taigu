import React, { memo, MouseEventHandler, useLayoutEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";

import {
  DollarSign,
  EmptyState,
  InfiniteScrollSentinel,
  ListRow,
  LoadFailedState,
  ScrollAwareFloatingControls,
  SearchKeywordInput,
  SpeedDial,
  TradePlanEditor,
} from "../../../components";
import { useAddOrSearchOpener } from "../../../components/AddOrSearchModal/AddOrSearchModal";
import * as Icons from "../../../icons";
import { useAppDispatch, useAppSelector } from "../../../redux/hooks";
import { type AccountData, useLoadStatus } from "../../../redux/loadStatus";
import { updateHeaderTitle } from "../../../redux/slices/MainPageSlice";
import type { TradePlan } from "../../../types";
import Env from "../../../utils/env";
import { tradeSideToLabel } from "../../../utils/recordEditor";
import { useListViewSaving, useSavedListView } from "../useListViewHistory";
import styles from "./Plans.module.scss";

const USED_DATA: AccountData[] = ["tradePlans", "tradeRecords"];

function Plans() {
  const tradePlans = useAppSelector((state) => state.tradePlan.tradePlans);
  const sidStockInfoMap = useAppSelector((state) => state.stockInfo.sidStockInfoMap);
  const dispatch = useAppDispatch();
  const loadStatus = useLoadStatus(USED_DATA);
  const { openAddOrSearch, addOrSearchModal } = useAddOrSearchOpener();
  const [searchParams] = useSearchParams();
  const savedListView = useSavedListView();
  const [searchKeyword, setSearchKeyword] = useState<string | null>(
    savedListView?.searchKeyword === undefined
      ? searchParams.get("sid")
      : savedListView.searchKeyword,
  );
  const [numberToShow, setNumberToShow] = useState(savedListView?.numberToShow ?? 15);
  useListViewSaving({ searchKeyword, numberToShow });

  useLayoutEffect(() => {
    dispatch(updateHeaderTitle(null));
    return () => {
      dispatch(updateHeaderTitle(null));
    };
  }, [dispatch]);

  const filteredAndSortedPlans = tradePlans
    .filter((plan) => {
      if (searchKeyword && ["買", "賣"].includes(searchKeyword)) {
        return plan.plan_type === (searchKeyword === "買" ? "buy" : "sell");
      } else if (searchKeyword) {
        return (
          plan.sid.includes(searchKeyword) || plan.company_name.includes(searchKeyword)
        );
      }
      return true;
    })
    .sort((a, b) => {
      let pa = a.target_price;
      let pb = b.target_price;
      if (a.sid in sidStockInfoMap) {
        pa = sidStockInfoMap[a.sid].close;
      }
      if (b.sid in sidStockInfoMap) {
        pb = sidStockInfoMap[b.sid].close;
      }
      return Math.abs(a.target_price - pa) / pa - Math.abs(b.target_price - pb) / pb;
    });

  const makeEditModal = (
    plan: TradePlan,
  ): ((_hideModal: MouseEventHandler) => React.ReactNode) => {
    const EditModalComponent = (hideModal: MouseEventHandler) => {
      return <TradePlanEditor plan={plan} hideModal={hideModal} />;
    };
    EditModalComponent.displayName = "EditModalComponent";
    return EditModalComponent;
  };

  const renderContent = (): React.ReactNode => {
    if (loadStatus.status === "failed") {
      return (
        <LoadFailedState
          isRetrying={loadStatus.isRetrying}
          onRetry={loadStatus.retry}
        />
      );
    }

    // Main's loading screen covers the page until the plans first load.
    if (loadStatus.status === "loading") return null;
    if (tradePlans.length === 0) {
      return (
        <EmptyState
          icon={<Icons.IconThumbtack sideLength="32" />}
          title="還沒有買賣計畫"
          description="記下想買或想賣的股數與目標價，列表會依目前價格跟目標價的差距排列，最接近的排在最前面。"
          actions={[
            {
              label: "新增買賣計畫",
              onClick: () => openAddOrSearch("createTradePlan"),
            },
          ]}
        />
      );
    }
    return (
      <>
        <ScrollAwareFloatingControls className={styles.search_controls}>
          <SearchKeywordInput
            placeholder="輸入證券代號或名稱"
            keyword={searchKeyword ?? ""}
            onChange={setSearchKeyword}
          />
        </ScrollAwareFloatingControls>
        {filteredAndSortedPlans.length === 0 ? (
          <div className={styles.empty_section}>目前沒有買賣計畫</div>
        ) : (
          <div className={styles.record_list}>
            <div className={styles.list_scroller} data-page-scroll>
              {filteredAndSortedPlans.slice(0, numberToShow).map((plan: TradePlan) => {
                return (
                  <ListRow
                    key={plan.id}
                    editModal={makeEditModal(plan)}
                    editPath={`${Env.frontendRootPath}plans/${plan.id}/edit`}
                  >
                    <div className={styles.plan_row}>
                      <span className={styles.identity}>
                        <span className={styles.company}>
                          <span className={styles.sid}>{plan.sid}</span>
                          <span className={styles.company_name}>
                            {plan.company_name}
                          </span>
                        </span>
                        <span className={styles.plan_hint}>買賣計畫</span>
                      </span>
                      <span className={styles.plan_metrics}>
                        <span
                          className={`${styles.plan_type} ${
                            plan.plan_type === "buy" ? styles.buy : styles.sell
                          }`}
                        >
                          {tradeSideToLabel[plan.plan_type]}
                        </span>
                        <span className={styles.quantity}>
                          {plan.target_quantity.toLocaleString()} 股
                        </span>
                        <span className={styles.price_group}>
                          <span className={styles.price_label}>目標價</span>
                          <span className={styles.price}>
                            <DollarSign />
                            {plan.target_price.toLocaleString()}
                          </span>
                        </span>
                      </span>
                    </div>
                  </ListRow>
                );
              })}
              <InfiniteScrollSentinel
                hasMore={filteredAndSortedPlans.length > numberToShow}
                onLoadMore={() => setNumberToShow((count) => count * 2)}
              />
            </div>
          </div>
        )}
      </>
    );
  };

  return (
    <div className={styles.main}>
      {renderContent()}
      {addOrSearchModal}
      <SpeedDial />
    </div>
  );
}

export default memo(Plans);
