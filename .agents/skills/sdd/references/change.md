# Change

Change 在一個 session 裡完成。寫任何程式碼或 spec 文字之前，使用者要先同意這個 change 要做什麼；接著由同一個 session 在一個分支上修改 spec 與程式碼，最後用一個 PR merge 進 `main`。Change 也可以改變 spec 描述的行為；什麼時候比較適合選 plan，見 `SKILL.md` 的「選擇路徑」。

1. 照 `SKILL.md`「建議路徑」列的項目，讀這件工作會碰到的東西。也要讀 `roadmap.md` 的「已知問題」與「技術改善」，找出這個 change 會修掉的問題與會完成的改善。`main` 上的 `roadmap.md` 和 open PR 的 diff 都要看，因為 PR 會把自己的 review 找到的問題記在自己的分支上。
2. 談定路徑，並釐清還沒定案的問題：
   - 使用者沒有指定路徑時，照 `SKILL.md` 的描述跟使用者談定路徑。
   - 路徑談定之後，從最新的 `main` 開 `change/slug` 分支。如果路徑的建議和第 3 步的內容放在同一則訊息裡，等使用者兩者都同意之後再開分支。
   - 照 `SKILL.md`「釐清還沒定案的問題」釐清問題，並把每個答案寫進第 3 步那則訊息裡，放在「做法」或「Spec 變更」中適合的位置，這樣使用者同意那則訊息時，也就同意了這些答案。在那則訊息送出之前，沒有任何檔案保存這些答案，所以如果對話在那之前被壓縮、答案不見了，就再問一次。
3. 寫任何程式碼或 spec 文字之前，先讀 `references/spec-conventions.md`，裡面規定了 spec 可以寫什麼，以及 spec 的文字要怎麼寫出每件事由哪個元件負責。接著把 change 的「問題」、「原因」、「做法」與「Spec 變更」告訴使用者，等使用者同意。這四段的寫法如下：
   - 「問題」寫使用者或系統目前遇到什麼狀況，或這個 change 要新增或改變什麼行為。
   - 「原因」寫造成問題的原因；如果是重構、效能改善或新增行為，就寫為什麼值得做這個修改。
   - 「做法」寫這個 change 怎麼運作。
   - 「Spec 變更」寫行為上的變化：這個 change 新增、修改或刪除的每條需求與每個情境，有 ID 的寫出 ID，並寫出規則會變成什麼。沒有改變任何 spec 描述的行為時寫「無」，並在「做法」說明行為為什麼維持原樣。

   寫這四段時，還要注意以下幾點：
   - 使用者要求修改 `ui-guidelines.md`，或 `product.md` 的定位、目標使用者、範圍、不做的事時，把這些修改連同新的規則文字寫在「Spec 變更」。新的 UI 規則如果讓 `main` 上的某些畫面違規，由使用者逐一決定每個畫面要在這個 change 裡修（寫在「問題」），還是在這個分支上記到「已知問題」。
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
   - Change 讓某個法律頁面過時時，照 `SKILL.md` 的要求，在「做法」寫出那個頁面與新的條文。

   使用者同意之後，先把這四段的原文存到 PR 的留言，再開始第 4 步。後面的 review 要拿原文來比對，但對話被壓縮之後，就沒辦法從對話裡找回原文。做法如下：
   1. 分支上還沒有自己的 commit 時，用 `git commit --allow-empty` 建立一個空的 commit，因為分支和 `main` 沒有差別時，GitHub 不讓你開 PR。
   2. 分支還沒有 PR 時，push 並開 draft PR。
   3. 用 `gh pr comment --body-file <file>` 留言。第一行寫 `## 使用者同意的內容`，接著一字不改地貼上「問題」、「原因」、「做法」與「Spec 變更」。

   之後每次改到已同意的文字，不論需不需要使用者同意，都再留一則完整的新留言，不要編輯舊的留言。最新的一則就是已同意的文字，後面的步驟用以下指令讀取。這個指令只讀你自己的 `gh` 帳號留的言，因為其他人也可以在 PR 上留言：

   ```bash
   gh pr view --json comments --jq '[.comments[] | select(.viewerDidAuthor and (.body | startswith("## 使用者同意的內容")))] | last | .body'
   ```

