import React from "react";
import { createRoutesFromElements, Route, useLocation } from "react-router-dom";

import LoadingScreen from "./components/LoadingScreen/LoadingScreen";
import LoginCheckScreen, {
  LoggedInLayout,
  LoginCheckLayout,
} from "./components/LoadingScreen/LoginCheckScreen";
import Login from "./pages/Login/Login";
import NotFound from "./pages/NotFound/NotFound";
import PageError from "./pages/PageError/PageError";
import PageErrorBoundary from "./pages/PageError/PageErrorBoundary";
import PrivacyPolicy from "./pages/PrivacyPolicy/PrivacyPolicy";
import TermsOfService from "./pages/TermsOfService/TermsOfService";
import Welcome from "./pages/Welcome/Welcome";
import Env from "./utils/env";
import { LoggedInPage } from "./utils/loggedInPage";
import { requireLogin } from "./utils/loginCheck";
import {
  adminPagePath,
  type SettingsPageHandle,
  settingsPagePath,
} from "./utils/router";

const Admin = React.lazy(() => import("./pages/Admin/Admin"));

function SearchScopedRoute({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const [view, setView] = React.useState({ location, key: location.key });
  if (view.location.key !== location.key) {
    const samePageOverlay =
      view.location.pathname === location.pathname &&
      view.location.search === location.search &&
      Boolean(view.location.hash || location.hash);
    setView({ location, key: samePageOverlay ? view.key : location.key });
  }
  return <React.Fragment key={view.key}>{children}</React.Fragment>;
}

const routes = createRoutesFromElements(
  <Route
    path={Env.frontendRootPath}
    element={
      <PageErrorBoundary isWholeScreen>
        <LoginCheckLayout />
      </PageErrorBoundary>
    }
    // An error in a loader, which no error boundary catches.
    errorElement={<PageError isWholeScreen />}
  >
    <Route path="welcome" element={<Welcome />} />
    <Route path="login" element={<Login />} />
    <Route
      loader={requireLogin}
      // A 401 inside these pages already ends the login (ACCT-R5), so moving
      // between them does not wait for another check.
      shouldRevalidate={() => false}
      HydrateFallback={LoginCheckScreen}
      element={<LoggedInLayout />}
    >
      <Route path={settingsPagePath} element={<LoggedInPage name="Settings" />}>
        <Route
          path=""
          handle={{ headerTitle: "帳號與設定" } satisfies SettingsPageHandle}
          element={<LoggedInPage name="Overview" />}
        />
        <Route
          path="user-info"
          handle={{ headerTitle: "頭像與名字" } satisfies SettingsPageHandle}
          element={<LoggedInPage name="UserInfo" />}
        />
        <Route
          path="account-binding"
          handle={{ headerTitle: "帳號綁定" } satisfies SettingsPageHandle}
          element={<LoggedInPage name="AccountBinding" />}
        />
        <Route
          path="current-plan"
          handle={{ headerTitle: "付款與方案" } satisfies SettingsPageHandle}
          element={<LoggedInPage name="CurrentPlan" />}
        />
        <Route
          path="data-controls"
          handle={{ headerTitle: "資料控制" } satisfies SettingsPageHandle}
          element={<LoggedInPage name="DataControls" />}
        />
        <Route
          path="issue-report"
          element={<LoggedInPage name="IssueReport" />}
        ></Route>
      </Route>
      <Route path="" element={<LoggedInPage name="Main" />}>
        <Route path="" element={<LoggedInPage name="Dashboard" />}></Route>
        <Route
          path="market-index"
          element={<LoggedInPage name="MarketIndexDetails" />}
        />
        <Route
          path="records"
          element={
            <SearchScopedRoute>
              <LoggedInPage name="Records" />
            </SearchScopedRoute>
          }
        ></Route>
        <Route
          path="records/trade/new"
          element={<LoggedInPage name="TradeRecordCreateRoute" />}
        ></Route>
        <Route
          path="records/trade/:recordId/edit"
          element={<LoggedInPage name="TradeRecordEditRoute" />}
        ></Route>
        <Route
          path="records/cash-dividend/new"
          element={<LoggedInPage name="CashDividendRecordCreateRoute" />}
        ></Route>
        <Route
          path="records/cash-dividend/:recordId/edit"
          element={<LoggedInPage name="CashDividendRecordEditRoute" />}
        ></Route>
        <Route path="market" element={<LoggedInPage name="Market" />}></Route>
        <Route path="search" element={<LoggedInPage name="Search" />}></Route>
        <Route path="market/:sid" element={<LoggedInPage name="Details" />} />
        <Route path="market/holding/:sid" element={<LoggedInPage name="Details" />} />
        <Route path="market/favorites/:sid" element={<LoggedInPage name="Details" />} />
        <Route
          path="plans"
          element={
            <SearchScopedRoute>
              <LoggedInPage name="Plans" />
            </SearchScopedRoute>
          }
        ></Route>
        <Route
          path="plans/new"
          element={<LoggedInPage name="TradePlanCreateRoute" />}
        ></Route>
        <Route
          path="plans/:planId/edit"
          element={<LoggedInPage name="TradePlanEditRoute" />}
        ></Route>
        <Route
          path="earning-analysis"
          element={<LoggedInPage name="EarningAnalysis" />}
        ></Route>
        <Route
          path="handling-fee"
          element={<LoggedInPage name="HandlingFee" />}
        ></Route>
        <Route
          path="handling-fee/discounts/new"
          element={<LoggedInPage name="HandlingFeeDiscountCreateRoute" />}
        ></Route>
        <Route
          path="handling-fee/discounts/:discountId/edit"
          element={<LoggedInPage name="HandlingFeeDiscountEditRoute" />}
        ></Route>
      </Route>
      <Route
        path={`${adminPagePath}/*`}
        element={
          <React.Suspense fallback={<LoadingScreen />}>
            <Admin />
          </React.Suspense>
        }
      />
    </Route>
    <Route path="privacy-policy" element={<PrivacyPolicy />}></Route>
    <Route path="terms-of-service" element={<TermsOfService />}></Route>
    <Route path="*" element={<NotFound />} />
  </Route>,
);

export default routes;
