# 獨立 Review

流程裡會跑兩種 review：doc review 和 code review。每次 review 拿到什麼輸入，由叫你來跑 review 的那個步驟決定；本檔說的「流程那一步」，就是指這個步驟。

Doc review 找 spec 修改裡的缺口與矛盾，跑法寫在「執行 Doc Review」，檢查什麼寫在「Doc Review 的檢查項目與標籤」。Code review 檢查分支有沒有照使用者核准或同意的內容做，用的是 `software-architect` skill 的 Code Review Loop，再加上本檔「Code Review」一節替各個 aspect 補充的項目。其中 Spec Review aspect 拿分支去比對交給它的需求，比對哪些東西，列在「Spec Review Aspect 檢查的事」。

## 兩種 Review 共通的規則

- 已同意的修改都做完了，也沒有跟工作範圍有關的問題還在等使用者回答，才開始 review。
- 本檔說的「分支的修改」，是工作目錄和分支起點之間的差異，分支起點就是分支從 `main` 分出來的那個 commit。指令是 `git diff $(git merge-base main HEAD)`。
- 每一輪 review 開始前要跑一次 prose review。流程最後一次 commit 前也要再跑一次，也就是告訴使用者工作完成之前的那次 push。
  - Prose review 只看上一次 prose review 之後你寫的或改的文件文字，沒有這種文字就跳過。環境裡有 `write-better` skill 的話，就用它來跑。
  - Prose review 只能改措辭。它的建議如果會改變規則、情境或決策的意思，一律不採用。
  - 它指出某段文字可以讀成兩種意思時，改成已經決定的那一種。要是哪個意思才對從來沒人決定過，就當成還沒定案的問題去問使用者；照答案改過的文字，跟其他修改一樣，要由涵蓋這段文字的那種 review 再檢查一輪。
- 每一輪 review 開始前，prose review 做完之後，用 `git add -A` 把分支上的所有修改（新檔案也算）commit 起來，再 push。Commit 訊息寫明是哪一種 review 的第幾輪，例如 `Doc review round 2`。下一輪要看的「上一輪 commit 之後的修改」，就是 `git diff <commit>`，`<commit>` 是那一輪的 commit。
- 跟每個 reviewer 說，不要回報文件的措辭或標點。Review 看的是內容，措辭交給 prose review。

## 執行 Doc Review

要 review 的修改如果都沒改變任何文字的意思，而且光看 diff 就看得出意思沒變，例如修錯字、修連結，就不用跑 doc review。這些修改之後還是會經過 code review。

要跑的話，開一個不帶這段對話脈絡的 sub-agent。如果你用的工具沒辦法開 sub-agent，就告訴使用者，並寫好指示讓使用者在新 session 裡跑。

交給 sub-agent 的只有三樣東西：流程那一步指定的輸入、「回報 Finding」整節，以及「Doc Review 的檢查項目與標籤」整節。最後那一節裡的標籤，還有每種標籤要多回報的項目，也都要一起給，不能只給檢查清單。絕對不要附上你自己對這件工作的摘要、推理或評估，這個 review 的價值，就在於 sub-agent 沒看過這些東西。另外跟它說只回報 finding，不要改檔案。

每個 finding 都要拿文件和程式碼查證。絕對不要默默丟掉 finding：要駁回，就用一句話告訴使用者原因，並附上證據，例如已經處理這個情況的檔案與行號，或你跑過的檢查和它的結果。

### 第 2 輪之後

你為了解決 finding 而改變了 spec 文字的意思，就要再跑一輪，而且每次都用全新的、不繼承任何對話的 sub-agent。從第 2 輪開始，每一輪同時跑兩個 sub-agent，一個驗證，一個探索。要分開跑，是因為拿到上一份報告的 sub-agent 注意力會被先前的 finding 吸走，容易漏掉修改裡的新問題。

