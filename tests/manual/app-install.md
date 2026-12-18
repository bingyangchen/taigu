執行 `make start`，等所有 container 都啟動。

這份檔案的檢查要用瀏覽器自己的安裝視窗、iPhone 與 iPad 的 Safari，或手機的主畫面，jsdom 都模擬不出來，所以自動化 test 只確認前端在這些瀏覽器上顯示的按鈕與步驟說明。

步驟裡的下面這些說法代表固定的操作：

- 「用 iOS 模擬器」：在 Xcode 的 Simulator 開啟 iOS 26.2 的 iPhone 17 或 iPad mini（A17 Pro）。模擬器跟 Mac 共用 `/etc/hosts`，所以開得到 `https://local.taigu.tw`，不過要先在 Mac 的終端機執行 `xcrun simctl list devices` 查出模擬器的 UDID，再執行一次 `xcrun simctl keychain <模擬器的 UDID> add-root-cert "$(mkcert -CAROOT)/rootCA.pem"`，讓模擬器信任開發環境的憑證。步驟說明寫的是繁體中文介面的按鈕名稱，所以要在模擬器的「設定 > 一般 > 語言與地區」把模擬器的語言設成繁體中文。
- 「用手機」：先讓手機把 `local.taigu.tw` 解析成執行 `make start` 的那台 Mac 在區域網路上的 IP，並信任 `mkcert -CAROOT` 印出的資料夾裡的 `rootCA.pem`，再用真的 Android 手機或 iPhone 操作。
- 「在 Safari 登入」：在 Safari 開啟 `https://local.taigu.tw/login`，點 Google 登入按鈕，用 Google 帳號登入。
- 「在 Chrome 登入」：在 Chrome 開啟 `https://local.taigu.tw/login`，點 Google 登入按鈕，用 Google 帳號登入。
- 「從主畫面開啟 Taigu 的 PWA」：照下面的步驟在手機或 iOS 模擬器的主畫面開啟安裝好的 Taigu：
  1. 用下面其中一種方式，在手機或 iOS 模擬器的瀏覽器開啟開發環境：
     - 照 `docs/guides/development.md` 的「Open the Development Server to Other Devices」執行 `make tunnel`，在 Android 手機或 iPhone 開啟它印出的網址。
     - 用手機開啟 `https://local.taigu.tw`。
     - 用 iOS 模擬器，在 iPhone 17 的 Safari 開啟 `https://local.taigu.tw`。
  2. 如果主畫面還沒有 Taigu 的圖示，把 Taigu 加到主畫面：iPhone 與 iOS 模擬器在 Safari 依序點網址列旁的「⋯」、「分享」、分享選單最下面一排的「更多」與「加入主畫面」，確認「打開為網頁 App」已開啟，再點「加入」；Android 手機在 Chrome 從右上角的選單把 Taigu 安裝到主畫面。
  3. 點主畫面上 Taigu 的圖示。

## INSTALL-R1.1 在 Android Chrome 點安裝按鈕

自動化 test 確認點「安裝 Taigu」時前端會叫 Chrome 開啟安裝視窗；Chrome 的安裝視窗有沒有真的出現、裝好後主畫面的圖示，以及從圖示開啟的樣子，只能在真的 Android 手機上確認。

1. 用手機開啟 Android 的 Chrome。
2. 如果手機的主畫面有 Taigu 的圖示，長按圖示把 Taigu 解除安裝。
3. 在 Chrome 登入。
4. 開啟 `https://local.taigu.tw/settings`。
5. 如果「關於」區塊沒有「安裝 Taigu」，等 Chrome 的網址列出現安裝圖示，或重新整理頁面。
6. 點「關於」區塊的「安裝 Taigu」。
7. 在 Chrome 的安裝視窗裡點「安裝」。
8. 回到手機的主畫面，點 Taigu 的圖示。

預期：步驟 6 之後畫面顯示 Chrome 的安裝視窗；安裝完成後，手機的主畫面多了 Taigu 的圖示；步驟 8 開啟的 Taigu 沒有瀏覽器的網址列。

## INSTALL-R1.2 在 iPhone 的 Safari 點安裝按鈕

自動化 test 只確認步驟說明的內容，要照著步驟在真的 Safari 操作一次，才知道步驟說明寫的按鈕名稱與位置跟 Safari 一致。

1. 用 iOS 模擬器開啟 iPhone 17 的 Safari，在 Safari 登入。
2. 開啟 `https://local.taigu.tw/settings`。
3. 點「關於」區塊的「安裝 Taigu」。
4. 確認畫面從下方滑出標題是「加入主畫面」的 bottom sheet，步驟說明的第一步寫著點網址列旁的「⋯」按鈕，再點「分享」。
5. 點「知道了」。
6. 點網址列旁的「⋯」。
7. 點「分享」。
8. 點分享選單最下面一排的「更多」。
9. 點「加入主畫面」。
10. 確認「打開為網頁 App」已開啟，點「加入」。
11. 回到主畫面，點 Taigu 的圖示。
12. 在模擬器的「設定 > App > Safari > 標籤頁」改選「下方」。
13. 回到 Safari，確認下方工具列有「分享」按鈕。
14. 在同一個設定改選「上方」。
15. 回到 Safari，確認下方工具列有「分享」按鈕。
16. 在同一個設定改回「精簡」。

