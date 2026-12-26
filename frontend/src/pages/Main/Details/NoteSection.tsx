import type { ReactNode } from "react";

import styles from "./NoteSection.module.scss";
import Section, {
  SectionLoadError,
  SectionSkeleton,
  SectionTextButton,
} from "./Section";
import { useCompanyInfo } from "./useCompanyInfo";

interface Props {
  sid: string;
  onEdit: () => void;
}

/** The user's note on the stock (STOCK-R14). */
export default function NoteSection({ sid, onEdit }: Props) {
  const { companyInfo, status, failure } = useCompanyInfo(sid);
  const note = companyInfo?.note;

  let content: ReactNode;
  if (status === "loading") {
    content = <SectionSkeleton />;
  } else if (failure) {
    content = <SectionLoadError text="無法取得筆記。" failure={failure} />;
  } else if (note) {
    content = <p className={styles.text}>{note}</p>;
  } else {
    content = <p className={styles.empty}>還沒有筆記，可以記下你的觀察或交易想法。</p>;
  }
  return (
    <Section
      title="筆記"
      action={
        // Editing waits for the company data, which holds the note.
        status === "ready" && (
          <SectionTextButton onClick={onEdit}>
            {note ? "編輯" : "寫筆記"}
          </SectionTextButton>
        )
      }
    >
      {content}
    </Section>
  );
}
