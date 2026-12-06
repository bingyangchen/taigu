import { Link, useNavigate } from "react-router-dom";

import Env from "../../utils/env";
import { useIsPWA } from "../../utils/mediaQuery";
// Not through ../index, which loads the store: src/prerender.tsx renders the legal
// pages in Node.
import FullLogo from "../FullLogo/FullLogo";
import PageHeader from "../PageHeader/PageHeader";
import styles from "./LegalPageHeader.module.scss";

interface Props {
  title: string;
  /** Sets the row's alignment variables, as PageHeader's `className` describes. */
  className?: string;
}

/** The header of a legal page, which a visitor may open without signing in. */
export default function LegalPageHeader({ title, className }: Props) {
  const navigate = useNavigate();
  const headerClassName = [styles.main, className].filter(Boolean).join(" ");

  // In the PWA the page opens on the same screen (PUB-R3), which has no other way back.
  const isPWA = useIsPWA();
  if (isPWA) {
    return (
      <PageHeader
        className={headerClassName}
        title={title}
        backHint="返回"
        onBack={() => navigate(-1)}
      />
    );
  }
  return (
    <PageHeader
      className={headerClassName}
      title={title}
      leading={
        <Link to={Env.frontendRootPath} className={styles.logo} aria-label="Taigu 首頁">
          <FullLogo size="m" />
        </Link>
      }
    />
  );
}
