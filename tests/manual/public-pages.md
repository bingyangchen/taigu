PUB-R3.2 與 PUB-R3.3 要先執行 `make start`，再照下面的做法用安裝好的 PWA 開啟 Taigu。本機的開發環境沒辦法從手機開啟，所以用桌面 Chrome 安裝的 PWA 檢查：

1. 如果還沒把 Taigu 安裝成 app，用 Chrome 開啟 `https://local.taigu.tw`，點網址列右側的安裝圖示，再點「安裝」。
2. 從 macOS 的 Dock 或「應用程式」資料夾開啟安裝成 app 的 Taigu。
3. 要查看 PWA 目前的網址時，在 PWA 的視窗按 Cmd+Option+I 開啟 DevTools，在 Console 執行 `location.pathname`。

## PUB-R3.2 在 PWA 裡點「服務條款」

`[PUB-R3.2]` 的 test 讓 `(display-mode: standalone)` 這個 media query 成立，確認頁尾的連結在同一個畫面開啟服務條款，返回按鈕回到歡迎頁。從主畫面開啟的 Taigu 是不是真的符合這個 media query、連結有沒有留在 PWA 的視窗裡，只能在安裝好的 PWA 確認。

1. 用安裝好的 PWA 開啟 Taigu。
2. 如果畫面不是歡迎頁，點側邊欄或底部導覽列的頭像進入設定頁，點「登出」，再點確認視窗裡的「登出」。
3. 如果第 2 步登出了，關閉 PWA 的視窗，再重新開啟 PWA。
4. 捲到頁尾。
5. 點選頁尾的「服務條款」。
6. 點選服務條款左上角的返回按鈕（滑鼠移入時顯示「返回」）。

預期：步驟 5 之後同一個 PWA 視窗顯示服務條款，Chrome 沒有開啟新的分頁或視窗；步驟 6 之後 PWA 回到歡迎頁。

## PUB-R3.3 在 PWA 裡從設定頁開啟隱私權政策

`[PUB-R3.3]` 的 test 確認設定頁在 PWA 裡用 `window.open("/privacy-policy", "_self")` 開啟隱私權政策，再模擬重新載入頁面，確認返回按鈕回到設定頁。`_self` 有沒有讓頁面留在 PWA 的視窗裡，以及重新載入之後返回按鈕能不能回到上一個頁面，都是瀏覽器的行為，只能在安裝好的 PWA 確認。

1. 用安裝好的 PWA 開啟 Taigu。
2. 如果畫面是歡迎頁，點頁首的「登入」，再用 Google 帳號登入。
3. 點側邊欄或底部導覽列的頭像進入設定頁。
4. 點選「關於」區塊的「隱私權政策」。
5. 確認 PWA 的網址。
6. 點選隱私權政策左上角的返回按鈕（滑鼠移入時顯示「返回」）。

預期：步驟 4 之後同一個 PWA 視窗顯示隱私權政策，Chrome 沒有開啟新的分頁或視窗；步驟 5 的網址是 `/privacy-policy`；步驟 6 之後 PWA 回到設定頁。

## PUB-R7.1 不執行 JavaScript 抓取服務條款

`src/prerender.test.tsx` 驗證 prerender 產生的服務條款 HTML，這項檢查只確認網址 `/terms-of-service` 回傳的是 build 出來的 `terms-of-service.html`。網址會拿到哪個檔案由提供靜態檔案的伺服器決定，Vitest 測不到，而本機的 dev server 對每個網址都回傳同一份 HTML，所以這項檢查先在本機 build，再用 `vite preview` 提供 build 出來的檔案。`vite preview` 跟 Cloudflare Pages 一樣，用 `terms-of-service.html` 回應 `/terms-of-service`。

1. 執行 `docker compose -f compose.dev.yaml run -d --rm --no-deps --name taigu-preview -p 3001:3000 frontend sh -c "npm run build && npm run preview"`。
2. 等 `docker logs taigu-preview` 印出 `http://localhost:3000/`。
3. 執行 `curl -s http://localhost:3001/terms-of-service | grep -oE '本網站可能因系統維護、升級或其他原因而暫時中斷服務|服務中斷或終止' | sort -u`。
4. 執行 `docker stop taigu-preview`。

預期：步驟 3 印出「服務中斷或終止」與「本網站可能因系統維護、升級或其他原因而暫時中斷服務」兩行。
