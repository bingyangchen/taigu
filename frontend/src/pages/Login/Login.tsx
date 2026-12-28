import { memo, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import google from "../../assets/google.png";
import Button from "../../components/Button/Button";
import FullLogo from "../../components/FullLogo/FullLogo";
import LoadingIcon from "../../components/LoadingIcon/LoadingIcon";
import NoticeText from "../../components/NoticeText/NoticeText";
import PageMeta from "../../components/PageMeta/PageMeta";
import PhoneFrame, { PhoneScreenshot } from "../../components/PhoneFrame/PhoneFrame";
import { SCREENS } from "../../components/PhoneFrame/screens";
import ToastList from "../../components/ToastList/ToastList";
import { useAppDispatch } from "../../redux/hooks";
import {
  loginWithDevTestAccount,
  loginWithGoogle,
} from "../../redux/slices/AccountSlice";
import Api, { getActionFailureMessage } from "../../utils/api";
import Env from "../../utils/env";
import { loadLoggedInPages } from "../../utils/loggedInPage";
import {
  makeNarrowLayoutHeightBelowQuery,
  useLegalPageLinkTarget,
  useMediaQuery,
} from "../../utils/mediaQuery";
import Nav from "../../utils/nav";
import { clearReturnUrl, consumeReturnUrl } from "../../utils/returnUrl";
import {
  getStartGoogleAuthorizationErrorMessage,
  makeGoogleCodeRequestBody,
  useGoogleAuthorization,
} from "../../utils/useGoogleAuthorization";
import { useLatestRef } from "../../utils/useLatestRef";
import styles from "./Login.module.scss";

const LOGIN_FAILED_MESSAGE = "登入失敗，請重新登入。";
const LOGIN_PATH = "/login";
const WELCOME_PATH = `${Env.frontendRootPath}welcome`;

// Phones shorter than this need the height for the panel, so the narrow layout
// leaves the phone out.
const PHONE_MIN_VIEWPORT_HEIGHT = 760;
const PHONE_HIDDEN_QUERY = makeNarrowLayoutHeightBelowQuery(PHONE_MIN_VIEWPORT_HEIGHT);

function Login() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const legalLinkTarget = useLegalPageLinkTarget();
  const isPhoneHidden = useMediaQuery(PHONE_HIDDEN_QUERY);
  const { isRequestingAuthorizationUrl, startGoogleAuthorization } =
    useGoogleAuthorization(LOGIN_PATH);

  // Read on the first render, so the page coming back from Google never shows a
  // button that would start a new authorization and void this one (ACCT-R1).
  const [isSigningIn, setIsSigningIn] = useState(() => searchParams.has("code"));
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDevLoginWaiting, setIsDevLoginWaiting] = useState(false);
  const [isAwaitingLoginCheck, setIsAwaitingLoginCheck] = useState(false);

  // Whether the user is logged in, once the check below finishes; a failed check
  // counts as logged out. A login button clicked before then waits for it, so a
  // logged-in user goes to the dashboard instead of signing in again (ACCT-R1).
  const loginCheckRef = useRef<Promise<boolean> | null>(null);

  // The sign-in below reads the query string after a request resolves, by which time
  // the URL may have changed.
  const searchParamsRef = useLatestRef(searchParams);

  useEffect(() => {
    // In parallel with the sign-in (ACCT-R18).
    if (searchParamsRef.current.has("code")) void loadLoggedInPages();

    const signIn = async (): Promise<void> => {
      const failSignIn = (error: unknown): void => {
        Nav.clearSearchParams();
        setIsSigningIn(false);
        setErrorMessage(getActionFailureMessage(error, LOGIN_FAILED_MESSAGE));
      };

      const loginCheck = Api.sendRequest("account/me", "get").then(Boolean);
      loginCheckRef.current = loginCheck.catch(() => false);

      let isLoggedIn = false;
      try {
        isLoggedIn = await loginCheck;
      } catch (error) {
        if (searchParamsRef.current.get("code")) {
          failSignIn(error);
          return;
        }
      }

      if (isLoggedIn) {
        clearReturnUrl();
        navigate(Env.frontendRootPath, { replace: true });
      } else if (searchParamsRef.current.get("code")) {
        try {
          const requestBody = makeGoogleCodeRequestBody(
            searchParamsRef.current,
            LOGIN_PATH,
          );
          await dispatch(loginWithGoogle(requestBody)).unwrap();

          Nav.clearSearchParams();

          navigate(consumeReturnUrl(), { replace: true });
        } catch (error) {
          failSignIn(error);
        }
      } else if (searchParamsRef.current.get("error")) {
        const isCanceled = searchParamsRef.current.get("error") === "access_denied";
        Nav.clearSearchParams();
        if (!isCanceled) setErrorMessage(LOGIN_FAILED_MESSAGE);
      }
    };
    void signIn();
  }, [dispatch, navigate, searchParamsRef]);

  const handleClickGoogle = async (): Promise<void> => {
    setErrorMessage(null);
    setIsAwaitingLoginCheck(true);

    // The check itself sends a logged-in user to the dashboard.
    if (await loginCheckRef.current) return;
    setIsAwaitingLoginCheck(false);
    try {
      await startGoogleAuthorization();
    } catch (error) {
      setErrorMessage(
        getStartGoogleAuthorizationErrorMessage(error, LOGIN_FAILED_MESSAGE),
      );
    }
  };

  const handleClickDevTestAccount = async (): Promise<void> => {
    setErrorMessage(null);
    setIsDevLoginWaiting(true);
    if (await loginCheckRef.current) return;
    try {
      await dispatch(loginWithDevTestAccount()).unwrap();
      navigate(consumeReturnUrl(), { replace: true });
    } catch (error) {
      setIsDevLoginWaiting(false);
      setErrorMessage(getActionFailureMessage(error, LOGIN_FAILED_MESSAGE));
    }
  };

  return (
    <main className={`${styles.main} ${isPhoneHidden ? styles.phone_hidden : ""}`}>
      <PageMeta title="登入 | Taigu" noindex />
      <ToastList />
      <section className={styles.stage}>
        <Link to={WELCOME_PATH} className={styles.logo_link} aria-label="Taigu 首頁">
          <FullLogo size="s" />
        </Link>
        <div className={styles.hero}>
          <p className={styles.headline}>
            你的投資，
            <br />
            不靠感覺。
          </p>
          {!isPhoneHidden && (
            <div className={styles.phone_slot}>
              <PhoneFrame priority className={styles.phone}>
                <PhoneScreenshot screen={SCREENS.dashboard} alt="" priority />
              </PhoneFrame>
            </div>
          )}
        </div>
        {!isPhoneHidden && (
          <p className={styles.caption}>畫面為示意，帳號與交易資料皆為虛構。</p>
        )}
      </section>

      <section className={styles.panel} aria-labelledby="login-title">
        <div className={styles.panel_top}>
          <Link to={WELCOME_PATH} className={styles.text_link}>
            認識 Taigu
          </Link>
        </div>
        <div className={styles.panel_main}>
          <h1 id="login-title">登入 Taigu</h1>
          {errorMessage && (
            <NoticeText
              notice={{ tone: "error", text: errorMessage }}
              placement="page"
              role="alert"
              className={styles.alert}
            />
          )}
          {isSigningIn ? (
            <div className={styles.status} role="status">
              <LoadingIcon />
              正在登入…
            </div>
          ) : (
            <>
              <Button
                variant="white"
                size="xl"
                bordered
                round
                className={styles.google_button}
                waiting={isAwaitingLoginCheck || isRequestingAuthorizationUrl}
                onClick={handleClickGoogle}
              >
                <img className={styles.google_logo} src={google} alt="" />
                使用 Google 帳號繼續
              </Button>
              {/* Build-time flag, so the prod bundle leaves this button out. */}
              {import.meta.env.DEV && (
                <Button
                  variant="light"
                  size="xl"
                  round
                  className={styles.dev_login_button}
                  waiting={isDevLoginWaiting}
                  onClick={handleClickDevTestAccount}
                >
                  以測試帳號登入
                </Button>
              )}
            </>
          )}
          <p className={styles.note}>
            新帳號可以免費試用{" "}
            <span className={styles.nowrap}>Standard 方案一個月</span>。
          </p>
        </div>
        <nav className={styles.legal} aria-label="法律頁面">
          <Link to="/terms-of-service" target={legalLinkTarget}>
            服務條款
          </Link>
          <Link to="/privacy-policy" target={legalLinkTarget}>
            隱私權政策
          </Link>
        </nav>
      </section>
    </main>
  );
}

export default memo(Login);
