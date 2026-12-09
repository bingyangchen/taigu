import React from "react";

import * as Icons from "../../icons";
import type { StepGuide } from "../../utils/appInstall";
import { useIsNarrowLayout } from "../../utils/mediaQuery";
import BottomSheet from "../BottomSheet/BottomSheet";
import Button from "../Button/Button";
import Modal from "../Modal/Modal";
import styles from "./InstallGuide.module.scss";

const TITLE = "加入主畫面";

function ShareButtonName() {
  return (
    <span className={styles.nowrap}>
      「分享」
      <span className={styles.inline_icon}>
        <Icons.IconShare sideLength="18" />
      </span>
    </span>
  );
}

/** Safari's ⋯ button on the iPhone: three dots in a circle, like the button itself. */
function MoreButtonGlyph() {
  return (
    <svg
      className={styles.more_glyph}
      width="22"
      height="22"
      viewBox="0 0 22 22"
      role="img"
      aria-label="⋯"
    >
      <circle cx="11" cy="11" r="11" />
      <circle className={styles.dot} cx="6" cy="11" r="1.6" />
      <circle className={styles.dot} cx="11" cy="11" r="1.6" />
      <circle className={styles.dot} cx="16" cy="11" r="1.6" />
    </svg>
  );
}

// Button names are those of the Traditional Chinese interface of the iOS 26.2
// simulator. With Safari's default 「精簡」 tab layout, the iPhone
// shows only 「⋯」 beside the address bar, and 「分享」 is inside it; with 「下方」 or
// 「上方」, 「分享」 sits in the middle of the bottom toolbar. The iPad puts 「分享」 at
// the top right. The share sheet has two 「更多」; the one that leads to 「加入主畫面」
// ends the bottom row, and 「加入主畫面」 is not among the actions shown at first.
// 「打開為網頁 App」 is on by default.
const SAFARI_LAST_STEPS = [
  <>點最下面一排的「更多」，再點「加入主畫面」。</>,
  <>確認「打開為網頁 App」已開啟，再點「加入」。</>,
];

function getSteps(guide: StepGuide): React.ReactNode[] {
  if (guide.browser === "chrome") {
    return [
      <>
        點網址列右側的
        <ShareButtonName />。
      </>,
      <>點「加入主畫面」。</>,
      <>點「加入」。</>,
    ];
  }
  if (guide.device === "ipad") {
    return [
      <>
        點右上角的
        <ShareButtonName />。
      </>,
      ...SAFARI_LAST_STEPS,
    ];
  }
  return [
    <>
      點網址列旁的 <MoreButtonGlyph /> 按鈕，再點
      <ShareButtonName />。
      <span className={styles.hint}>下方工具列有「分享」按鈕的話，直接點它。</span>
    </>,
    ...SAFARI_LAST_STEPS,
  ];
}

function GuideSteps({ guide }: { guide: StepGuide }) {
  const browserName = guide.browser === "chrome" ? "Chrome" : "Safari";
  return (
    <>
      <p className={styles.lead}>
        在 {browserName} 照著做，之後就能從主畫面直接開啟 Taigu。
      </p>
      <ol className={styles.steps}>
        {getSteps(guide).map((step, index) => (
          <li key={index}>
            <span>{step}</span>
          </li>
        ))}
      </ol>
    </>
  );
}

/** INSTALL-R1's steps to add Taigu to the home screen. */
export default function InstallGuide({
  guide,
  onClose,
}: {
  guide: StepGuide;
  onClose: () => void;
}) {
  const isNarrowLayout = useIsNarrowLayout();
  if (isNarrowLayout) {
    return (
      <BottomSheet title={TITLE} onClickBackground={onClose}>
        {(close) => (
          <div className={`${styles.main} ${styles.in_sheet}`}>
            <h2 className={styles.sheet_title} aria-hidden="true">
              {TITLE}
            </h2>
            <GuideSteps guide={guide} />
            <Button
              variant="primary_fill"
              size="action"
              className={styles.sheet_button}
              onClick={() => close()}
            >
              知道了
            </Button>
          </div>
        )}
      </BottomSheet>
    );
  }
  return (
    <Modal
      title={TITLE}
      layout="auto"
      discardButtonProps={{
        children: "知道了",
        variant: "primary_fill",
        onClick: onClose,
      }}
    >
      <div className={styles.main}>
        <GuideSteps guide={guide} />
      </div>
    </Modal>
  );
}
