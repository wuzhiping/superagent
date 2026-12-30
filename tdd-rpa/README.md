# tdd-rpa 測試紀錄

這個目錄保存每次 `sa-tdd-rpa` 全流程測試的圖文證據。SOP 主檔在
[`.dsh/skills/sa-tdd-rpa/SKILL.md`](../.dsh/skills/sa-tdd-rpa/SKILL.md)。

## 目錄格式

```text
tdd-rpa/
  README.md
  _template/
    index.html
  YYYYMMDDTHHMMSSZ_<cardNumber>/
    index.html
    evidence.json
    screenshots/
      YYYYMMDDTHHMMSSZ_00-baseline-overview.png
      YYYYMMDDTHHMMSSZ_01-card-created.png
      ...
      YYYYMMDDTHHMMSSZ_09-final-overview.png
```

`<YYYYMMDDTHHMMSSZ>` 是 UTC 時間；執行目錄取測試開始時間加卡號（例：`20261230T061138Z_64`）。
每次執行建立新目錄，不覆寫舊 run。

## 截圖命名與最低集合

截圖由 CUA `getScreenshot()` 擷取後，以實際擷取時間的 UTC 時間戳為檔名前綴：

```text
YYYYMMDDTHHMMSSZ_<stage>.png
```

每次至少要保存以下階段的 Chrome UI 畫面（若某階段 UI 被登入頁擋住，保存該登入頁畫面並在 HTML 說明，不可補造）：

| 階段檔名後綴 | 內容 |
| --- | --- |
| `00-baseline-overview` | 建立卡前的 SuperAgent 總覽基線 |
| `01-card-created` 或 `01-kanban-login` | 新卡已建立；或 Kaneo 登入頁（UI 不可用時） |
| `02-evaluation-accepted` | 評估頁的新卡「接單」決策與理由 |
| `03-execution-running` | 執行頁的執行中 1/1、排隊 0 |
| `04-ticket-running` | 執行中的工單詳情 |
| `05-delivered-input` | 展開「已送達的輸入」 |
| `06-ended-list` | 已結束清單中的新卡「已完成」 |
| `07-ticket-completed` | 新卡的已完成詳情與「工單已結束」 |
| `08-kanban-done`（UI 可用時） | Kanban 卡在 `done` 的畫面 |
| `09-final-overview` | 完成後的總覽計數與問題數 |

## HTML 報告

複製 [`_template/index.html`](_template/index.html) 到 `tdd-rpa/<runId>/index.html`，替換所有 `[[...]]` 佔位文字與圖片路徑。報告至少要有：

1. 測試摘要、卡號、ticket、環境、結論與 SOP 版本。
2. 逐步時間線：每一步的「做了什麼／觀察到什麼／為什麼通過」，並嵌入對應截圖（相對路徑）。
3. API 證據表與必要的 JSON 摘要（`evidence.json`）。
4. 邊界、未驗證事項與截圖清單。

HTML 必須可離線直接開啟：使用內嵌 CSS、相對圖片路徑，不引用外部 CDN 或外部字型。圖片要有說明文字，不能只貼圖。

## 安全

- 不在截圖、HTML、JSON 或檔名中放密碼、token、cookie、API key 或完整憑據路徑內容。
- 不輸入登入頁的帳密；Kaneo UI 登入頁只作為限制證據保存，操作改用測試環境既有的 REST。
- API 證據以必要欄位摘要為主，避免貼整包敏感資料。
- 測試卡預設留在 `done` 當證據；除非使用者明確要求，不清理卡或留言。

## 版本現況

- **v0.2.0（2026-12-30）** 起，每次 `sa-tdd-rpa` 測試必須留下本目錄下的逐步截圖與 HTML 圖文報告。
- `#64` 在 v0.1.0 執行，當時只留文字證據於
  [`.dsh/skills/sa-tdd-rpa/references/runs.md`](../.dsh/skills/sa-tdd-rpa/references/runs.md)；
  它早於逐步截圖規則，沒有 `tdd-rpa/20261230..._64/` 圖片，不補造當時不存在的截圖。
