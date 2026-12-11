## PUB-R7.1 不執行 JavaScript 抓取服務條款

`src/prerender.test.tsx` 驗證 prerender 產生的服務條款 HTML，這項檢查只確認網址 `/terms-of-service` 回傳的是 build 出來的 `terms-of-service.html`。網址會拿到哪個檔案由提供靜態檔案的伺服器決定，Vitest 測不到，而本機的 dev server 對每個網址都回傳同一份 HTML，所以這項檢查先在本機 build，再用 `vite preview` 提供 build 出來的檔案。`vite preview` 跟 Cloudflare Pages 一樣，用 `terms-of-service.html` 回應 `/terms-of-service`。

1. 執行 `docker compose -f compose.dev.yaml run -d --rm --no-deps --name taigu-preview -p 3001:3000 frontend sh -c "npm run build && npm run preview"`。
2. 等 `docker logs taigu-preview` 印出 `http://localhost:3000/`。
3. 執行 `curl -s http://localhost:3001/terms-of-service | grep -oE '本網站可能因系統維護、升級或其他原因而暫時中斷服務|服務中斷或終止' | sort -u`。
4. 執行 `docker stop taigu-preview`。

預期：步驟 3 印出「服務中斷或終止」與「本網站可能因系統維護、升級或其他原因而暫時中斷服務」兩行。
