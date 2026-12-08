import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Outlet, useLocation, useNavigate, useNavigationType } from "react-router-dom";

import {
  Avatar,
  Footer,
  HeaderForMain,
  LoadingScreen,
  MainSideBar,
  OfflineNotice,
  PageMeta,
  PlanUpsellModal,
  ToastList,
} from "../../components";
import AddOrSearchModal, {
  type AddOrSearchModalName,
} from "../../components/AddOrSearchModal/AddOrSearchModal";
import InstallPrompt from "../../components/InstallPrompt/InstallPrompt";
import * as Icons from "../../icons";
import { useAppDispatch, useAppSelector } from "../../redux/hooks";
import { fetchAccountInfo, openSession } from "../../redux/slices/AccountSlice";
import { fetchAllCashDividendRecords } from "../../redux/slices/CashDividendRecordSlice";
import { fetchAllDiscounts } from "../../redux/slices/HandlingFeeDiscountSlice";
import { updateScrollTop } from "../../redux/slices/MainPageSlice";
import { fetchAllFavorites } from "../../redux/slices/MemoSlice";
import {
  fetchHoldingStockInfo,
  fetchRealtimeMarketIndex,
} from "../../redux/slices/StockInfoSlice";
import { fetchAllTradePlans } from "../../redux/slices/TradePlanSlice";
import { fetchAllTradeRecords } from "../../redux/slices/TradeRecordSlice";
import type { StockWarehouse, Subpage } from "../../types";
import Env from "../../utils/env";
import { isSameUrlHistoryTraversal } from "../../utils/mainNavigation";
import {
  makeWidthAtLeastQuery,
  NARROW_LAYOUT_QUERY,
  useIsNarrowLayout,
} from "../../utils/mediaQuery";
import Nav from "../../utils/nav";
import { useMarketRefreshAfterRestore } from "../../utils/network";
import { useLatestRef } from "../../utils/useLatestRef";
import Util from "../../utils/util";
import styles from "./Main.module.scss";
import {
  captureViewPosition,
  findScrollAnchor,
  getMaxScrollTop,
  getScrollTop,
  getViewHistory,
  restoreViewPosition,
  type ViewPosition,
} from "./viewHistory";

interface NavigationSnapshot {
  position: ViewPosition;
  hadContentFocus: boolean;
}

const scrollIntentEvents = ["wheel", "touchmove", "input"] as const;
const scrollKeys = new Set([
  "ArrowDown",
  "ArrowUp",
  "PageDown",
  "PageUp",
  "Home",
  "End",
  " ",
]);
const scrollRestorationTimeoutMs = 5000;

