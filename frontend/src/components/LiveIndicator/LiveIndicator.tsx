import { useAppSelector } from "../../redux/hooks";
import styles from "./LiveIndicator.module.scss";

/** MKT-R24's light. The caller renders it only while the light is on. */
export default function LiveIndicator() {
  const subscription = useAppSelector((state) => state.account.subscription);

  const isBreathing = subscription.plan === "standard";

  return (
    <span className={styles.main}>
      <span className={`${styles.dot} ${isBreathing ? styles.breathing : ""}`} />
      盤中
    </span>
  );
}
