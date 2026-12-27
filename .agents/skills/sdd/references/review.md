# 獨立 Review

流程裡有兩種 review：

- **Doc review**：檢查 spec 的修改寫得好不好，以及有沒有照 plan 或使用者同意的內容寫。
- **Code review**：檢查程式碼寫得好不好，以及有沒有照分支上的 spec 做。也要和 plan 或使用者同意的內容比對。

兩種 review 都照 `software-architect` skill 的 Code Review Loop 跑，每一輪都要 review 完整的範圍。

Review 的範圍，以及要給 sub-agent 哪些輸入，寫在要求你跑 review 的那個步驟裡。

環境裡沒有 `software-architect` 或 `write-better` skill 時，停下來告訴使用者。

## 每一輪怎麼跑

1. 如果在這一輪之前寫了或改了文件的文字，先照 `write-better` skill 跑 prose review。Prose review 只改措辭，不改變規則、情境或決策的意思。
2. 把分支上的所有修改 commit 並 push。Commit 訊息寫出是哪一種 review 的第幾輪，例如 `Doc review round 2`。下一輪要驗證 finding 有沒有解決時，用 `git diff <這一輪的 commit> <下一輪的 commit>` 就能看到你的修正。
3. 開全新的 sub-agent 來 review。Prompt 只寫以下內容，不要附上你對這件工作的摘要或看法：
   - Code Review Loop 裡 Standard Review、Spec Review 或 Verification 的範本。
   - 要求你跑 review 的步驟所指定的範圍與輸入。
   - 下面「Prompt 要寫進哪些規則」，以及「Doc Review」或「Code Review」要求檢查的範圍與項目。
4. 處理 finding。
5. 如果程式碼已經寫出來，而且第 4 步改到了 spec、測試或程式碼，就照 `references/finish.md` 第 1 步和第 2 步，再檢查一次這些修改影響到的地方。

分支的修改用以下指令取得，`<commit>` 是這一輪的 commit：

```bash
git fetch origin main && git diff $(git merge-base origin/main <commit>) <commit>
```

## Prompt 要寫進哪些規則

Standard Review 和 Spec Review 的 prompt 都要寫進以下幾點：

- 用詞和標點符號的問題不用回報。
- 每個 finding 寫出檔案與行號，以及在什麼具體情況下會出什麼問題。
- 既有問題也要回報，並標明是既有問題。
- 使用者同意的內容（包括 plan 的「決策」）與同意之後的修改，照以下方式檢查：
  - Standard Review：做法有問題就回報，即使使用者已經同意。
  - Spec Review：只檢查有沒有照做，不評論做法好不好。
- Review change 時，Spec Review 也要檢查「使用者同意之後的修改」留言有沒有漏列修改。哪些修改要列，以 `references/change.md`「把使用者同意的內容存到 PR」的規則為準。
- 好幾個不常見的條件同時成立才會出現的問題，只有後果嚴重時才回報。

## 處理 Finding

- 動手修之前，先查文件與程式碼，確認 finding 是對的。
- 如果 finding 指出使用者同意的內容有問題，而且你查證之後也認為應該改，就照 `SKILL.md`「實作和使用者同意的內容不同時」，判斷要不要先問使用者。
- 能靠刪除或改寫既有的文字解決，就不要新增規則。
- 有些 finding 是既有問題，也就是出在分支沒有新增或改寫的地方，而且在 `main` 上同樣會發生。依情況處理：
  - 問題就在這次本來要改的段落或函式裡，而且不難修：在這次一起修。
  - 其他情況：照 `references/roadmap-conventions.md` 記到這個分支的 `roadmap.md`。

## Doc Review

如果 spec 的修改都沒有改變文字的意思，例如只是修錯字，就不用跑 doc review。

除了步驟指定的範圍，有些既有需求也要一起 review，也就是和這次修改的規則用到相同輸入、狀態或術語的那些。

Standard Review 以 `references/spec-conventions.md` 為標準，並檢查以下幾點：

- 每一種輸入與狀態都有規則涵蓋，而且規則之間不會互相衝突，得到的結果也是正確的。
- 每個情境的「結果」都能從需求推導出來，而且看得出有沒有達成。
- 定義、圖與設計稿都和需求一致。
- 需求符合 `product.md`、`ui-guidelines.md`，以及 `architecture.md` 與程式碼註解記錄的限制。
- 該有的情境與圖都有。
- Spec 裡沒有不該寫的規則、情境或設計理由。

如果某條規則的結果要看瀏覽器或外部服務怎麼運作，而且還沒實測過，就不要把猜測寫成規則：

- 寫 plan 時，把應該達到的結果寫在「做法要點」，留到實作時再實測。
- 其他時候先實測，再照實測到的行為寫 spec。

## Code Review

Spec Review 檢查以下幾點：

- 程式碼的行為符合分支改過的每份 spec 裡的每個情境。
- Spec 描述的其他行為沒有改變。
- 程式碼和使用者同意的內容一致。Plan 看分支上的 plan，change 看「使用者同意的內容」留言，加上「使用者同意之後的修改」留言。
- 程式碼遵守 `ui-guidelines.md`，以及 `architecture.md` 與程式碼註解記錄的限制，例如寫入資料之前要先檢查 Free 方案的額度。
- 每個測試都 assert 了情境的「結果」。
- 自動測試能驗證的情境，都有自動測試，而不是只有手動檢查。
- 使用者看得到的新行為，只要 `references/spec-conventions.md` 允許寫進 spec，就有情境描述它。
- 前端和後端只有一邊部署完成時，資料庫 migration 與 API 的修改也不會讓 prod 出錯。
- 因為這次修改而過時的法律頁面，都換上了使用者同意的條文。
- 畫面有設計稿畫出的每個狀態，文案也相同。但以下地方可以和設計稿不同：
  - 使用者微調過的地方。
  - 分支上的 plan，或「使用者同意之後的修改」留言已經改掉的地方。

Standard Review 除了 `software-architect` 的標準，還要檢查以下幾點：

- 程式碼必須維持的決策、限制與機制，以及它們依據的實測行為，都記錄在 `references/spec-conventions.md` 規定的地方。過時的紀錄也更新了。
- 畫面用的是共用元件與 design token，沒有抄設計稿自己的 CSS。

如果處理 code review 的 finding 時改變了 spec 文字的意思，就要再跑一次 doc review，才能開始下一輪 code review。這次 doc review 的範圍與輸入，也照 `references/finish.md` 第 4 步。
