# 實作 <id>

實作要在一個沒寫過、也沒改過這份 plan 的 session 裡做。如果這段對話寫過或改過 plan NNNN，就停下來，請使用者開一個新的 session。

Checkout PR 的分支之後，先執行 `scripts/sdd/plan.sh ready NNNN`。它回報任何問題時，就停下來告訴使用者。

1. 讓分支跟上 `main`：
   - 分支從 `main` 分出來之後，如果 `main` 又有新的 commit，就把 `main` merge 進來（不要用 rebase 的）。
   - 如果 spec 檔有 merge 衝突，表示 `main` 和 plan 對不上，解衝突就等於修改 plan，要照第 3 步處理。
2. 照分支上的 spec 寫程式碼。Plan「設計稿」段落列出的畫面，照 `product-designer` skill 說的方式，依設計稿一個一個做出來。
3. 發現 plan 或 spec 寫錯，或有更好的做法時，照 `SKILL.md`「每條路徑都適用的規則」處理，並在這個分支上更新 plan 和 spec。核准 commit 之後，plan 或 spec 的任何修改都算偏差。
4. 用 `scripts/sdd/plan.sh archive NNNN` 封存 plan，再照 `references/finish.md` 收尾。
