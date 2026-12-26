// The pages behind the login check, which a visitor's browser downloads as one file
// once the frontend knows that the visitor is logged in. Import this module only in
// utils/loggedInPage.tsx: a static import would put the pages, and the charts they
// draw, into what every visitor downloads (architecture.md「前端的 Build」).

export { default as Dashboard } from "./Main/Dashboard/Dashboard";
export { default as Details } from "./Main/Details/Details";
export { default as EarningAnalysis } from "./Main/EarningAnalysis/EarningAnalysis";
export {
  CashDividendRecordCreateRoute,
  CashDividendRecordEditRoute,
  HandlingFeeDiscountCreateRoute,
  HandlingFeeDiscountEditRoute,
  TradePlanCreateRoute,
  TradePlanEditRoute,
  TradeRecordCreateRoute,
  TradeRecordEditRoute,
} from "./Main/EditorRoutes/EditorRoutes";
export { default as HandlingFee } from "./Main/HandlingFee/HandlingFee";
export { default as Main } from "./Main/Main";
export { default as Market } from "./Main/Market/Market";
export { default as MarketIndexDetails } from "./Main/MarketIndexDetails/MarketIndexDetails";
export { default as Plans } from "./Main/Plans/Plans";
export { default as Records } from "./Main/Records/Records";
export { default as Search } from "./Main/Search/Search";
export { default as AccountBinding } from "./Settings/AccountBinding/AccountBinding";
export { default as CurrentPlan } from "./Settings/CurrentPlan/CurrentPlan";
export { default as DataControls } from "./Settings/DataControls/DataControls";
export { default as IssueReport } from "./Settings/IssueReport/IssueReport";
export { default as Overview } from "./Settings/Overview/Overview";
export { default as Settings } from "./Settings/Settings";
export { default as UserInfo } from "./Settings/UserInfo/UserInfo";
