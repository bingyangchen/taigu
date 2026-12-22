# 獨立 Review

流程裡有兩種 review，範圍與輸入都由要求跑 review 的那個步驟指定：

- Doc review 找 spec 修改裡的矛盾與缺口。
- Code review 檢查分支有沒有照使用者核准或同意的內容做，以及程式碼寫得好不好。

## 哪些 Finding 要修，什麼時候停

Reviewer 每一輪都找得到新的 finding。如果每個 finding 都用一條新規則來補，新規則又會帶出下一輪的 finding，review 就停不下來。所以兩種 review 都照以下的標準，不照 `software-architect` skill 的停止條件：

- 會造成錯誤結果的 finding 一定要修，例如：程式碼和 spec 或 change 的「做法」不同、照 spec 做會算錯金額、兩條規則對同一個情況給出不同的結果，或測試沒有驗證情境的「結果」。使用者決定這次不修的除外。
- 其他 finding 由你判斷值不值得修。
- 修之前，先拿文件與程式碼查證 finding 是否成立。
- 能靠刪除或改寫既有的文字解決，就不要新增規則。
- 某一輪的 finding 查證之後，如果沒有一個是一定要修的，就停。為其他 finding 做的修改不用再 review，除非改動大到可能造成新的錯誤。
- 同一種 review 跑了 5 輪還停不下來，就先不要再跑，告訴使用者為什麼停不下來，由使用者決定怎麼做。

以下的 finding 要先問使用者，並附上你的建議：

- 解決方式會改變 spec 描述的行為、change 的「做法」，或法律頁面的條文。
- Finding 是既有問題，也就是出在分支沒有新增或改寫的地方，而且在 `main` 上同樣會發生。給使用者的建議依情況選一種：
  - 問題就在這次本來要改的段落或函式裡，而且不難修：併進這次的工作。
  - 其他情況：照 `references/roadmap-conventions.md` 記到這個分支的 `roadmap.md`。

最後告訴使用者哪些 finding 沒有修，各用一句話寫出原因。

## 每一輪怎麼跑

1. 這一輪之前寫了或改了文件的文字時，先跑 prose review，有 `write-better` skill 就用它。Prose review 只改措辭，不改變規則、情境或決策的意思。最後一次 push 之前也要跑。
2. 把分支上的所有修改 commit 並 push，commit 訊息寫出是哪一種 review 的第幾輪，例如 `Doc review round 2`。這樣下一輪用 `git diff <這個 commit>` 就能看到這一輪之後改了什麼。
3. 開全新的 sub-agent 來 review，不要自己 review。只給它流程指定的輸入，以及本檔要求交給它的內容，不要附上你對這件工作的摘要或看法，因為 review 的價值就在於 sub-agent 沒有參與過這件工作。你用的工具沒辦法開 sub-agent 時，寫好指示，請使用者在新的 session 裡跑。
4. 處理 finding。程式碼已經寫出來之後，只要改到 spec、測試或程式碼，就要補上情境的測試或 `tests/manual/` 段落，再跑一次自動檢查，以及可能受影響的手動檢查。

分支的修改用以下指令取得：

```bash
git fetch origin main && git diff $(git merge-base origin/main HEAD)
```

不論哪一種 review，都要把以下幾點交給 sub-agent：

- 只回報 finding，不要改檔案，也不要回報措辭或標點。
- 每個 finding 寫出檔案與行號，以及在什麼具體情況下會造成什麼錯誤的結果。沒有會造成錯誤結果的情況時，也要寫明。
- 既有問題也要回報，並標明是既有問題。
- 使用者已經決定的事不要回報，例如 plan 的「決策」，或 change 裡使用者同意的內容，除非它和 spec 矛盾。
- 好幾個不常見的條件同時成立才會出現的問題，只有在會讓使用者的資料遺失、金額算錯或存取控制失效時才回報。

## Doc Review

Spec 的修改都沒有改變文字的意思時，例如修錯字，不用跑 doc review。

把以下的檢查項目也交給 sub-agent。範圍除了流程指定的修改，也包括和這些修改處理同一個輸入、狀態或術語的既有需求：

- 每個輸入與狀態，同時套用所有相關的規則之後，都剛好得到一個正確的結果。
- 每個情境的「結果」都能從需求推導出來，也判斷得出有沒有達成。
- 定義、圖與設計稿都和需求一致。
- 需求符合 `product.md`、`ui-guidelines.md`，以及 `architecture.md` 與程式碼註解記錄的限制。
- 該有的情境與圖都有，也沒有寫進不該寫的規則、情境或設計理由，標準見 `references/spec-conventions.md`。

從第 2 輪開始，同時開兩個 sub-agent：一個只確認先前的 finding 解決了沒有，另一個只看上一輪之後的修改，找新的問題，而且不給它先前的 finding。分開是因為看過先前 finding 的 sub-agent 會把注意力放在那些 finding 上，漏掉修改裡的新問題。

結果取決於瀏覽器或外部服務還沒實測過的行為時，不要把猜測寫成規則。Plan 在「做法要點」寫出應該達到的結果，留到實作時實測；其他流程現在就實測。

## Code Review

照 `software-architect` skill 的 Code Review Loop 跑，它的 aspect、prompt 與報告格式都照用。環境裡沒有這個 skill 時，停下來告訴使用者。

流程指定的輸入，Standard Review 和 Spec Review 兩個 aspect 都要拿到。Spec Review 拿這些輸入當作需求來比對，並檢查以下幾點：

- 分支改過的 spec 裡，程式碼的行為都符合每個情境，而 spec 描述的其他行為沒有改變。
- 程式碼遵守 `ui-guidelines.md`，以及 `architecture.md` 與程式碼註解記錄的限制，例如寫入資料之前要先檢查 Free 方案的額度。
- 每個測試都 assert 了情境的「結果」。`make check-scenarios` 只檢查情境有沒有對應的測試。自動測試做得到的，沒有只靠手動檢查。
- 使用者看得到的新行為，只要 `references/spec-conventions.md` 允許寫進 spec，就有情境描述它。
- 資料庫 migration 與 API 的修改，在前端和後端部署時間錯開的那段期間，也不會讓 prod 出錯。
- 因為這次修改而過時的法律頁面，都換上了使用者同意的條文。
- 畫面有設計稿畫出的每個狀態，文案也相同，使用者微調過的地方除外。
- 有 plan 時，程式碼遵守「做法要點」裡有風險的項目。其他和 plan 不同、但沒有改變 spec 描述的行為的地方，是實作上的選擇，不用回報。

Standard Review 另外檢查：

- 程式碼必須維持的決策、限制與機制，以及它們依據的實測行為，都記錄在 `references/spec-conventions.md` 規定的地方，過時的紀錄也更新了。
- 畫面用的是共用元件與 design token，沒有抄設計稿自己的 CSS。

Code review 的修正如果改變了 spec 文字的意思，下一輪 code review 之前，先對這些 spec 修改跑一輪 doc review。