驗證用的 sub-agent 只負責確認先前的 finding 解決了沒有，不找新的 finding。交給它的，是每個還沒結案的先前 finding，加上這一輪的輸入。每個 finding 都要一字不改，從最早回報它的那份報告複製過來，可能是第 1 輪的報告，也可能是之後某一輪的探索報告。先前的驗證報告如果說某個 finding 沒解決或只解決一部分，也要附上最新一份這種報告裡「還有哪裡沒解決」的說明。

「還沒結案」的 finding，是指它成立、還沒有驗證報告說它已經解決，也沒有以不修正的方式結案。以不修正的方式結案，有這幾種：

- 你判斷它沒有幫助，把它擱置了。
- 你在「處理 Finding」允許的選項下維持原樣。
- 使用者決定維持原樣，或決定改記到別的地方。

驗證用的 sub-agent 在每個 finding 的編號底下，回報這個 finding 已解決、部分解決或沒有解決。已解決的只寫編號和 `resolved` 這個字，不寫理由。沒解決或部分解決的，要寫出還有哪裡沒解決；原本的 finding 如果是用 spec 出錯的情況來描述，沒解決的部分也要用 spec 出錯的情況來寫。

探索用的 sub-agent 負責找新問題。它跟第 1 輪一樣，拿到流程那一步指定的所有輸入，以及「Doc Review 的檢查項目與標籤」的檢查項目，但看不到上一份報告，也看不到先前各輪的任何摘要。它的 review 範圍改成上一輪 commit 之後的修改（見「兩種 Review 共通的規則」），這一輪改到的每個檔案都算，不只 `docs/specs/`，plan 檔和設計稿也包括在內。

先前的 finding 和修正摘要，都由你自己保留。探索報告回來之後：

- 跟使用者已經決定過的先前 finding 重複的，不用再問，用一行告知使用者就好。
- 跟你在先前某一輪駁回過的 finding 重複的，除非之後的修改讓證據不一樣了，否則用同樣的證據再駁回一次，並用一行告知使用者。
- 其他的都當成新的 finding。

### 什麼時候停

某一輪跑完之後，如果已經沒有任何 finding 同時符合下面三個條件，就停：

- 成立。
- 屬於這次的修改，不是既有問題。
- 標籤是「行為錯誤」，而且不是罕見情況。

這裡的 finding，可能是新找到的，也可能是驗證用的 sub-agent 說沒解決或部分解決的先前 finding。以不修正的方式結案的不算，例如使用者決定記到 `roadmap.md` 的那些。

停了之後，就算最後一輪還回報了其他 finding，也不再跑新的一輪。只有一種例外：prose review 或 code review 的修正又引起一輪 doc review，這時再用同樣的條件判斷什麼時候停。

這樣停的原因是：review 的 sub-agent 一定找得到東西，要是每個缺口都補成規則，實作細節就會被拉進 spec，下一輪又冒出新的缺口。所以在任何一輪，包括最後一輪，有些 finding 要 spec 加上不該寫的規則或情境，例如規定哪個欄位取得焦點，或替和既有情境對稱的另一個邊界加情境，這種 finding 都沒有幫助。這種 finding 的處理方式，見「處理 Finding」的第一項。

## Code Review

跑 `software-architect` skill 的 Code Review Loop。Aspect、輪次、prompt、報告格式與停止條件，都照那個 skill 的規定；環境裡沒有那個 skill，就停下來告訴使用者。寫各個 aspect 的 prompt 時：

- Review 範圍用「兩種 Review 共通的規則」裡取得分支修改的那個 git 指令。Code Review Loop 的 Verification 檢查你的修正時，改用取得「上一輪 code review 的 commit 之後的修改」的 git 指令。
- 流程那一步的輸入，交給 Standard Review 和 Spec Review 兩個 aspect。Spec Review aspect 把這些輸入當成要比對的需求。
- 「Standard Review Aspect 要多檢查的事」交給 Standard Review aspect，「Spec Review Aspect 檢查的事」交給 Spec Review aspect。
- 「回報 Finding」裡講已記錄的選擇與罕見情況的那兩項，兩個 aspect 都要拿到。也要跟它們說：分支改到的程式碼如果有問題，就算 `main` 本來就有，也要回報。

