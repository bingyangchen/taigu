import logo from "../../assets/logo-no-bg.png";
import styles from "./FullLogo.module.scss";

interface Props {
  size: "s" | "m" | "l";
}

const sizeToClassName: Record<Props["size"], string> = {
  s: styles.s,
  m: styles.m,
  l: styles.l,
};

export default function FullLogo({ size }: Props) {
  return (
    <div className={`${styles.main} ${sizeToClassName[size]}`}>
      <img className={styles.logo} src={logo} alt="" />
    </div>
  );
}
