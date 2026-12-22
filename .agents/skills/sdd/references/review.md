# 獨立 Review

流程裡有以下兩種 review：

- Doc review 找 spec 修改裡的矛盾與缺口。
- Code review 檢查分支有沒有照使用者核准或同意的內容做，以及程式碼寫得好不好。

Review 的範圍與輸入，由流程裡要求跑 review 的那個步驟指定。兩種 review 都照 `software-architect` skill 的 Code Review Loop 跑，它的面向、輪次、停止條件、報告格式與最後的回報方式都照用，從第 2 輪開始也一樣 review 完整的範圍。環境裡沒有這個 skill 時，停下來告訴使用者。

Standard Review 和 Spec Review 都要拿到流程指定的輸入。Spec Review 要比對的對象，依是哪一種 review 而定：

- Doc review 拿 spec 的修改，比對 plan 或使用者同意的內容。
- Code review 拿程式碼，比對 plan 或使用者同意的內容，以及分支上的 spec。

## 處理 Finding

- 修之前，先拿文件與程式碼查證 finding 是否成立。
- 能靠刪除或改寫既有的文字解決，就不要新增規則，因為新規則很容易帶出下一輪的 finding。

以下的 finding 要先問使用者，並附上你的建議：

- 你打算採取的處理方式（包括不修這個 finding）會改變 spec 描述的行為、change 的「做法」，或法律頁面的條文。
- Finding 是既有問題，也就是出在分支沒有新增或改寫的地方，而且在 `main` 上同樣會發生。給使用者的建議依情況選一種：
  - 問題就在這次本來要改的段落或函式裡，而且不難修：併進這次的工作。
  - 其他情況：照 `references/roadmap-conventions.md` 記到這個分支的 `roadmap.md`。

## 每一輪怎麼跑

1. 這一輪之前寫了或改了文件的文字時，先跑 prose review，有 `write-better` skill 就用它。Prose review 只改措辭，不改變規則、情境或決策的意思。
2. 把分支上的所有修改 commit 並 push，commit 訊息寫出是哪一種 review 的第幾輪，例如 `Doc review round 2`。這樣下一輪驗證 finding 有沒有解決時，用 `git diff <這個 commit>` 就能看到你的修正。
3. 開全新的 sub-agent 來 review。你用的工具沒辦法開 sub-agent 時，寫好指示，請使用者在新的 session 裡跑。

   只給 sub-agent 以下內容，不要附上你對這件工作的摘要或看法，因為 review 的價值就在於 sub-agent 沒有參與過這件工作：
   - 流程指定的輸入。
   - 本檔要求交給它的內容。
   - 負責 Verification 的 sub-agent，還要拿到 Code Review Loop 規定的內容。
4. 處理 finding。
5. 如果程式碼已經寫出來，而且第 4 步改到了 spec、測試或程式碼，依序做以下的事：
   1. 替新增或修改的情境補上測試或 `tests/manual/` 段落。
   2. 再跑一次自動檢查。
   3. 再跑一次可能受影響的手動檢查。

最後一輪之後如果又改了文件的文字，最後一次 push 之前也要跑 prose review。

分支的修改用以下指令取得：

```bash
git fetch origin main && git diff $(git merge-base origin/main HEAD)
```

不論哪一種 review，都要把以下幾點交給負責找 finding 的 sub-agent：

- 只回報 finding，不要改檔案，也不要回報措辭或標點。
- 每個 finding 寫出檔案與行號，以及在什麼具體情況下會出什麼問題。
- 既有問題也要回報，並標明是既有問題。
- 使用者已經決定的事不要回報，例如 plan 的「決策」，或 change 裡使用者同意的內容，除非它和 spec 矛盾。
- 好幾個不常見的條件同時成立才會出現的問題，只有在會讓使用者的資料遺失、金額算錯或存取控制失效時才回報。

## Doc Review

Spec 的修改都沒有改變文字的意思時，例如修錯字，不用跑 doc review。

除了流程指定的範圍，也要 review 和這些修改處理同一個輸入、狀態或術語的既有需求。

Standard Review 以 `references/spec-conventions.md` 為標準，並檢查以下幾點：

- 每個輸入與狀態，同時套用所有相關的規則之後，都剛好得到一個正確的結果。
- 每個情境的「結果」都能從需求推導出來，也判斷得出有沒有達成。
- 定義、圖與設計稿都和需求一致。
- 需求符合 `product.md`、`ui-guidelines.md`，以及 `architecture.md` 與程式碼註解記錄的限制。
- 該有的情境與圖都有，也沒有寫進不該寫的規則、情境或設計理由。

Spec Review 檢查以下幾點：

- Plan 或使用者同意的內容提到的行為，只要 `references/spec-conventions.md` 允許寫進 spec，spec 都寫了，而且意思相同。實作階段的偏差，以及「做法要點」裡註明還沒實測的行為除外。
- Spec 沒有改變其他行為。

結果取決於瀏覽器或外部服務還沒實測過的行為時，不要把猜測寫成規則。寫 plan 時，在「做法要點」寫出應該達到的結果，實作時再去實測這個行為。實作 plan 或進行 change 時，處理 finding 時就去實測。

## Code Review

Spec Review 檢查以下幾點：

- 程式碼的行為符合分支改過的每份 spec 裡的每個情境。
- Spec 描述的其他行為沒有改變。
- 程式碼遵守 `ui-guidelines.md`，以及 `architecture.md` 與程式碼註解記錄的限制，例如寫入資料之前要先檢查 Free 方案的額度。
- 每個測試都 assert 了情境的「結果」，因為 `make check-scenarios` 只檢查情境有沒有對應的測試。
- 自動測試能驗證的情境，都有自動測試，而不是只有手動檢查。
- 使用者看得到的新行為，只要 `references/spec-conventions.md` 允許寫進 spec，就有情境描述它。
- 資料庫 migration 與 API 的修改，在前端和後端部署時間錯開的那段期間，也不會讓 prod 出錯。
- 因為這次修改而過時的法律頁面，都換上了使用者同意的條文。
- 畫面有設計稿畫出的每個狀態，文案也相同，使用者微調過的地方除外。
- 有 plan 時，程式碼照「做法要點」處理有風險的項目，例如部署順序與資料 migration。程式碼在其他地方和 plan 不同，但沒有改變 spec 描述的行為時，不用回報。

Standard Review 除了 `software-architect` 的標準，還要檢查以下幾點：

- 程式碼必須維持的決策、限制與機制，以及它們依據的實測行為，都記錄在 `references/spec-conventions.md` 規定的地方，過時的紀錄也更新了。
- 畫面用的是共用元件與 design token，沒有抄設計稿自己的 CSS。

Code review 的修正如果改變了 spec 文字的意思，下一輪 code review 之前，先對這些 spec 修改跑 doc review。