Code review 的報告不會標出 finding 是不是既有問題或罕見情況，處理之前要照「回報 Finding」的定義自己判斷。

你為了解決 code review 的 finding 而改變了 spec 文字的意思時，下一輪 code review 之前要先跑一輪 doc review。範圍是上一輪 code review 的 commit 之後在 `docs/specs/` 底下的修改，其他輸入照流程那一步指定給 doc review 的。

### Standard Review Aspect 要多檢查的事

- 分支新增或修改了程式碼必須維持的決策、限制或機制，或它們依據的實測行為時，都照 `references/spec-conventions.md` 規定的位置與方式記錄了。
- 程式碼改過或刪掉的地方，註解或 `architecture.md` 裡相關的紀錄也跟著更新了。
- 照設計稿做出來的畫面，用的是 `frontend/src/components/` 的共用元件和 `frontend/src/styles/` 的 design token，沒有把設計稿自己 CSS 裡的 class、顏色或尺寸值抄進 `frontend/`。使用者在 plan「決策」裡核准的外觀，要做成 token 或共用元件的 variant，不能只是某個畫面自己的值。

### Spec Review Aspect 檢查的事

每次 code review 都要檢查：

- 每個測試都有 assert 它那個情境的「結果」。`make check-scenarios` 只看情境 ID 有沒有對應的測試，不看測試寫了什麼。
- 自動測試能 assert 的情境，沒有只靠 `tests/manual/` 段落驗證。怎麼判斷，見 `references/spec-conventions.md` 選驗證層級的規則。
- 程式碼遵守記錄在 `references/spec-conventions.md` 規定地方的限制，例如寫入之前要先透過 entitlements service 檢查 Free 方案的額度。
- UI 程式碼遵守 `ui-guidelines.md`。
- API server 和前端不會同時部署。在兩邊部署時間錯開的那段期間，資料庫 migration 與 API 的修改都不會讓 prod 的前端出錯（見 `architecture.md` 的部署章節），做法也和 plan「做法要點」或已同意的「做法」一致。
- 這次修改讓哪些法律頁面過時，那些頁面就都換上了使用者同意的條文。
- 程式碼新增了使用者看得到的行為，卻沒有任何情境描述它，而 `references/spec-conventions.md` 允許 spec 寫這種行為時，就是一個缺口：不是程式碼錯，就是 spec 錯。

實作階段還要檢查：

- 這個分支改到的每份 spec，裡面每個情境，程式碼都照寫的內容實現了。
- 程式碼遵守 plan「做法要點」裡每個有風險的項目，例如部署順序或資料 migration。偏離其他項目、但沒有改變 spec 描述的行為的地方，是實作上的選擇，不算缺口。
- Plan「設計稿」段落列出的每個畫面，都有設計稿畫出的每個狀態，文案也跟設計稿一樣，使用者微調造成的不同之處除外。版面與視覺細節交給使用者微調，review 不比對。

Change 還要檢查：

- 程式碼照已同意的「做法」寫，而且解決了「問題」。
- 分支上 spec 修改描述的行為，就是已同意的「Spec 變更」。不改變行為的 spec 修改不需要同意，清單見 `references/change.md` 第 3 步。
- 分支新增或修改的每個情境，程式碼都照寫的內容實現了。
- 「做法」指定了設計稿時，畫面有設計稿畫出的每個狀態，文案也跟設計稿一樣，使用者微調造成的不同之處除外。
- Spec 描述的其他行為都沒變。

## 處理 Finding

成立的 finding，照下面第一個對得上的情況處理。不同流程處理方式不同時，那一項會分開寫。

