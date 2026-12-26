import { useAppDispatch, useAppSelector } from "../../../redux/hooks";
import type { FailedLoad, LoadStatus } from "../../../redux/slices/LoadStatusSlice";
import { fetchCompanyInfo } from "../../../redux/slices/MemoSlice";
import type { CompanyInfo } from "../../../types";

/**
 * Reads the company info that the page fetches when it opens. A company that the
 * backend has no data for is ready without `companyInfo`.
 */
export function useCompanyInfo(sid: string): {
  companyInfo: CompanyInfo | undefined;
  status: LoadStatus;
  failure: FailedLoad | null;
} {
  const dispatch = useAppDispatch();
  const companyInfo = useAppSelector(
    (rootState) => rootState.memo.sidCompanyInfoMap[sid],
  );
  const requestStatus = useAppSelector(
    (rootState) => rootState.memo.sidCompanyInfoStatusMap[sid],
  );

  // STOCK-R9: data from an earlier request stays shown while a later one loads or fails.
  const status: LoadStatus =
    companyInfo || requestStatus === "succeeded"
      ? "ready"
      : requestStatus === "failed"
        ? "failed"
        : "loading";
  return {
    companyInfo,
    status,
    failure:
      status === "failed"
        ? {
            // The blocks show their skeleton instead while the retry runs.
            isRetrying: false,
            retry: () => void dispatch(fetchCompanyInfo(sid)),
          }
        : null,
  };
}
