---
prefix: PREFIX
---

# <能力名稱>

<用一段話寫這項能力是什麼、給誰用。>

## 需求

### PREFIX-R1 <需求名稱>

<用一句話寫出這條需求的通用規則，例如「連續 5 次密碼錯誤後，帳號鎖定 15 分鐘」。不要用「應該」「盡量」「通常」這類無法判斷有沒有做到的詞；一句話寫不完的，拆成多條需求。焦點位置、佔位文字這類交給設計稿的細節不寫成規則，哪些規則寫進 spec 見 sdd skill 的 `references/spec-conventions.md`。>

<用情境寫出規則套用在具體狀況時會發生什麼。正常流程寫一個情境，實作可能寫錯的邊界條件也各寫一個，例如「第 5 次失敗」「鎖定期間輸入正確密碼」「鎖定 15 分鐘後再登入」。每個情境以情境 ID 開頭，編號的規則寫在 sdd skill 的 `references/spec-conventions.md`。>

- PREFIX-R1.1 <情境名稱>
  - 前提：
  - 動作：
  - 結果：

> 設計理由：<只在 sdd skill 的 `references/spec-conventions.md`「Rationales」要求時才寫，大家第一個會想到的做法不寫。寫選擇的理由，以及每個放棄的做法為什麼不採用。>完整討論見 [NNNN](../plans/archive/NNNN-slug.md)。<沒有 plan 的設計理由，例如 backfill 寫的，省略「完整討論見」這一句。>
