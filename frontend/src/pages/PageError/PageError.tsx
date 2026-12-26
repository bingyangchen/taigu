import { Link, useLocation } from "react-router-dom";

import Button from "../../components/Button/Button";
import ClauseText from "../../components/ClauseText/ClauseText";
import PageMessage from "../../components/PageMessage/PageMessage";
import PageMeta from "../../components/PageMeta/PageMeta";
import Env from "../../utils/env";
import styles from "./PageError.module.scss";

const TITLE = "頁面無法顯示";
const CONTACT_EMAIL = "taigu.tw@gmail.com";

interface Props {
  /** Whether it replaces the whole screen, rather than one page inside its layout. */
  isWholeScreen?: boolean;
}

/**
 * The `errorElement` of routes: what PUB-R12 shows in place of a page that threw an
 * error. React Router logs the error to the console.
 */
export default function PageError({ isWholeScreen = false }: Props) {
  const { pathname } = useLocation();
  return (
    <>
      {isWholeScreen && <PageMeta title={`${TITLE} | Taigu`} noindex />}
      <PageMessage
        isWholeScreen={isWholeScreen}
        title={TITLE}
        description={
          <>
            <ClauseText text="Taigu 發生錯誤，已儲存的資料不受影響。如果重新整理後還是無法顯示，" />
            <span className={styles.contact}>
              請寄信到 <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>。
            </span>
          </>
        }
        actions={
          <>
            {pathname !== Env.frontendRootPath && (
              <Button asChild variant="light" size="l">
                {/* Loads the app anew, since what it keeps in memory may be what
                    made the page throw. */}
                <Link to={Env.frontendRootPath} reloadDocument>
                  返回首頁
                </Link>
              </Button>
            )}
            <Button
              variant="primary_fill"
              size="l"
              onClick={() => window.location.reload()}
            >
              重新整理
            </Button>
          </>
        }
      />
    </>
  );
}
