PUB-R3.2 與 PUB-R3.3 要先執行 `make start`。步驟裡的「從主畫面開啟 Taigu 的 PWA」照 `tests/manual/app-install.md` 開頭同名的固定操作做。

## PUB-R3.2 在 PWA 裡點「服務條款」

`[PUB-R3.2]` 的 test 讓 `(display-mode: standalone)` 這個 media query 成立，確認頁尾的連結在同一個畫面開啟服務條款，返回按鈕回到歡迎頁。從主畫面開啟的 Taigu 是不是真的符合這個 media query，取決於瀏覽器與 manifest，只能在安裝好的 PWA 確認；符合時點連結不會開啟瀏覽器。

1. 從主畫面開啟 Taigu 的 PWA。
2. 如果畫面不是歡迎頁，點底部導覽列的頭像進入設定頁，點「登出」，再點確認視窗裡的「登出」。
3. 如果第 2 步登出了，在手機的 app switcher 把 Taigu 的 PWA 滑掉，再從主畫面重新開啟。
4. 捲到頁尾。
5. 點選頁尾的「服務條款」。

預期：步驟 5 之後同一個 PWA 畫面顯示服務條款，手機沒有開啟瀏覽器。

## PUB-R3.3 在 PWA 裡從設定頁開啟隱私權政策

`[PUB-R3.3]` 的 test 確認設定頁在 PWA 裡用 `window.open("/privacy-policy", "_self")` 開啟隱私權政策，再模擬重新載入頁面，確認返回按鈕回到設定頁。`_self` 有沒有讓頁面留在 PWA 的畫面裡，以及重新載入之後返回按鈕能不能回到上一個頁面，都是瀏覽器的行為，只能在安裝好的 PWA 確認。

1. 從主畫面開啟 Taigu 的 PWA。
2. 如果畫面是歡迎頁，點頁首的「登入」，再點「以測試帳號登入」。
3. 點底部導覽列的頭像進入設定頁。
4. 點選「關於」區塊的「隱私權政策」。
5. 點選隱私權政策左上角的返回按鈕。

預期：步驟 4 之後同一個 PWA 畫面顯示隱私權政策，手機沒有開啟瀏覽器；步驟 5 之後 PWA 回到設定頁。

## PUB-R7.1 不執行 JavaScript 抓取服務條款

`src/prerender.test.tsx` 驗證 prerender 產生的服務條款 HTML，這項檢查只確認網址 `/terms-of-service` 回傳的是 build 出來的 `terms-of-service.html`。網址會拿到哪個檔案由提供靜態檔案的伺服器決定，Vitest 測不到，而本機的 dev server 對每個網址都回傳同一份 HTML，所以這項檢查先在本機 build，再用 `vite preview` 提供 build 出來的檔案。`vite preview` 跟 Cloudflare Pages 一樣，用 `terms-of-service.html` 回應 `/terms-of-service`。

1. 執行 `docker compose -f compose.dev.yaml run -d --rm --no-deps --name taigu-preview -p 3001:3000 frontend sh -c "npm run build && npm run preview"`。
2. 等 `docker logs taigu-preview` 印出 `http://localhost:3000/`。
3. 執行 `curl -s http://localhost:3001/terms-of-service | grep -oE '本網站可能因系統維護、升級或其他原因而暫時中斷服務|服務中斷或終止' | sort -u`。
4. 執行 `docker stop taigu-preview`。
5. 執行 `docker compose -f compose.dev.yaml run --rm --no-deps frontend rm -r build`，刪除 build 留下的檔案。

預期：步驟 3 印出「服務中斷或終止」與「本網站可能因系統維護、升級或其他原因而暫時中斷服務」兩行。
