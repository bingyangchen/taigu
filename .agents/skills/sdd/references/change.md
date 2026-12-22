# Change

Change 在一個 session 裡完成。寫任何程式碼或 spec 文字之前，使用者要先同意這個 change 要做什麼；接著由同一個 session 在一個分支上修改 spec 與程式碼，最後用一個 PR merge 進 `main`。Change 也可以改變 spec 描述的行為；什麼時候比較適合選 plan，見 `SKILL.md` 的「選擇路徑」。

1. 照 `SKILL.md`「建議路徑」列的項目，讀這件工作會碰到的東西。也要讀 `roadmap.md` 的「已知問題」與「技術改善」，找出這個 change 會修掉的問題與會完成的改善。`main` 上的 `roadmap.md` 和 open PR 的 diff 都要看。
2. 談定路徑，並釐清還沒定案的問題：
   - 使用者沒有指定路徑時，照 `SKILL.md` 的描述跟使用者談定路徑。
   - 路徑談定之後，從最新的 `main` 開 `change/slug` 分支。如果路徑的建議和第 3 步的內容放在同一則訊息裡，等使用者兩者都同意之後再開分支。
   - 照 `SKILL.md`「釐清還沒定案的問題」釐清問題，並把每個答案寫進第 3 步那則訊息裡，放在「做法」或「Spec 變更」中適合的位置。那則訊息送出之前，如果對話被壓縮、答案不見了，就再問一次。
3. 寫任何程式碼或 spec 文字之前，先讀 `references/spec-conventions.md`，裡面規定了 spec 可以寫什麼，以及 spec 的文字要怎麼寫出每件事由哪個元件負責。接著把 change 的「問題」、「原因」、「做法」與「Spec 變更」告訴使用者，等使用者同意。這四段的寫法如下：
   - 「問題」寫使用者或系統目前遇到什麼狀況，或這個 change 要新增或改變什麼行為。
   - 「原因」寫造成問題的原因；如果是重構、效能改善或新增行為，就寫為什麼值得做這個修改。
   - 「做法」寫這個 change 怎麼運作。
   - 「Spec 變更」寫行為上的變化：這個 change 新增、修改或刪除的每條需求與每個情境，有 ID 的寫出 ID，並寫出規則會變成什麼。沒有改變任何 spec 描述的行為時寫「無」，並在「做法」說明行為為什麼維持原樣。

   寫這四段時，還要注意以下幾點：
   - 使用者要求修改 `ui-guidelines.md`，或 `product.md` 的定位、目標使用者、範圍、不做的事時，把這些修改連同新的規則文字寫在「Spec 變更」。新的 UI 規則如果讓 `main` 上的某些畫面違規，也把這些畫面列出來，寫明哪些在這個 change 裡修、哪些記到 `roadmap.md`。
   - 這個 change 新增的術語，以及意思有變的術語或 spec 裡的定義，也寫在「Spec 變更」，放在用到這些術語或定義的需求底下。
   - 只要改了需求或情境的規則，就要寫在「Spec 變更」，即使程式碼的行為已經和新的文字一樣。
   - Spec 和程式碼不一致時，在「問題」寫出哪裡不一致，由使用者確認哪一邊才是對的：如果程式碼才是對的，change 就修改 spec；如果 spec 才是對的，change 就是修 bug，讓程式碼回到 spec 寫的樣子。
   - 不改變行為的 spec 修改不需要使用者同意，例如：
     - 圖或設計理由。
     - 實測行為的紀錄，或在 `architecture.md` 記錄程式碼已經有的機制。
     - 刪掉 `references/spec-conventions.md` 規定不寫進 spec 的規則或情境。
     - `references/spec-conventions.md` 要求某條已同意規則的某個邊界要有情境時，替那個邊界加上情境。
     - 照 `references/spec-conventions.md` 的要求，重新編號分支上新增的 ID。
   - `references/spec-conventions.md` 規定了某些限制要記錄在哪裡，例如「每次寫入都要經過某個 service」這種限制。這個 change 新增或修改這類限制時，寫在「做法」裡，讓使用者同意。
   - Change 對畫面的修改，如果是 `product-designer` skill 會畫設計稿的那一種，先畫好設計稿，並在「做法」裡寫出設計稿的位置；使用者同意「做法」，就等於同意了設計稿。
   - 如果 change 讓某個法律頁面過時，在「做法」寫出那個頁面與新的條文。

   使用者同意之後，先把這四段的原文存到 PR 的留言，再開始第 4 步。做法如下：
   1. 分支上還沒有自己的 commit 時，用 `git commit --allow-empty` 建立一個空的 commit。
   2. 分支還沒有 PR 時，push 並開 draft PR。
   3. 用 `gh pr comment --body-file <file>` 留言。第一行寫 `## 使用者同意的內容`，接著一字不改地貼上「問題」、「原因」、「做法」與「Spec 變更」。

   之後每次改到已同意的文字，都再留一則完整的新留言，不要編輯舊的留言。第一則是使用者原本同意的版本，最新的一則是目前的版本，後面的步驟用以下指令一起讀取：

   ```bash
   gh pr view --json comments --jq '[.comments[] | select(.viewerDidAuthor and (.body | startswith("## 使用者同意的內容")))] | first, last | .body'
   ```

4. Change 會改到 `docs/specs/` 底下的東西時，先在這個分支上修改 spec，讓它讀起來就是 change merge 之後的樣子：需求、情境、設計理由、術語、圖，以及 `architecture.md` 的段落，都照 `references/spec-conventions.md` 寫。
   - 有兩種紀錄是例外，要等記錄的對象存在之後再寫：實測行為的紀錄，等你實測過再寫；程式碼新增機制的紀錄，等程式碼寫出來再寫。
   - 只在 `references/spec-conventions.md`「設計理由」要求時才寫設計理由，而且不加「完整討論見」那一句。
   - 分支改了某個情境的名稱或刪掉某個情境時，同時改名或刪除測試上每個標註它的情境 ID，以及每個寫到它的 `tests/manual/` 段落。

   這一步有改任何東西的話，就跑 doc review（見 `references/review.md`），輸入是：
   - 第 3 步的指令讀到的兩則「使用者同意的內容」留言。最新一則用來檢查 spec 有沒有照同意的內容寫，第一則用來看出同意的內容後來改了哪些地方。
   - 分支在 `docs/specs/` 底下的修改。
   - 「做法」指定的設計稿（如果有的話）。

   開始第 5 步之前，把處理 finding 時改的東西都 commit。

5. 實作。實作期間適用以下規則：
   - `main` 有新的 commit 時，把 `main` merge 進分支。解完 spec 的衝突之後，如果結果會改變使用者同意的「Spec 變更」，照下一項處理。
   - 「做法」或「Spec 變更」需要改變時，照 `SKILL.md`「每條路徑都適用的規則」處理，並更新已同意的文字。
   - 發現這個 change 其實需要 plan 才有的好處時（見 `SKILL.md`「Plan 還是 Change」），停下來，照 `SKILL.md` 的描述建議改用 plan 路徑。
6. 照 `references/finish.md` 收尾。