- 要 spec 加上 `references/spec-conventions.md` 規定不寫進 spec 的規則或情境：不管標籤是什麼，這種 finding 都沒有幫助，用一行告知使用者後擱置。如果它指的是 spec 裡已經有的這種文字，就屬於下一項「太細」。
- 太細：從分支上的 spec 刪掉那段文字、情境或設計理由，連同測試上每個標註被刪情境的情境 ID，以及每個寫到被刪情境的 `tests/manual/` 段落一起刪掉，每刪一項就用一行告知使用者。如果是既有問題，就不要從分支上刪掉那段文字，只用一行告知使用者。
- 缺圖（既有問題除外）：在分支上的 spec 畫出那張圖，畫完拿它要摘要的規則核對一遍。
- 缺情境（既有問題除外）：在分支上的 spec 加上那個情境，並用一行告知使用者。
- 罕見情況：sub-agent 只在結果會讓使用者的資料遺失、金額算錯或存取控制失效時，才會回報這類 finding。所以每一個都當成還沒定案的問題去問使用者，並說明會造成什麼結果。
- 取決於瀏覽器或外部服務還沒實測過的行為：不加任何規則或情境。Plan 在「做法要點」寫出實作必須達到的結果，並註明實作階段要把實測到的行為記錄在 `references/spec-conventions.md` 規定的地方；實作或 change 則現在就去實測，並記錄在那個地方。
- 既有問題：每一個都當成還沒定案的問題去問使用者，並給出其中一個建議：
  - 併進這次的工作：問題出在這次工作本來就在新增或改寫的部分，例如同一條需求、同一個段落、同一個函式、同一個 class 或同一條樣式規則，而且修起來不費事。
  - 其他情況，記到 `roadmap.md`，留給之後的 plan（見 `references/roadmap-conventions.md`）。直接記在你現在的分支上，放進這次工作的 PR，讓使用者跟 PR 的其他內容一起看。
- Code review 指出程式碼偏離了 spec、偏離了使用者核准或同意的其他文字（例如 plan 或已同意的「做法」）、偏離了記錄下來的限制，或有正確性的問題：修正分支，讓那個情況的結果變成正確的。
  - Finding 引用了某段文字時，要修的是偏離那段文字的東西。通常是程式碼；在 change 裡，也可能是分支上跟已同意的「Spec 變更」對不上的 spec 文字。
  - 程式碼新增了使用者看得到、但沒有情境描述的行為，而 `references/spec-conventions.md` 允許 spec 寫這種行為時，跟使用者談定要改程式碼還是改 spec。
  - 在實作階段，偏離 plan「做法要點」裡有風險的項目、但沒改變 spec 描述的行為的地方，也可以保留，只是要寫出理由。`references/implement.md` 第 7 步會把每個保留下來的偏離列進 PR 內文。
- Code review 指出某個測試沒有 assert 情境的「結果」，或某個情境的驗證層級不對：改測試，讓它 assert「結果」，或改用 `references/spec-conventions.md` 要求的層級驗證。
- Code review 指出某項紀錄缺了或過時了：在 `references/spec-conventions.md` 規定的地方補上或更新。
- Code review 指出某個畫面少了設計稿畫出的某個狀態，或文案跟設計稿不一樣：把畫面改成和設計稿一致；或者保留這個差異，照流程的規定列進 PR 內文，並寫出理由。
- 其他 code review 的 finding：照 `software-architect` skill 的規定處理。
- Doc review 其他的「行為錯誤」或「無法驗證」finding：在 plan 裡，寫進「還沒定案的問題」，跟其他還沒定案的問題一樣和使用者釐清；在其他流程裡，直接和使用者釐清。如果 finding 牽涉到的文字是先前某一輪為了修正而寫的，給使用者的選項要包括「修改那次的修正」，不能只有修改其他文字。

處理完 finding 之後，以下規則也適用：

