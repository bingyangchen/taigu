import { useAppSelector } from "../../redux/hooks";
import styles from "./LiveIndicator.module.scss";

interface Props {
  // What the refresh updates where the light sits: the card shows index points, the
  // market page prices.
  subject: "指數" | "價格";
}

function formatRefreshInterval(seconds: number): string {
  return seconds >= 60 && seconds % 60 === 0 ? `${seconds / 60} 分鐘` : `${seconds} 秒`;
}

/** MKT-R24's light. The caller renders it only while the light is on. */
export default function LiveIndicator({ subject }: Props) {
  const subscription = useAppSelector((state) => state.account.subscription);

  // Free refreshes every 10 minutes, so a breathing light would claim fresher prices
  // than it has (MKT-R24).
  const isBreathing = subscription.plan === "standard";

  return (
    <span className={styles.main}>
      <span
        className={`${styles.dot} ${isBreathing ? styles.breathing : ""}`}
        aria-hidden="true"
      />
      盤中
      <span className={styles.detail}>
        ，{subject}每{" "}
        {formatRefreshInterval(subscription.market_refresh_interval_seconds)}
        更新
      </span>
    </span>
  );
}
