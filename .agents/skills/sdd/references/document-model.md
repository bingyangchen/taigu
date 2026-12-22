# 文件模型

本檔說明 `docs/`、`tests/manual/`、`design/` 底下每份文件放什麼，以及哪些描述的是目前的行為。讀或寫其中任何一份之前都要先讀本檔，不論這次的工作會不會修改這些文件。本檔提到的 `sdd` skill 檔案路徑，例如 `references/spec-conventions.md`，都是相對於 skill 的目錄 `.agents/skills/sdd/`。

<!-- prettier-ignore -->
| 路徑 | 放什麼 | 不放什麼（放在哪裡） |
| --- | --- | --- |
| `docs/specs/product.md` | 定位、目標使用者、範圍（包括每個方案提供什麼）、不做的事、術語表 | 行為的需求（能力的 spec）；技術選擇（`architecture.md`）；功能的時程（`roadmap.md`） |
| `docs/specs/architecture.md` | 目前的技術架構，附上設計理由：服務、部署、data model，以及 `references/spec-conventions.md` 規定不寫在程式碼註解裡的其他技術決策、限制與機制；還有「能力與網址對照」表 | 每項能力中使用者看得到的行為（能力的 spec）；規劃中的架構（實現它的 plan 或 change 的分支）；決策的完整討論（封存的 plan 或 PR）；確認功能可以正常運作的檢查，以及測試的步驟（不記錄）；agent 能從 repo 檔案讀到的東西，例如指令、設定值、CI job 的步驟（那些檔案）；`references/spec-conventions.md` 規定寫在程式碼註解裡的技術決策、限制與機制，以及它們所依據的實測行為（那則註解） |
| `docs/specs/ui-guidelines.md` | 每個畫面與每段 UI 文案都要遵守的規則 | 單一能力的行為（能力的 spec）；怎麼設計畫面（`product-designer` skill） |
| `docs/specs/capabilities/<capability>.md` | 一項產品能力已經實作的行為 | 規劃中的行為（在 PR merge 之前，放在實現它的 plan 或 change 的分支上的 spec 檔）；留給之後的 plan 處理的問題（`roadmap.md`）；另一條需求已經寫的規則（那條需求，用 ID 引用）；技術結構（`architecture.md`）；欄位、class、library 這類實作細節（程式碼；能力的 spec 與 `product.md` 的術語表只在 `references/spec-conventions.md`「Spec 寫哪些東西」允許時提到 table 名稱）；法律頁面的文字（程式碼） |
| `docs/plans/NNNN-slug.md` | PR 還沒 merge 的 plan，只存在那個 PR 的分支上 | 實作步驟（交給實作的人）；測試名稱（測試程式碼）；手動檢查的步驟（`tests/manual/`） |
| `docs/plans/archive/NNNN-slug.md` | 完成的 plan，以及在 plan 與實作還分成兩個 PR 的時期就放棄的 plan | 封存它的 PR merge 之後的任何修改；目前的行為（spec） |
| `docs/plans/roadmap.md` | 還沒完成的功能的願景、`main` 上等待修正的已知問題、既不新增能力也不修正錯誤行為的技術改善，以及這些還沒完成的工作之間的相依關係 | 詳細的需求（功能那個階段的 plan）；進行中的工作（它的 open PR）；已完成功能的描述（spec） |
| `docs/guides/<topic>.md` | 人和 agent 要手動執行的步驟：設定開發環境與日常開發流程（`development.md`），以及設定、部署與維運 prod（`operations.md`） | 系統與部署為什麼這樣運作（`architecture.md`）；產品行為（能力的 spec）；spec-driven 流程本身（`sdd` skill） |
| `tests/manual/<capability>.md` | `docs/specs/capabilities/<capability>.md` 中需要手動檢查的情境，每個情境的步驟與預期結果 | 檢查的結果（不記錄）；自動測試已經完整涵蓋的情境（測試程式碼） |
| `design/<feature>.html` | 用 `product-designer` skill 做的互動式畫面設計稿，包括 `references/spec-conventions.md` 規定不寫進 spec 的畫面細節 | `references/spec-conventions.md` 允許寫進 spec 的規則（能力的 spec）；正式的程式碼（`frontend/`）；實作開始之後畫面的樣子（`frontend/`；設計稿不會跟著實作更新，使用者微調畫面時改了什麼，設計稿也不會跟著改） |

`main` 分支上的 spec 只描述 `main` 上的程式碼實作了什麼。有兩個部分例外：`product.md` 裡的定位、目標使用者、範圍與不做的事，以及整份 `ui-guidelines.md`。這兩部分描述的是預期中的產品，每個 plan 和 change 都必須符合它們。`main` 上違反 `ui-guidelines.md` 某條規則的畫面就是有 bug，修好它就是讓行為回到 spec 寫的樣子。Plan 或 change 會把未來的行為寫進分支上的 spec 檔，這些文字要等 PR merge，才會和實作這些行為的程式碼一起進到 `main`。

封存的 plan 是歷史紀錄。絕對不要把它們當成目前的指引，只有想了解某件事為什麼是現在這樣時才讀。封存的 plan 和已 merge 的 PR 內文裡的需求 ID 與情境 ID，都是當時的 ID：這些 ID 後來可能已經被刪除、被搬到另一份 spec，或被重新使用。

`docs/specs/` 和 `roadmap.md` 寫的都不是定案。如果你看到比文件描述的更好的做法，就算那件事使用者已經做過決定，也要提出來，並說明取捨。如果某份文件記錄過為什麼不採用這個做法，也要回應那個理由。

你正在做的 plan 或 change 會改到那段文件時，照 `SKILL.md`「每條路徑都適用的規則」判斷要不要先問使用者。不會改到時，先照文件寫的做，等使用者同意才改。