4. Change 會改到 `docs/specs/` 底下的東西時，先在這個分支上修改 spec，讓它讀起來就是 change merge 之後的樣子：需求、情境、設計理由、術語、圖，以及 `architecture.md` 的段落，都照 `references/spec-conventions.md` 寫。
   - 有兩種紀錄是例外，要等記錄的對象存在之後再寫：實測行為的紀錄，等你實測過再寫；程式碼新增機制的紀錄，等程式碼寫出來再寫。第 7 步的 review 會檢查這些紀錄。
   - 只在 `references/spec-conventions.md`「設計理由」要求時才寫設計理由。Change 沒有 plan 來保存完整的討論，所以設計理由寫完最後一個理由就結束，不加「完整討論見」那一句。
   - 分支改了某個情境的名稱或刪掉某個情境時，同時改名或刪除測試上每個標註它的情境 ID，以及每個寫到它的 `tests/manual/` 段落。

   這一步有改任何東西的話，就跑 doc review（見 `references/review.md`）；沒有的話，之後的 spec 修改由第 7 步的 doc review 檢查。Doc review 的輸入是：
   - 使用者同意的「問題」、「做法」與「Spec 變更」的原文。
   - 分支在 `docs/specs/` 底下的修改。
   - 「做法」指定的設計稿（如果有的話）。

   處理 finding 的方式，照 `references/review.md`「處理 Finding」裡寫給 change 的規則。Doc review 停止、finding 也都處理完之後，用 `git commit --allow-empty -m "Finish the doc review of the spec changes"` commit 並 push，沒有新的修改也要 commit。第 7 步會從這個 commit 開始找後來的 spec 修改。

5. 實作。實作期間適用以下規則：
   - `main` 有新的 commit 時，把 `main` merge 進分支。解完 spec 的衝突之後，如果結果會改變使用者同意的「Spec 變更」，照下一項的方式跟使用者重新談定文字。
   - 「做法」必須改變，或「Spec 變更」描述的行為必須改變時，先跟使用者談定新的文字再繼續。如果是第 3 步列出的、不需要同意的 spec 修改，就直接更新已同意的文字，再用一行告訴使用者改了什麼。
   - 發現這個 change 其實需要 plan 才有的好處時（見 `SKILL.md`「Plan 還是 Change」），停下來，照 `SKILL.md` 的描述建議改用 plan 路徑。
6. 測試這個分支：
   - 分支上新增或修改的每個情境，都要有測試或 `tests/manual/` 段落，驗證層級照 `references/spec-conventions.md` 的描述選。情境被改過的既有 `tests/manual/` 段落，也要更新步驟。
   - Change 讓某個 `tests/manual/` 段落的步驟過時時，例如改了某個指令的名稱，在這個分支上更新那個段落。
   - 照 `references/roadmap-conventions.md` 的描述更新 `roadmap.md`：刪掉這個 change 修掉的已知問題與完成的技術改善，並把第 3 步或 review 決定要記錄的問題或改善，記到「已知問題」或「技術改善」。如果某個被修掉的問題或完成的改善只記錄在另一個 open PR 的分支上，要告訴使用者，因為那個 PR merge 時還是會把它加進 `roadmap.md`。
   - 照 `SKILL.md` 的定義跑自動檢查，讓它們通過。
   - 照 `SKILL.md` 的定義，跑分支上所有你能跑的手動檢查，失敗的先修好再往下做。檢查失敗而且你修不好時，停下來告訴使用者。
   - 分支改變了畫面顯示的東西，也就是版面、狀態或文案時，依序做完以下的事，才進行第 7 步：
     1. 告訴使用者哪些畫面改了，附上它們在 `https://local.taigu.tw` 的網址，等使用者說畫面微調完。
     2. 讀使用者的修改。修改如果改變了 spec 寫的行為或文案，經使用者同意後更新「Spec 變更」。
     3. 替每個新增或修改的情境加上測試或 `tests/manual/` 段落，再跑一次自動檢查，並照 `SKILL.md` 的定義，再跑一次這些修改可能影響到的每項手動檢查。
     4. 跟使用者確認，畫面和「做法」指定的設計稿有哪些不同之處是微調時改的。微調之後和設計稿不一樣的畫面，要列在 PR 內文。
