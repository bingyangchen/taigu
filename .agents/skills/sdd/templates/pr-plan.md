<!-- PR body 的讀者，是要決定合不合併、合併後要做什麼的使用者。使用者讀不到某一句時，決定或要做的事如果不會變，就不寫這一句，詳見 `SKILL.md` 的「Rules That Apply Everywhere」裡寫 PR body 的規則。 -->

<plan 的「目標」那一段>

核准的 plan：[plan NNNN](https://github.com/bingyangchen/taigu/blob/<approval commit>/docs/plans/NNNN-slug.md)

## 與 Plan 不同的地方

<逐項寫出實作跟核准時的 plan 與 spec 不同的地方，每一項寫出核准時怎麼寫、實際怎麼做、為什麼改。要寫的有以下幾種，都沒有就省略這一段：

- 改變了 spec 描述的行為。
- 畫面跟設計稿不同。
- 偏離了「做法要點」裡有風險的項目，例如部署順序、資料 migration。>

## 需要你注意的地方

<只寫這個 PR 從 `tests/manual/` 刪掉的段落原本確認、現在卻沒有任何測試或 `tests/manual/` 的段落確認的事，以及合併之後要使用者做的事，例如重新 build 開發用的 image。都沒有就省略這一段。>

## 需要你做的手動檢查

<只列 agent 沒辦法自己跑的檢查；agent 跑過且通過的檢查一律不寫。都沒有就省略這一段。>

- [ ] **<情境 ID> <情境名稱>**
  1. <步驟>
  2. <步驟>
  - 預期：<結果>
  - Agent 沒辦法檢查的原因：<例如需要實機、你的帳號或真的付款>
