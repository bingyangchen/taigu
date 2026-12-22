# 實作 Plan

實作要由另一個 session 來做，不能是寫 plan 的那一個。如果你在這段對話裡寫過或改過這份 plan，就停下來，請使用者開一個新的 session。

先 checkout PR 的分支，再執行 `scripts/sdd/plan.sh ready NNNN`。如果它回報任何問題，就停下來告訴使用者。

1. 讓分支跟上 `main`：
   - 分支從 `main` 分出來之後，如果 `main` 又有新的 commit，就把 `main` merge 進來（不要用 rebase 的）。
   - Spec 檔有 merge 衝突時，表示 plan 和 `main` 對不上。解衝突就等於修改 plan，要照第 3 步處理。
2. 照分支上的 spec 寫程式碼。Plan 的「設計稿」段落如果列了設計稿，就照 `product-designer` skill 的方式，把設計稿裡的畫面一個一個做出來。
3. 發現 plan 或 spec 寫錯，或有更好的做法時，照 `SKILL.md`「每種工作流程都適用的規則」處理，並在這個分支上更新 plan 和 spec。使用者核准之後，對 plan 或 spec 的任何修改都算「偏差」，收尾時會用 script 列出來。
4. 用 `scripts/sdd/plan.sh archive NNNN` 封存 plan，再照 `references/finish.md` 收尾。
