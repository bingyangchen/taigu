import MD5 from "crypto-js/md5";
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import Avatar from "../../../components/Avatar/Avatar";
import BeautifulBlock from "../../../components/BeautifulBlock/BeautifulBlock";
import BottomSheet from "../../../components/BottomSheet/BottomSheet";
import Button from "../../../components/Button/Button";
import Form from "../../../components/Form/Form";
import LabeledInputV2 from "../../../components/LabeledInputV2/LabeledInputV2";
import Modal from "../../../components/Modal/Modal";
import { useAppDispatch, useAppSelector } from "../../../redux/hooks";
import { updateAccountInfo } from "../../../redux/slices/AccountSlice";
import { useHoldReloadWhileFilling } from "../../../utils/appUpdate";
import { useIsNarrowLayout } from "../../../utils/mediaQuery";
import { formatNumber } from "../../../utils/number";
import { returnToSettings } from "../../../utils/router";
import { countCharacters } from "../../../utils/text";
import Util from "../../../utils/util";
import styles from "./UserInfo.module.scss";

const USERNAME_MAX_LENGTH = 64;
const AVATAR_URL_MAX_LENGTH = 2048;

function getUsernameProblem(trimmedUsername: string): string | null {
  const length = countCharacters(trimmedUsername);
  return length === 0 || length > USERNAME_MAX_LENGTH
    ? `名字需為 1 到 ${USERNAME_MAX_LENGTH} 個字。`
    : null;
}

function getAvatarUrlProblem(trimmedAvatarUrl: string): string | null {
  if (trimmedAvatarUrl === "") return null;
  if (Util.validateAndSanitizeUrl(trimmedAvatarUrl) === null) {
    return "頭像位置需為 http:// 或 https:// 開頭的網址。";
  }
  return countCharacters(trimmedAvatarUrl) > AVATAR_URL_MAX_LENGTH
    ? `頭像位置不能超過 ${formatNumber(AVATAR_URL_MAX_LENGTH)} 個字。`
    : null;
}

function UserInfo() {
  const savedAvatarUrl = useAppSelector((state) => state.account.avatar_url);
  const savedUsername = useAppSelector((state) => state.account.username);
  const email = useAppSelector((state) => state.account.email);
  const dispatch = useAppDispatch();
  const location = useLocation();
  const navigate = useNavigate();
  const isNarrowLayout = useIsNarrowLayout();
  const [validGravatarUrl, setValidGravatarUrl] = useState<string | null>(null);
  const [avatarUrl, setAvatarUrl] = useState(savedAvatarUrl ?? "");
  const [username, setUsername] = useState(savedUsername);
  const [activeModalName, setActiveModalName] = useState<"gravatar" | null>(null);
  const [shouldBlinkAvatarInput, setShouldBlinkAvatarInput] = useState(false);
  const [isShowingErrors, setIsShowingErrors] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const usernameInputRef = useRef<HTMLInputElement>(null);
  useHoldReloadWhileFilling();

  const trimmedUsername = username.trim();
  const usernameProblem = getUsernameProblem(trimmedUsername);
  const trimmedAvatarUrl = avatarUrl.trim();
  const avatarUrlProblem = getAvatarUrlProblem(trimmedAvatarUrl);

  useLayoutEffect(() => {
    setUsername(savedUsername);
  }, [savedUsername]);
  useLayoutEffect(() => {
    setAvatarUrl(savedAvatarUrl ?? "");
  }, [savedAvatarUrl]);

  useEffect(() => {
    if (!email) return;
    const checkIfGravatarExists = async (): Promise<void> => {
      const emailHash = MD5(email.toLowerCase().trim()).toString();

      // `d=404` makes gravatar.com answer 404 instead of a default image when the
      // email has no avatar (ACCT-R10).
      const url = `https://www.gravatar.com/avatar/${emailHash}?d=404&s=128`;
      const response = await fetch(url);
      setValidGravatarUrl(response.ok ? url : null);
    };
    void checkIfGravatarExists();
  }, [email]);

  const handleClickGravatarApply = (): void => {
    if (validGravatarUrl) {
      setAvatarUrl(validGravatarUrl);
      setActiveModalName(null);
      setShouldBlinkAvatarInput(true);
      setTimeout(() => setShouldBlinkAvatarInput(false), 500);
    }
  };

  const handleClickSave = async (): Promise<void> => {
    if (avatarUrlProblem !== null || usernameProblem !== null) {
      setIsShowingErrors(true);
      (avatarUrlProblem === null ? usernameInputRef : avatarInputRef).current?.focus();
      return;
    }

    setIsSaving(true);
    try {
      await dispatch(
        updateAccountInfo({ avatar_url: trimmedAvatarUrl, username: trimmedUsername }),
      ).unwrap();
    } catch {
      // The API layer reports a failed request with a toast; the input stays.
      return;
    } finally {
      setIsSaving(false);
    }
    returnToSettings({ location, navigate });
  };

  return (
    <>
      {activeModalName === "gravatar" &&
        (isNarrowLayout ? (
          <BottomSheet onClickBackground={() => setActiveModalName(null)}>
            <div className={styles.gravatar_modal_content}>
              <Avatar url={validGravatarUrl} className={styles.gravatar_preview} />
              <div className={styles.gravatar_bottom_sheet_buttons}>
                <Button
                  variant="primary_fill"
                  size="action"
                  round
                  onClick={handleClickGravatarApply}
                >
                  套用
                </Button>
                <Button
                  variant="transparent"
                  size="action"
                  round
                  onClick={() => setActiveModalName(null)}
                >
                  捨棄
                </Button>
              </div>
            </div>
          </BottomSheet>
        ) : (
          <Modal
            title="使用 Gravatar 頭像"
            discardButtonProps={{
              children: "捨棄",
              variant: "light",
              onClick: () => setActiveModalName(null),
            }}
            submitButtonProps={{
              children: "套用",
              variant: "primary_fill",
              onClick: handleClickGravatarApply,
            }}
          >
            <div className={styles.gravatar_modal_content}>
              <Avatar url={validGravatarUrl} className={styles.gravatar_preview} />
            </div>
          </Modal>
        ))}
      <div className={styles.main}>
        <Form
          primaryFooterButton={
            <Button
              variant="primary_fill"
              size="action"
              disabled={isSaving}
              waiting={isSaving}
              onClick={handleClickSave}
            >
              儲存
            </Button>
          }
          secondaryFooterButton={
            <Button
              variant="light"
              size="action"
              onClick={() => returnToSettings({ location, navigate })}
            >
              捨棄
            </Button>
          }
        >
          <Avatar url={avatarUrl} className={styles.avatar_preview} />
          {validGravatarUrl && (
            <button
              className={styles.gravatar_button}
              onClick={() => setActiveModalName("gravatar")}
            >
              使用 Gravatar 頭像
            </button>
          )}
          <BeautifulBlock>
            <div className={styles.avatarInputWrapper}>
              {shouldBlinkAvatarInput && <div className={styles.blinkOverlay} />}
              <LabeledInputV2
                title="頭像位置"
                value={avatarUrl}
                error={isShowingErrors ? avatarUrlProblem : null}
                inputRef={avatarInputRef}
                onChange={setAvatarUrl}
                autoFocus
              />
            </div>
            <LabeledInputV2
              title="名字"
              value={username}
              error={isShowingErrors ? usernameProblem : null}
              inputRef={usernameInputRef}
              onChange={setUsername}
            />
          </BeautifulBlock>
        </Form>
      </div>
    </>
  );
}

export default memo(UserInfo);
