import * as VisuallyHidden from "@radix-ui/react-visually-hidden";
import { memo, useLayoutEffect, useState } from "react";

import { BeautifulBlock, BeautifulRow, LoadingIcon } from "../../../components";
import { useAppDispatch } from "../../../redux/hooks";
import { updateHeaderTitle } from "../../../redux/slices/SettingsPageSlice";
import type { TradeRecordSyncResponse } from "../../../types";
import Api from "../../../utils/api";
import styles from "./DataControls.module.scss";

function DataControls() {
  const dispatch = useAppDispatch();

  useLayoutEffect(() => {
    dispatch(updateHeaderTitle("資料控制"));
  }, [dispatch]);

  return (
    <div className={styles.main}>
      <BeautifulBlock title="交易紀錄">
        <ExportRow label="匯出所有交易紀錄" exportRecords={exportAllTradeRecords} />
      </BeautifulBlock>
      <BeautifulBlock title="現金股利紀錄">
        <ExportRow
          label="匯出所有現金股利紀錄"
          exportRecords={exportAllCashDividendRecords}
        />
      </BeautifulBlock>
    </div>
  );
}

export default memo(DataControls);

const EXPORT_FAILED_MESSAGE = "匯出失敗，請再試一次。";

/** A row that downloads the records `exportRecords` reads (REC-R20). */
function ExportRow({
  label,
  exportRecords,
}: {
  label: string;
  exportRecords: () => Promise<void>;
}) {
  const [status, setStatus] = useState<"idle" | "exporting" | "failed">("idle");
  const handleClick = async (): Promise<void> => {
    setStatus("exporting");
    try {
      await exportRecords();
      setStatus("idle");
    } catch {
      setStatus("failed");
    }
  };
  return (
    <BeautifulRow
      waiting={status === "exporting"}
      error={status === "failed" ? EXPORT_FAILED_MESSAGE : undefined}
      onClick={() => void handleClick()}
    >
      <div className={styles.blue}>
        {status === "exporting" ? (
          <>
            <LoadingIcon />
            <VisuallyHidden.Root>{label}</VisuallyHidden.Root>
          </>
        ) : (
          label
        )}
      </div>
    </BeautifulRow>
  );
}

function downloadJsonFile(data: unknown, filename: string): void {
  const jsonString = JSON.stringify(data, null, 2);
  const blob = new Blob([jsonString], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

async function exportAllTradeRecords(): Promise<void> {
  const response = (await Api.sendRequest(
    "trade-records",
    "get",
  )) as TradeRecordSyncResponse;
  downloadJsonFile(response.updates, "trade-records.json");
}

async function exportAllCashDividendRecords(): Promise<void> {
  const response = await Api.sendRequest("cash-dividends", "get");
  downloadJsonFile(response, "cash-dividend-records.json");
}