7. 分支改到 `docs/specs/` 底下的東西時，照下面第一個符合的情況，決定要不要跑 doc review（見 `references/review.md`）以及 review 的範圍：
   - 第 4 步沒有跑過 doc review：範圍是分支在 `docs/specs/` 底下的所有修改。
   - 第 4 步的 `Finish the doc review of the spec changes` commit 之後 merge 過 `main`，而且 `main` 帶進來的修改和這個分支動到同一份 spec 檔：範圍同樣是分支在 `docs/specs/` 底下的所有修改，因為兩邊的規則放在一起時可能互相矛盾。
   - 這個分支在 `Finish the doc review of the spec changes` commit 之後，又改了 `docs/specs/` 底下的東西：範圍是這個 commit 之後的修改，不包括 `main` 帶進來的。
   - 其他情況：不跑 doc review，因為第 4 步已經檢查過同樣的 spec 文字。

   要跑的話，輸入是第 4 步列的那些，其中 spec 修改換成上面決定的範圍，再加上使用者在第 6 步確認的、每個畫面與設計稿的不同之處。

   接著跑 code review（見 `references/review.md`），輸入是：
   - 分支的修改。
   - 使用者同意的「問題」、「做法」與「Spec 變更」的原文。
   - 使用者在第 6 步確認的、每個畫面與設計稿的不同之處。

   然後：
   - 照 `references/review.md`「處理 Finding」裡寫給 change 的規則，處理兩種 review 的 finding。
   - Finding 顯示 change 改變了 spec 描述的某個行為，而使用者同意的「Spec 變更」沒有寫到時，照第 5 步的方式跟使用者談定新的文字。
8. Commit 並 push，確認 PR 的標題與內文符合以下規則，然後把 PR 標成 ready for review（`gh pr ready`）：
   - 標題：`<English title>`。
   - 內文：照 `templates/pr-change.md` 描述最終的狀態，並照 `SKILL.md`「每條路徑都適用的規則」對 PR 內文的要求寫。其他規則要求的段落也要加上，例如 PR 修改本 skill 時，`SKILL.md`「每條路徑都適用的規則」要求列出的 plan 清單。
   - 看 diff 就知道 change 怎麼運作、改了 spec 的哪些地方，所以內文不重述「做法」或「Spec 變更」。
   - 「需要你注意的地方」只寫看 diff 看不出來的事，有以下幾種：
     - Change 改到在 prod 執行的程式碼、設定或 dependency，而這些東西也用在「Spec 變更」以外、spec 描述的行為上時，如果只看 diff 看不出那些行為為什麼不變，就寫出原因。
     - 有風險或難以復原的操作，例如資料 migration，或前端與 API server 必須照特定順序部署。
     - Merge 之後使用者要做的事。
     - 為什麼選這個做法，而不是另一個看起來也可行的做法。
     - 這個 PR 刪掉的 `tests/manual/` 段落原本檢查的事，如果現在沒有任何測試或其他段落檢查，就寫出來。
   - 手動檢查清單就是 `SKILL.md` 描述的那一份。對應 `tests/manual/` 段落的項目，步驟與預期結果照那個段落寫。