- 在實作或 change 裡，要用改變 spec 描述的行為的方式解決 finding，得先問使用者。在實作裡，這樣的修改也算偏差。
- 在 change 裡，解決方式如果改變了行為，就改寫「Spec 變更」或「做法」受影響的部分，請使用者同意改寫後的完整文字。從此這份新文字就是已同意的文字，後面的 review 也拿它當輸入。
- 在 change 裡，`references/change.md` 第 3 步列出的、不需要同意的 spec 修改，例如刪掉「Spec 變更」裡寫到、但被標成「太細」的情境，直接更新已同意的文字，並用一行告知使用者改了什麼。
- 在 change 裡，上面兩項只要改到已同意的文字，就照 `references/change.md` 第 3 步存進 PR 的留言。
- 在實作或 change 裡，只要為了解決任何一種 review 的 finding 改到了 spec 文字、測試或程式碼，就要做以下這些事：
  - 照流程的規定，替每個新增或修改的情境補上測試或 `tests/manual/` 段落。
  - 再跑一次自動檢查，讓它們通過。
  - 照 `SKILL.md` 的定義，再跑一次這次修正可能影響到的每項手動檢查。

  `references/change.md` 第 4 步的 doc review 例外：那時還沒有程式碼，情境的測試等到那個流程的第 6 步再補。

## 回報 Finding

Doc review 照本節回報 finding。本節對既有問題與罕見情況的定義，code review 也適用。

Sub-agent 照以下規則決定要回報什麼：

- 既有問題，是出在分支新增或改寫的句子與程式碼以外的地方，而且 `main` 現在就有的問題。「`main` 現在就有」是說同一個情況在 `main` 上也會以同樣的方式出錯；有些問題沒辦法用某個情況呈現，例如「太細」這類 finding，那就是說 `main` 上同樣的文字或程式碼也有這個問題。其他問題都算這次修改的問題，包括：
  - 分支新增或改寫的句子或程式碼裡的問題，就算被取代的那一句或那一行也有同樣的問題。
  - 只有分支新增的輸入、狀態或 caller 才會觸發的問題，就算問題出現在分支沒改的文字或程式碼裡。
- 既有問題跟其他 finding 一樣要回報，並標明是既有問題，絕對不要因為超出範圍就略過。
- Plan 的「決策」，以及 change 已同意的「做法」與「Spec 變更」，記錄的都是已經定案的選擇。除非這些選擇和 spec 文字矛盾，否則不要回報。
- 罕見情況的 finding，只有在結果會讓使用者的資料遺失、金額算錯或存取控制失效時才回報。罕見情況是指要好幾個不常見的條件同時成立才會發生的情況，例如 Standard 方案到期的那一分鐘裡，有人在兩台裝置上編輯同一筆紀錄；或是只在開發時才會遇到的情況，例如 `make start` 期間。

Finding 照回報的順序編號，前面加上輪次，例如 `2.3` 是第 2 輪的第 3 個 finding；第幾輪由主 agent 告訴 sub-agent。報告裡只寫 finding，這一輪沒有 finding 就只寫 `LGTM`。不要寫檢查過哪些沒問題的地方，也不要解釋為什麼沒找到問題。

每個 finding 要寫：

- 編號。
- 標籤，必須是「Doc Review 的檢查項目與標籤」列出的其中一種。
- 是不是既有問題：照上面第一條規則判斷，寫「是」或「否」。
- 相關的檔案與行號。兩段以上的文字互相矛盾時，每一段都要寫。
- 這個標籤要多回報的項目，見「Doc Review 的檢查項目與標籤」。

## Doc Review 的檢查項目與標籤

Doc review 找的是這次修改帶進 spec 的缺口與矛盾。範圍是流程那一步指定的修改，再加上分支上 spec 裡符合以下任一條件的既有需求與情境：

1. 用 ID 引用了被修改的需求，或用到了這次修改改變的術語或定義。
2. 處理的輸入或狀態，被修改的需求也有處理。
3. 某個情境的「前提」或「結果」取決於被修改的規則。

