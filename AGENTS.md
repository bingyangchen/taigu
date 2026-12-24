## 基本原則

- 本專案最在乎的四大價值：
  - 高品質（大到整個系統的設計，小到每一行程式碼；上到 UI，下到資料庫裡的資料格式）
  - 長期可維護性
  - 安全性（包括系統本身的安全性，以及用戶資料的安全性）
  - 服務穩定性
- 開發本專案時，請不要用「打補丁」的方式解決問題。遇到問題時，永遠都要去思考問題的根因，從根本解決問題。
- 如果既有的設計或實作不好，不要模仿也不要裝作沒看到，請提出來或動手把它變成理想的樣子。

## Spec-Driven Development

本專案的開發流程採用 spec-driven development（SDD），相關規範詳見 `.agents/skills/sdd/SKILL.md`。修改這個 repo（程式碼、文件或設定）、讀 `docs/` 底下的文件，或是做產品與技術決策之前，請先啟用 `sdd` skill。

絕對不要 push 到 `main`，也絕對不要 merge PR，PR 只能由人來 merge。

## 語言

- 程式碼、identifier、程式碼註解與 commit 訊息都用英文寫。
- README、`docs/guides/` 裡的指南與 agent skill 也用英文寫，只有 `sdd` skill 用繁體中文（台灣用語）寫。

## 本機開發的注意事項

- 本機開發用的指令都寫在 @Makefile 裡。
- 後端與前端的環境只存在 Docker 裡，所以不要直接在 host 上執行 `python`、`poetry` 或 `npm` 這類指令。
  - 要在哪個 container 裡執行，請看 `compose.dev.yaml`。
  - Django management command 要用 container 裡的 Python 執行，不要用 `poetry run`，例如 `docker compose -f compose.dev.yaml exec api-server python manage.py migrate`。
- 要新增、移除或升級 dependency 時，照 `docs/guides/development.md` 的「Dependency Management」做。
- 在本機執行 development server 時，用 `https://local.taigu.tw` 開啟 web app，不要用 `http://localhost:3000`。
- 執行 `ruff format` 或 `ruff check` 時，一律加上 `--no-cache`，避免產生 cache。