預期：步驟 6 到步驟 10 的每個按鈕都在步驟說明寫的位置，名稱也跟步驟說明一致；步驟 10 之後主畫面多了 Taigu 的圖示，步驟 11 開啟的 Taigu 沒有 Safari 的網址列；步驟 13 與步驟 15 下方工具列都有「分享」，跟步驟說明下方的註明一致。

## INSTALL-R1.3 在 iPad 的 Safari 點安裝按鈕

自動化 test 只確認步驟說明的內容，也只用 iPad 的 Safari 送出的 User-Agent 模擬 iPad；要在 iPad 的 Safari 操作一次，才知道前端真的把它判斷成 iPad，步驟說明也跟 Safari 一致。

1. 用 iOS 模擬器開啟 iPad mini（A17 Pro）的 Safari，在 Safari 登入。
2. 開啟 `https://local.taigu.tw/settings`。
3. 點「關於」區塊的「安裝 Taigu」。
4. 確認畫面中央出現標題是「加入主畫面」的視窗，步驟說明的第一步寫著點右上角的「分享」。
5. 點「知道了」。
6. 點右上角的「分享」。
7. 點分享選單最下面一排的「更多」。
8. 點「加入主畫面」。
9. 確認「打開為網頁 App」已開啟，點「加入」。
10. 回到主畫面，點 Taigu 的圖示。

預期：步驟 6 到步驟 9 的每個按鈕都在步驟說明寫的位置，名稱也跟步驟說明一致；步驟 9 之後主畫面多了 Taigu 的圖示，步驟 10 開啟的 Taigu 沒有 Safari 的網址列。

## INSTALL-R1.4 在 iPhone 的 Chrome 點安裝按鈕

iOS 模擬器裝不了 Chrome，只能在真的 iPhone 上確認。

1. 用手機開啟 iPhone 的 Chrome，在 Chrome 登入。
2. 開啟 `https://local.taigu.tw/settings`。
3. 點「關於」區塊的「安裝 Taigu」。
4. 確認畫面從下方滑出標題是「加入主畫面」的 bottom sheet，步驟說明的第一句是「在 Chrome 照著做」。
5. 點「知道了」。
6. 照步驟說明操作。
7. 回到 iPhone 的主畫面，點 Taigu 的圖示。

預期：步驟 6 的每個按鈕都在步驟說明寫的位置，名稱也跟步驟說明一致；操作完成後主畫面多了 Taigu 的圖示；步驟 7 開啟的 Taigu 沒有 Chrome 的網址列。

## INSTALL-R2.6 在安裝視窗點「取消」之後提示留著

自動化 test 只模擬了 Chrome 在使用者點「取消」之後再送出 `beforeinstallprompt` 的情況，不過 Chrome 真的會不會再送出，要在 Chrome 上確認。

1. 用手機開啟 Android 的 Chrome。
2. 如果手機的主畫面有 Taigu 的圖示，長按圖示把 Taigu 解除安裝。
3. 在 Chrome 登入。
4. 開啟 `https://local.taigu.tw/`。
5. 如果畫面頂端沒有安裝提示，在 Chrome 的選單選「新增分頁」，在新的分頁開啟 `https://local.taigu.tw/`。
6. 如果還是沒有提示，代表這個瀏覽器選過「不再顯示」，清除 Chrome 裡 `local.taigu.tw` 的網站資料，再回到步驟 3。
7. 點提示上的「安裝」。
8. 在 Chrome 的安裝視窗裡點「取消」。
9. 再點一次提示上的「安裝」。
10. 在安裝視窗裡點「取消」。
11. 重新整理頁面。

預期：步驟 7 與步驟 9 之後都出現 Chrome 的安裝視窗；步驟 8、步驟 10 點「取消」之後與步驟 11 重新整理之後，畫面都有安裝提示。

## INSTALL-R2.14 Safari 重新載入關閉過提示的分頁

自動化 test 用 jsdom 的 sessionStorage 確認重新載入之後不再顯示提示，不過 Safari 把背景分頁移出記憶體、再重新載入時有沒有保留 sessionStorage，要在 Safari 上確認。

1. 用 iOS 模擬器開啟 iPhone 17 的 Safari，在 Safari 登入。
2. 清掉這個瀏覽器選過「不再顯示」的紀錄：在 Mac 的 Safari 的「開發」選單選模擬器裡的 Taigu 頁面，在 Web Inspector 的 Console 執行 `localStorage.removeItem("install-prompt-off")`。
3. 開啟 `https://local.taigu.tw/`。
4. 確認畫面頂端出現安裝提示。
5. 點提示上的關閉按鈕。
6. 在 Mac 的終端機執行 `ps -axo pid,command | grep "simruntime.*WebKit.WebContent" | grep -v grep`。
7. 對列出的每一個 pid 執行 `kill -9 <pid>`。這些 process 負責顯示分頁的內容，結束它們跟 Safari 把背景分頁移出記憶體的效果一樣，Safari 本身仍在執行。
8. 等 Safari 重新載入儀表板。

預期：步驟 8 Safari 重新載入儀表板之後，畫面沒有安裝提示。
