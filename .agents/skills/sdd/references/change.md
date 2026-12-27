# Change

Change 從頭到尾只用一個 session、一個分支和一個 PR。使用者先同意這個 change 要做什麼，你才能開始寫程式碼或改 spec。Change 也可以改變 spec 描述的行為。

1. 讀資料：
   - 讀 `SKILL.md`「向使用者建議工作流程」列的東西。
   - 從 `roadmap.md` 的「問題與改善」，找出這個 change 會解決哪些問題、完成哪些改善。除了 `main` 上的 `roadmap.md`，open PR 的 diff 也要看。
2. 談定工作流程，並釐清問題：
   - 使用者沒有指定工作流程時，照 `SKILL.md`「向使用者建議工作流程」提出建議。
   - 工作流程談定之後，從最新的 `main` 開 `change/slug` 分支。如果你把工作流程的建議和第 3 步的內容寫在同一則訊息裡，就等使用者兩者都同意再開分支。
   - 照 `SKILL.md`「釐清還沒定案的問題」跟使用者釐清。得到的答案都寫進第 3 步的訊息，放在「做法」或「Spec 變更」裡適合的位置。如果對話在訊息送出之前被壓縮，找不到使用者的答案了，就再問一次。
3. 取得使用者同意：
   1. 先讀 `references/spec-conventions.md`。裡面規定了 spec 可以寫什麼，以及怎麼寫出每件事是前端還是後端做的。
   2. 照下面「請使用者同意的內容怎麼寫」，把「問題」、「原因」、「做法」與「Spec 變更」告訴使用者，等使用者同意。
   3. 照下面「把使用者同意的內容存到 PR」留言，再開始第 4 步。
4. 修改 spec。Change 不會改到 `docs/specs/` 時，跳過這一步。
   - 讓 spec 讀起來就是 change merge 之後的樣子。需求、情境、設計理由、術語、圖，以及 `architecture.md` 的段落，都照 `references/spec-conventions.md` 寫。
   - 有些紀錄現在還不能寫：
     - 實測行為的紀錄，等你實測過再寫。
     - 新機制的紀錄，等第 5 步完成了相關的程式碼再寫。
   - 如果這一步改了 `docs/specs/` 底下的文件，且有造成實質意義上的改動，就跑 doc review（見 `references/review.md`）。輸入是：
     - 「使用者同意的內容」留言，以及「使用者同意之後的修改」留言（如果有的話），用下面「把使用者同意的內容存到 PR」的指令讀取。
     - 分支在 `docs/specs/` 底下的修改，也就是 review 的範圍。
     - 「做法」指定的設計稿（如果有的話）。
   - 開始第 5 步之前，把處理 finding 時改的東西都 commit。
5. 實作。過程中可能遇到以下情況：
   - `main` 有新的 commit：把 `main` merge 進分支。如果解完 spec 的衝突之後，使用者同意的「Spec 變更」必須跟著改變，就照下一項處理。
   - 「做法」或「Spec 變更」需要改變：照 `SKILL.md`「每種工作流程都適用的規則」處理。內容改了，就照下面「把使用者同意的內容存到 PR」更新「使用者同意之後的修改」留言。
   - 開始實作之後，才出現 `SKILL.md`「選 Plan 還是 Change？」列的訊號：停下來，建議使用者改用 plan。
6. 照 `references/finish.md` 收尾。

## 請使用者同意的內容怎麼寫

### 問題

寫使用者或系統目前遇到什麼狀況，或這個 change 要新增或改變什麼行為。

如果 spec 和程式碼不一致，就寫出哪裡不一致，請使用者確認哪一邊才對：

- 程式碼才對：這個 change 要修改 spec。
- Spec 才對：這個 change 就是修 bug，讓程式碼回到 spec 寫的樣子。

### 原因

寫造成問題的原因。如果是重構、改善效能或新增行為，就寫為什麼值得做。

### 做法

寫這個 change 打算怎麼解決問題。有以下情況時，也要寫進來：

- 這個 change 不會改變 spec 描述的行為：說明行為為什麼維持原樣。
- 這個 change 新增或修改了程式碼必須維持的限制，例如「每次寫入都要經過某個 service」：寫出這個限制。
- 這個 change 包含重要的功能、UI 或版面的修改：先照 `product-designer` skill 畫好設計稿，再寫出它的位置。使用者同意「做法」，就等於同意了設計稿。
- 某個法律頁面會因此過時：寫出是哪個頁面，以及新的條文。

### Spec 變更

逐條寫出這個 change 會新增、修改或刪除哪些需求與情境，以及規則會變成什麼。有 ID 的要寫出 ID。沒有改變任何 spec 描述的行為時，寫「無」。

以下修改也要寫在這裡：

- Spec 的規則改了，但程式碼不用改，因為程式碼的行為本來就和新的規則一樣。
- 新增的術語，以及意思有變的術語或定義。寫「Spec 變更」時，把它們放在用到它們的那條需求底下。
- 使用者要求修改 `ui-guidelines.md`，或 `product.md` 的定位、目標使用者、範圍與不做的事。
  - 附上新的規則文字。
  - 如果新的 UI 規則會讓 `main` 上的某些畫面違規，就列出那些畫面，並寫明哪些在這個 change 裡修、哪些記到 `roadmap.md`。

有些 spec 修改沒有改變任何規則的意思，不需要使用者同意，例如：

- 修改圖或設計理由。
- 記錄實測行為，或在 `architecture.md` 記錄程式碼已經有的機制。
- 刪掉 `references/spec-conventions.md` 規定不寫進 spec 的規則或情境。
- 替使用者已經同意的規則，補上 `references/spec-conventions.md` 要求的邊界情境。
- 照 `references/spec-conventions.md` 的要求，替分支上新增的 ID 重新編號。

## 把使用者同意的內容存到 PR

1. 如果分支還沒有比 `main` 多出任何 commit，就用 `git commit --allow-empty` 建立一個空的 commit。
2. 如果分支還沒有 PR，就 push 分支，再開 draft PR。
3. 用 `gh pr comment --body-file <file>` 留言。第一行寫 `## 使用者同意的內容`，接著一字不改地貼上「問題」、「原因」、「做法」與「Spec 變更」。之後不要編輯這則留言。

如果分支後來的修改和第一則留言不同，就另外留第二則留言。第一行寫 `## 使用者同意之後的修改`，接著逐項寫出原本怎麼寫、改成什麼、為什麼改。之後都編輯這一則，讓它只列出目前和第一則不同的地方。如果某項修改照「請使用者同意的內容怎麼寫」不必寫進這四段，就不要列。

用以下指令可以讀出這兩則留言的網址與內容：

```bash
gh pr view --json comments --jq '.comments[] | select(.viewerDidAuthor and (.body | startswith("## 使用者同意"))) | .url, .body'
```

用以下指令編輯第二則留言，並把 `<id>` 換成留言網址裡 `issuecomment-` 後面的數字：

```bash
gh api --method PATCH "repos/{owner}/{repo}/issues/comments/<id>" --field body=@<file>
```
