# Repo 裡的文件

本檔說明 `docs/`、`tests/manual/`、`design/` 底下的每份文件放什麼、不放什麼，以及哪些文件描述的是目前的行為。讀或寫這些文件之前，都要先讀本檔。

本檔提到的 `references/` 路徑，都從 `sdd` skill 的目錄 `.agents/skills/sdd/` 算起。「能力的 spec」指的是 `docs/specs/capabilities/<capability>.md`。

## 哪些文件描述目前的行為

`main` 上的 spec 只描述 `main` 上的程式碼已經實作的東西，但以下兩個部分例外：

- `product.md` 裡的定位、目標使用者、範圍與不做的事。
- 整份 `ui-guidelines.md`。

這兩個部分描述的是產品應該是什麼樣子，每個 plan 和 change 都必須符合。`main` 上的畫面如果違反 `ui-guidelines.md` 的某條規則，就是有 bug，修的時候要讓畫面符合規則。

Plan 或 change 的分支上，spec 可能寫了還沒上線的行為。這些文字要等 PR merge，才會和程式碼一起進到 `main`。

封存的 plan 是歷史紀錄，只有想了解某件事為什麼是現在這樣時才讀，絕對不要當成目前的指引。封存的 plan 和已經 merge 的 PR，內文寫的需求 ID 與情境 ID 都是當時的 ID，現在可能已經刪除、搬到另一份 spec，或被重新使用。

## 看到更好的做法時

`docs/specs/` 和 `roadmap.md` 寫的都不是定案。如果你有比文件更好的做法，就提出來並說明取捨，即使那件事使用者已經決定過也一樣。如果文件寫過為什麼不採用這個做法，也要回應那個理由。

提出來之後，能不能直接改，要看你正在做的 plan 或 change 會不會改到那段文件：

- 會改到：照 `SKILL.md`「每種工作流程都適用的規則」，判斷要不要先問使用者。
- 不會改到：先照文件寫的做，等使用者同意才改。

## 每份文件放什麼

### `docs/specs/product.md`

放產品的定位、目標使用者、範圍（包括每個方案提供什麼）、不做的事，以及術語表。

以下內容寫在別的地方：

- 行為的需求，寫在能力的 spec。
- 技術選擇，寫在 `architecture/` 底下的文件。
- 功能的時程，寫在 `roadmap.md`。

### `docs/specs/architecture.md`

只放以下內容：

- 服務圖。
- 「各主題的技術文件」表，列出 `architecture/` 底下的每份文件。
- 「能力與網址對照」表。

### `docs/specs/architecture/<topic>.md`

放一個技術主題目前的結構、決策、限制與機制，並附上設計理由，以及這些決策、限制與機制依據的實測行為。哪些內容寫在這裡、哪些寫在程式碼註解，以及要寫進哪一份文件，見 `references/spec-conventions.md`「技術決策、限制與機制寫在哪裡」。

以下內容寫在別的地方：

- 使用者看得到的行為，寫在能力的 spec。
- 規劃中的架構，寫在實現它的 plan 或 change 的分支上。
- 決策的完整討論，留在封存的 plan 或 PR 裡。
- 指令、設定值、CI job 的步驟這類內容，agent 直接讀 repo 裡的檔案就知道，不用再寫一次。

這份文件也不寫「測過某個功能可以正常運作」這類紀錄，或測試的步驟。

### `docs/specs/ui-guidelines.md`

放每個畫面與每段 UI 文案都要遵守的規則。

以下內容寫在別的地方：

- 只和某項能力有關的行為，寫在那項能力的 spec。
- 怎麼設計畫面，寫在 `product-designer` skill。

### `docs/specs/capabilities/<capability>.md`

放一項產品能力已經實作的行為。

以下內容寫在別的地方：

- 規劃中的行為，寫在實現它的 plan 或 change 的分支上。等 PR merge，才會進到 `main` 上的 spec。
- 留給之後的 plan 處理的問題，寫在 `roadmap.md`。
- 另一條需求已經寫過的規則，只用 ID 引用那條需求。
- 技術結構，寫在 `architecture/` 底下的文件。
- 欄位、class、library 這類實作細節，留在程式碼裡。Table 名稱有時候可以寫，見 `references/spec-conventions.md`「哪些規則要寫」。
- 法律頁面的文字，寫在程式碼裡。

### `docs/plans/NNNN-slug.md`

放 PR 還沒 merge 的 plan。這個檔案只存在那個 PR 的分支上。

以下內容不寫進 plan：

- 實作步驟，由負責實作的 agent 決定。
- 測試名稱，寫在測試程式碼。
- 手動檢查的步驟，寫在 `tests/manual/`。

### `docs/plans/archive/NNNN-slug.md`

放完成的 plan。以前 plan 與實作分成兩個 PR，那時候放棄的 plan 也在這裡。

PR merge 之後，就不要再修改封存的 plan。目前的行為要看 spec。

### `docs/plans/roadmap.md`

只放還沒完成的工作：

- 會讓產品多一項能力的功能。
- `main` 上的問題，以及技術上的改善。
- 這些工作之間的相依關係。

以下內容寫在別的地方：

- 詳細的需求，寫在 plan。
- 進行中的工作，看它的 open PR。
- 已完成的功能，寫在 spec。

### `docs/guides/<topic>.md`

放人和 agent 要手動執行的步驟：

- `development.md`：設定開發環境，以及日常的開發流程。
- `operations.md`：設定、部署與維運 prod。

以下內容寫在別的地方：

- 系統與部署為什麼這樣運作，寫在 `architecture/` 底下的文件。
- 產品行為，寫在能力的 spec。
- Spec-driven 流程本身，寫在 `sdd` skill。

### `tests/manual/<capability>.md`

放同名的能力 spec 裡需要手動檢查的情境，每個情境都有步驟與預期結果。

自動測試已經完整涵蓋的情境，只寫在測試程式碼。檢查的結果不記錄。

### `design/<feature>.html`

放互動式的畫面設計稿，用 `product-designer` skill 製作，包括 `references/spec-conventions.md` 規定不寫進 spec 的畫面細節。

以下內容寫在別的地方：

- `references/spec-conventions.md` 允許寫進 spec 的規則，寫在能力的 spec。
- 正式的程式碼，放在 `frontend/`。

實作開始之後，畫面長什麼樣子以 `frontend/` 為準。設計稿不會再更新，使用者微調畫面時也一樣。