function Main() {
  const accountId = useAppSelector((rootState) => rootState.account.id);
  const username = useAppSelector((rootState) => rootState.account.username);
  const avatarUrl = useAppSelector((rootState) => rootState.account.avatar_url);
  const subscription = useAppSelector((rootState) => rootState.account.subscription);
  const stockWarehouse = useAppSelector(
    (rootState) => rootState.tradeRecord.stockWarehouse,
  );
  const dispatch = useAppDispatch();
  const location = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  const [isLoading, setIsLoading] = useState(true);

  // Set once the page has loaded its data, so the market refresh can restart it.
  const restartMarketRefreshRef = useRef<(() => void) | null>(null);
  const [viewHistory] = useState(getViewHistory);
  const mainRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const scrollAnimationFrameIdRef = useRef<number | null>(null);
  const lastDispatchedScrollTopRef = useRef<number | null>(null);
  const pendingPositionRef = useRef<ViewPosition | null>(null);
  const retryRestoringPositionRef = useRef<(() => void) | null>(null);
  const stopRestoringPositionRef = useRef<(() => void) | null>(null);

  // In Main rather than the sidebar, so an editor opened from the sidebar stays open
  // when the sidebar goes away in the narrow layout.
  const [activeSideBarModalName, setActiveSideBarModalName] =
    useState<AddOrSearchModalName | null>(null);

  const isNarrowLayout = useIsNarrowLayout();
  const isFullScreenPage = isFullScreenPagePath(location.pathname);
  // Kept between renders so the memoized ToastList skips Main's other updates.
  const installPrompt = useMemo(
    // NAV-R2's pages are those without a full-screen layout.
    () => <InstallPrompt isOnNavigationPage={!isFullScreenPage} />,
    [isFullScreenPage],
  );
  const shouldUseDocumentScroll = isNarrowLayout && !isFullScreenPage;
  const isDetailPage = Nav.isAtDetailsPage || Nav.isAtMarketIndexDetailsPage;
  const isEarningAnalysisPage = Nav.isAtEarningAnalysisPage;
  const isHandlingFeePage = Nav.isAtHandlingFeePage;
  // Pages under the dashboard that put their own back button and title at the top in
  // place of the header.
  const hasOwnPageHeader = isDetailPage || isEarningAnalysisPage || isHandlingFeePage;
  // 收益分析's card runs edge to edge in the narrow layout, so the page around it,
  // its header included, takes the surface color (white) too, unlike the page color
  // of the white mobile shell.
  const shouldUseSurfaceMobileShell = isEarningAnalysisPage;

  // Also sets the body color, which the iOS home-screen app shows behind the status
  // bar, so every page whose background is the page color has to be listed.
  const shouldUseWhiteMobileShell =
    isFullScreenPage ||
    location.pathname === `${Env.frontendRootPath}market` ||
    location.pathname === `${Env.frontendRootPath}records` ||
    location.pathname === `${Env.frontendRootPath}plans` ||
    isHandlingFeePage ||
    isDetailPage;
  const shouldShowHeader = isNarrowLayout && !isFullScreenPage && !hasOwnPageHeader;

  // Follows Main.module.scss.
  const getScrollContainer = (): Window | HTMLElement | null => {
    if (document.body.classList.contains("main-page-document-scroll")) return window;
    if (
      !window.matchMedia(NARROW_LAYOUT_QUERY).matches &&
      window.matchMedia(makeWidthAtLeastQuery("lg")).matches
    ) {
      return contentRef.current;
    }
    return mainRef.current;
  };

  const publishScrollTop = ({
    isScrollTopRestored,
  }: {
    isScrollTopRestored: boolean;
  }): void => {
    const container = getScrollContainer();
    if (!container) return;
    // An iOS rubber-band bounce past the bottom reports a scroll position beyond the
    // end, and its way back would read as scrolling up.
    const top = Math.min(getScrollTop(container), getMaxScrollTop(container));
    if (top === lastDispatchedScrollTopRef.current) return;
    lastDispatchedScrollTopRef.current = top;
    dispatch(updateScrollTop({ scrollTop: top, isScrollTopRestored }));
  };

  const capturePosition = (): ViewPosition | null => {
    if (pendingPositionRef.current) return pendingPositionRef.current;
    const container = getScrollContainer();
    const content = contentRef.current;
    if (!container || !content) return null;
    const page = getPageScrollContainer(content);
    return {
      ...captureViewPosition(container, page ? null : content),
      page: page ? captureViewPosition(page, page) : undefined,
      viewKey: getPageViewKey(content),
    };
  };

  const getSavedPosition = (): ViewPosition | undefined => {
    const latest = latestRenderRef.current;
    const position = viewHistory.get(latest.location, latest.navigationType)?.position;
    return position?.viewKey === getPageViewKey(contentRef.current)
      ? position
      : undefined;
  };

  const restorePosition = (position: ViewPosition, moveFocus = false): void => {
    stopRestoringPositionRef.current?.();
    const content = contentRef.current;
    if (!content) return;

    const restoredScrollTops = new Map<Window | HTMLElement, number>();
    const hasMovedSinceRestore = (container: Window | HTMLElement) => {
      const restoredTop = restoredScrollTops.get(container);
      if (restoredTop === undefined) return false;
      const maxTop = getMaxScrollTop(container);
      return Math.abs(getScrollTop(container) - Math.min(restoredTop, maxTop)) > 1;
    };

    const restore = () => {
      if (
        position.viewKey !== undefined &&
        position.viewKey !== getPageViewKey(content)
      ) {
        return true;
      }
      const container = getScrollContainer();
      const page = getPageScrollContainer(content);
      const pagePosition = position.page ?? position;
      if (
        !container ||
        (latestRenderRef.current.isLoading &&
          (position.top > 0 || pagePosition.top > 0 || pagePosition.anchor))
      ) {
        return false;
      }
      if (hasMovedSinceRestore(container) || (page && hasMovedSinceRestore(page))) {
        return true;
      }
      let shellPosition = pagePosition;
      if (page) shellPosition = position.page ? position : { top: 0 };
      const reachedShellPosition = restoreViewPosition(
        container,
        content,
        shellPosition,
      );
      const reachedPagePosition = page
        ? restoreViewPosition(page, page, pagePosition)
        : true;
      restoredScrollTops.set(container, getScrollTop(container));
      if (page) restoredScrollTops.set(page, getScrollTop(page));
      publishScrollTop({ isScrollTopRestored: true });

      if (
        document.activeElement === document.body ||
        document.activeElement === content
      ) {
        const target =
          pagePosition.focusedAnchorId &&
          findScrollAnchor(content, pagePosition.focusedAnchorId);
        if (target) target.focus({ preventScroll: true });
        else if (moveFocus) content.focus({ preventScroll: true });
      }
      return reachedShellPosition && reachedPagePosition;
    };

    if (restore() || typeof ResizeObserver === "undefined") return;
    pendingPositionRef.current = position;

    let timeout: number | undefined;
    const retry = () => {
      if (restore()) {
        stopRestoringPositionRef.current?.();
      } else if (!latestRenderRef.current.isLoading && timeout === undefined) {
        timeout = window.setTimeout(cancel, scrollRestorationTimeoutMs);
      }
    };
    retryRestoringPositionRef.current = retry;

    // A loading view can be too short to reach its saved position or lack the saved row.
    const observer = new ResizeObserver(retry);
    const observeContent = () => {
      observer.disconnect();
      observer.observe(content);
      for (const child of Array.from(content.children)) observer.observe(child);
    };
    const childrenObserver = new MutationObserver((mutations) => {
      if (mutations.some((mutation) => mutation.target === content)) observeContent();
      retry();
    });
    childrenObserver.observe(content, { childList: true, subtree: true });
    observeContent();

    const cancelOnScrollKey = (event: KeyboardEvent) => {
      if (event.altKey || event.metaKey || !scrollKeys.has(event.key)) return;
      if (
        event.target instanceof HTMLElement &&
        event.target.closest("input, textarea, select, [contenteditable]")
      )
        return;
      cancel();
    };
    const cancel = () => {
      observer.disconnect();
      childrenObserver.disconnect();
      window.clearTimeout(timeout);
      for (const event of scrollIntentEvents)
        window.removeEventListener(event, cancel, true);
      window.removeEventListener("keydown", cancelOnScrollKey, true);
      pendingPositionRef.current = null;
      retryRestoringPositionRef.current = null;
      stopRestoringPositionRef.current = null;
    };
    stopRestoringPositionRef.current = cancel;
    for (const event of scrollIntentEvents) {
      window.addEventListener(event, cancel, { capture: true, passive: true });
    }
    window.addEventListener("keydown", cancelOnScrollKey, true);
    retry();
  };

  const syncDocumentScrollMode = (): void => {
    const latest = latestRenderRef.current;
    document.body.classList.toggle(
      "main-page-document-scroll",
      latest.shouldUseDocumentScroll,
    );
    document.body.classList.toggle(
      "main-page-gradient-scroll",
      latest.shouldUseDocumentScroll &&
        !latest.shouldUseWhiteMobileShell &&
        !latest.shouldUseSurfaceMobileShell,
    );
    document.body.classList.toggle(
      "main-page-white-shell-scroll",
      latest.shouldUseDocumentScroll && latest.shouldUseWhiteMobileShell,
    );
    document.body.classList.toggle(
      "main-page-surface-shell-scroll",
      latest.shouldUseDocumentScroll && latest.shouldUseSurfaceMobileShell,
    );
  };

  const refreshHoldingStockInfo = async (
    warehouseFromStore?: StockWarehouse,
  ): Promise<void> => {
    const warehouse = warehouseFromStore ?? latestRenderRef.current.stockWarehouse;
    const holdingSids = Object.entries(warehouse)
      .filter(([, warehouse]) => warehouse.length > 0)
      .map(([sid]) => sid);

    // Not unwrapped: a failed fetch keeps the last prices, and the slice records it.
    await dispatch(fetchHoldingStockInfo(holdingSids));
    setIsLoading(false);
  };

  // Listeners, observers, timers and async continuations act on the latest render.
  const latestRenderRef = useLatestRef({
    accountId,
    location,
    navigationType,
    isLoading,
    stockWarehouse,
    subscription,
    shouldUseDocumentScroll,
    shouldUseWhiteMobileShell,
    shouldUseSurfaceMobileShell,
    publishScrollTop,
    capturePosition,
    getSavedPosition,
    restorePosition,
    syncDocumentScrollMode,
    refreshHoldingStockInfo,
  });

  // Leaving a page replaces its DOM, and no hook runs between the render and that DOM
  // update, so the render reads the page's scroll position and focus while the DOM
  // still shows it.
  const committed = latestRenderRef.current;
  const navigationSnapshot: NavigationSnapshot | null = (() => {
    if (committed.location.key === location.key) return null;
    const position = committed.capturePosition();
    if (!position) return null;
    return {
      position,
      hadContentFocus: contentRef.current?.contains(document.activeElement) ?? false,
    };
  })();

  useLayoutEffect(() => {
    const latest = latestRenderRef.current;
    const mainElement = mainRef.current;
    const contentElement = contentRef.current;
    let isUnmounted = false;
    let fetchStockInfoTimer: ReturnType<typeof setInterval> | undefined;
    const refreshMarketData = (): void => {
      void latestRenderRef.current.refreshHoldingStockInfo();
      dispatch(fetchRealtimeMarketIndex());
    };
    const startMarketRefresh = (): void => {
      clearInterval(fetchStockInfoTimer);
      fetchStockInfoTimer = setInterval(
        refreshMarketData,
        latestRenderRef.current.subscription.market_refresh_interval_seconds * 1000,
      );
    };
    const handleScroll = (): void => {
      if (scrollAnimationFrameIdRef.current !== null) return;

      scrollAnimationFrameIdRef.current = requestAnimationFrame(() => {
        scrollAnimationFrameIdRef.current = null;
        latestRenderRef.current.publishScrollTop({ isScrollTopRestored: false });
      });
    };

    latest.syncDocumentScrollMode();
    mainElement?.addEventListener("scroll", handleScroll);
    contentElement?.addEventListener("scroll", handleScroll);
    window.addEventListener("scroll", handleScroll);
    window.history.scrollRestoration = "manual";
    const position = latest.getSavedPosition();
    if (position || latest.navigationType !== "POP") {
      latest.restorePosition(position ?? { top: 0 });
    } else {
      latest.publishScrollTop({ isScrollTopRestored: true });
    }
    const removePageReturnListener = Util.addPageReturnListener(() =>
      dispatch(openSession()),
    );

    const loadAccountData = async (): Promise<void> => {
      try {
        // The login check before this page usually leaves the account in the store,
        // so the records load without waiting for it; reading it again in the
        // background keeps it current, as when the user comes from the settings.
        const { accountId: storedAccountId } = latestRenderRef.current;
        if (storedAccountId) void dispatch(fetchAccountInfo());
        const currentAccountId =
          storedAccountId || (await dispatch(fetchAccountInfo()).unwrap())?.id;
        if (currentAccountId) {
          void dispatch(fetchRealtimeMarketIndex());
          const independentPromises = Promise.allSettled([
            dispatch(openSession()).unwrap(),
            dispatch(fetchAllCashDividendRecords()).unwrap(),
            dispatch(fetchAllFavorites()).unwrap(),
            dispatch(fetchAllTradePlans()).unwrap(),
            dispatch(fetchAllDiscounts()).unwrap(),
          ]);

          const res = await dispatch(fetchAllTradeRecords(currentAccountId)).unwrap();

          await Promise.allSettled([
            latestRenderRef.current.refreshHoldingStockInfo(res.stockWarehouse),
            independentPromises,
          ]);
        }
      } catch (error) {
        console.error("Failed to load critical user or trade records on mount:", error);
      } finally {
        setIsLoading(false);
      }

      if (isUnmounted) return;
      startMarketRefresh();
      restartMarketRefreshRef.current = () => {
        refreshMarketData();
        startMarketRefresh();
      };
    };
    void loadAccountData();

    const savePositionOnLeave = (): void => {
      const leaving = latestRenderRef.current;
      const lastPosition = leaving.capturePosition();
      if (lastPosition) viewHistory.save(leaving.location, { position: lastPosition });
    };

    return () => {
      isUnmounted = true;
      savePositionOnLeave();
      stopRestoringPositionRef.current?.();
      window.history.scrollRestoration = "auto";
      mainElement?.removeEventListener("scroll", handleScroll);
      contentElement?.removeEventListener("scroll", handleScroll);
      window.removeEventListener("scroll", handleScroll);
      removePageReturnListener();
      document.body.classList.remove("main-page-document-scroll");
      document.body.classList.remove("main-page-gradient-scroll");
      document.body.classList.remove("main-page-white-shell-scroll");
      document.body.classList.remove("main-page-surface-shell-scroll");
      if (scrollAnimationFrameIdRef.current !== null) {
        cancelAnimationFrame(scrollAnimationFrameIdRef.current);
        scrollAnimationFrameIdRef.current = null;
      }
      clearInterval(fetchStockInfoTimer);
      restartMarketRefreshRef.current = null;
    };
  }, [dispatch, latestRenderRef, viewHistory]);

  useMarketRefreshAfterRestore(() => restartMarketRefreshRef.current?.());

  useLayoutEffect(() => {
    document.body.classList.add("main-page");
    return () => document.body.classList.remove("main-page");
  }, []);

  useLayoutEffect(() => {
    const previousLocation = committed.location;

    // Also when the layout switches between narrow and wide.
    syncDocumentScrollMode();
    if (navigationSnapshot) {
      viewHistory.save(previousLocation, { position: navigationSnapshot.position });
    }

    if (previousLocation.pathname !== location.pathname) {
      restorePosition(
        getSavedPosition() ?? { top: 0 },
        navigationSnapshot?.hadContentFocus,
      );
      dispatch(fetchAccountInfo());
      dispatch(openSession());
    } else if (
      previousLocation.search !== location.search ||
      isSameUrlHistoryTraversal(previousLocation, location, navigationType)
    ) {
      restorePosition(
        getSavedPosition() ?? { top: 0 },
        navigationSnapshot?.hadContentFocus,
      );
    } else if (committed.isLoading && !isLoading) {
      retryRestoringPositionRef.current?.();
    }

    // Arriving at an entry with a hash whose URL and state repeat the entry just left
    // goes back once more, so Back never stops on a copy of the same screen.
    if (previousLocation.key !== location.key) {
      window.history.scrollRestoration = "manual";
      if (
        location.hash &&
        previousLocation.pathname === location.pathname &&
        previousLocation.hash === location.hash &&
        previousLocation.search === location.search &&
        previousLocation.state === location.state
      ) {
        navigate(-1);
      }
    }
  });

  const subpages: Subpage[] = useMemo(
    () => [
      {
        icon: <Icons.IconHome sideLength="100%" />,
        icon_bold: <Icons.IconHomeBold sideLength="100%" />,
        name: "儀表板",
        path: Env.frontendRootPath,
      },
      {
        icon: <Icons.IconChartHistogram sideLength="100%" />,
        icon_bold: <Icons.IconChartHistogramBold sideLength="100%" />,
        name: "市場",
        path: `${Env.frontendRootPath}market`,
      },
      {
        icon: <Icons.IconClockHistory sideLength="100%" />,
        icon_bold: <Icons.IconClockHistoryBold sideLength="100%" />,
        name: "歷史紀錄",
        path: `${Env.frontendRootPath}records`,
      },
      {
        icon: <Icons.IconThumbtack sideLength="100%" />,
        icon_bold: <Icons.IconThumbtackBold sideLength="100%" />,
        name: "買賣計畫",
        path: `${Env.frontendRootPath}plans`,
      },
      {
        icon: <Avatar url={avatarUrl} className={styles.user_avatar} />,
        name: "帳號",
        path: `${Env.frontendRootPath}settings`,
      },
    ],
    [avatarUrl],
  );

  return (
    <main
      className={`${styles.main} ${
        shouldUseWhiteMobileShell ? styles.white_mobile_shell : ""
      } ${shouldUseSurfaceMobileShell ? styles.surface_mobile_shell : ""} ${
        isFullScreenPage ? styles.mobile_editor_shell : ""
      } ${isDetailPage ? styles.mobile_detail_shell : ""}`}
      ref={mainRef}
      // Like the long-press callout that `body.main-page` turns off for Safari, the
      // menu that other browsers open on a right click or a long press stays out of
      // the app, including its modals, whose events bubble here through the portal.
      // Text fields keep it for pasting and spelling suggestions.
      onContextMenu={(e) => {
        if (e.target instanceof Element && e.target.closest("input, textarea")) return;
        e.preventDefault();
      }}
    >
      <PageMeta title="Taigu | 台股記帳" noindex />
      <ToastList>{installPrompt}</ToastList>
      <OfflineNotice
        narrowPlacement={isFullScreenPage ? "bottom" : "aboveNavigationBar"}
      />
      <PlanUpsellModal />
      {isLoading && <LoadingScreen />}
      {shouldShowHeader && <HeaderForMain />}
      <div className={styles.body}>
        {!isNarrowLayout && (
          <MainSideBar
            avatarUrl={avatarUrl}
            username={username}
            subpages={subpages.slice(0, 4)}
            onOpenModal={setActiveSideBarModalName}
          />
        )}
        <div className={styles.content} ref={contentRef} tabIndex={-1}>
          <Outlet />
        </div>
      </div>
      {isNarrowLayout && !isFullScreenPage && <Footer subpages={subpages} />}
      {activeSideBarModalName && (
        <AddOrSearchModal
          modalName={activeSideBarModalName}
          hideModal={() => setActiveSideBarModalName(null)}
        />
      )}
    </main>
  );
}

export default memo(Main);

// The editor and search pages fill the screen in the narrow layout, without the
// header and the bottom navigation bar.
function isFullScreenPagePath(pathname: string): boolean {
  return [
    /^\/records\/(trade|cash-dividend)\/(new|\d+\/edit)$/u,
    /^\/plans\/(new|[^/]+\/edit)$/u,
    /^\/handling-fee\/discounts\/(new|\d+\/edit)$/u,
    /^\/search$/u,
  ].some((pattern) => pattern.test(pathname));
}

function getPageViewKey(content: HTMLElement | null): string | undefined {
  return content?.querySelector<HTMLElement>("[data-scroll-view-key]")?.dataset
    .scrollViewKey;
}

// A page marks the element that can scroll on its own; its stylesheet decides when
// it does, and leaves its overflow visible when the page grows with it instead.
function getPageScrollContainer(content: HTMLElement): HTMLElement | null {
  const page = content.querySelector<HTMLElement>("[data-page-scroll]");
  return page && window.getComputedStyle(page).overflowY !== "visible" ? page : null;
}