檢查項目如下，括號裡是這一項會產生的 finding 標籤：

- 這次修改新增或改變的每個輸入或狀態，跟處理同一個輸入或狀態的既有規則放在一起時，結果都是對的。例如使用者已經用到 Free 方案的額度上限、紀錄是 Standard 方案試用期結束之後才新增的，或是股票還沒有價格、紀錄的日期那天沒有開盤。受影響的 spec 如果開頭有 flowchart，就從 flowchart 分流的輸入和狀態開始檢查。（行為錯誤）
- 這次修改涉及的每個情況，同時套用所有處理它的規則時，只會得到一個結果。（行為錯誤）
- 每個情境的「結果」，都能從它所屬需求的規則推導出來。（行為錯誤）
- 修改過的文字沒有重述另一條需求已經寫的規則，而是用 ID 引用那條需求。（太細）
- 需求以外的 spec 文字，例如定義與 flowchart，都和需求一致。（行為錯誤）
- 沒有任何需求和 `product.md` 的範圍或不做的事、`ui-guidelines.md` 的規則，或記錄在 `references/spec-conventions.md` 規定地方的限制或實測行為衝突。（行為錯誤）
- 每個情境的「結果」都判斷得出有沒有達成。（無法驗證）
- 這次修改新增或改變的規則，在 `references/spec-conventions.md` 要求要有情境的地方，每個邊界都有自己的情境。（缺情境）
- 這次修改沒有寫進 `references/spec-conventions.md` 規定不寫進 spec 的規則或情境，也沒有寫進它「設計理由」一節說不要寫的設計理由。（太細）
- `references/spec-conventions.md` 要求要有的圖，這次修改都有畫。（缺圖）
- 每張圖都和它摘要的規則一致。（行為錯誤）
- 輸入裡有設計稿時，每份設計稿都畫出了規則對它所畫畫面描述的每個狀態，而且沒有任何地方跟規則矛盾。輸入裡列出的、使用者微調造成的畫面與設計稿差異除外。（行為錯誤）

標籤有以下幾種：

- 行為錯誤：兩段文字互相矛盾，包括圖跟規則不一致；spec 讓某個情況出錯，或沒寫到某個情況；或是設計稿少了規則對它所畫畫面描述的某個狀態，或畫出了跟某條規則矛盾的東西。
- 無法驗證：某個情境的「結果」判斷不出有沒有達成。
- 太細：`references/spec-conventions.md` 規定不寫進 spec 的規則或情境，包括重述另一條需求已經寫的規則、卻沒有用 ID 引用的文字，以及它「設計理由」一節說不要寫的設計理由。
- 缺圖：`references/spec-conventions.md` 要求附圖的文字沒有圖。
- 缺情境：規則的某個邊界沒有情境，而 `references/spec-conventions.md` 要求那裡要有，而且規則已經決定了那個邊界的結果。如果規則沒有決定那個邊界的結果，或是可以讀成兩種意思，這個 finding 就屬於「行為錯誤」。

每種標籤要多回報的項目：

- 行為錯誤：
  - 是不是罕見情況。
  - Spec 在什麼具體情況下出錯，例如使用者做了什麼，spec 這時怎麼說，或什麼都沒說。
  - 如果結果取決於瀏覽器或外部服務的行為，例如 ECPay、市場資料來源或 Google 登入，而這個行為沒有記錄在 `references/spec-conventions.md` 規定的地方：寫出結果取決於這個行為，以及應該達到什麼結果，不要寫成新的規則或情境。
- 無法驗證：為什麼判斷不出「結果」有沒有達成。
- 太細：`references/spec-conventions.md` 裡哪一條規定讓這段文字不該寫進 spec。
- 缺圖：這張圖要摘要哪些規則，以及要畫哪一種圖。
- 缺情境：哪條規則的哪個邊界沒有情境。
