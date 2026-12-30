# sa-tdd-rpa 變更紀錄

版本規則：

- **patch**：只修正文字、範例或證據模板，不改變判定或安全邊界。
- **minor**：新增或改變檢查步驟、等待策略、停止條件或已知環境特性，仍維持原有範圍。
- **major**：改變測試範圍、授權邊界或跨環境／發布放行流程；必須有使用者明確指示與新的實證。

每次變更要寫出來源卡號、日期、驗證方式；若改動 SKILL.md，版本號必須同步。

## 0.2.0 — 2026-12-30 — 來源：使用者要求補充每次測試的圖文證據

- 每次 `sa-tdd-rpa` 測試強制在 repo 根目錄 `tdd-rpa/<YYYYMMDDTHHMMSSZ>_<cardNumber>/` 留下：
  - `index.html`：圖文解讀測試過程與結果，含每一步說明、截圖、API 證據表、判定與邊界。
  - `screenshots/`：各階段 CUA Chrome UI 截圖，以實際擷取時間 UTC 時間戳為檔名前綴（`YYYYMMDDTHHMMSSZ_<stage>.png`）。
  - `evidence.json`：Host／Kaneo REST 的關鍵證據摘要，排除 token、密碼等敏感資料。
- SKILL 新增「每次測試的輸出（強制）」與必經截圖階段（00 baseline 到 09 final overview）；Preflight、SOP 各步、證據模板與收尾都加入截圖／HTML 產出與連結檢查。
- 新增 `tdd-rpa/README.md` 與 `tdd-rpa/_template/index.html`（自包含 CSS、響應式版面、逐步截圖區與 API 證據表）。
- 歷史紀錄更正：#64 在 v0.1.0 執行，沒有逐步截圖與 HTML 檔；已在 `references/runs.md` 如實標註，不補造。
- 驗證：建立 `tdd-rpa` 規範與模板、重新載入 skill 文字、檢查所有新增檔案與連結格式；後續第一次正式 run 必須以本版本產出完整證據。

## 0.1.0 — 2026-12-30 — 來源 #64

- 從 2026-12-30 的 #64 完整 E2E 建立初版 SOP：
  - 固定 CUA + Host API + Kaneo REST 在三層證據中的分工與 Preflight。
  - 記錄安全測試卡模板與限制，包含指派 REST 陷阱（建立時 `userId` 可能被忽略，需補 `PUT /task/assignee`）。
  - 固定從 `to-do` → `ready` → 評估接單 → 工單／Worker → `in-progress` 同步 → `done` 與留言的檢查順序。
  - 加入管理 API 呼叫、CUA Chrome 新分頁／隱藏地址欄、Kaneo 限流與 401 fallback 等 #64 觀察到的環境特性。
  - 加入每次執行後更新 `references/runs.md` 與本檔的規則。
- 驗證：2026-12-30 #64 在 3080 候選上完整通過；CUA 確認 UI、Host API 確認 ticket `ended/completed` 與 `undelivered=0`、Kaneo REST 確認 `done` 與兩筆留言；文件證據提交 `98686c3`。
- 已知未完成／人工邊界：Kaneo UI 登入頁、Worker 憑據隔離、Worker 非全量日誌審計、非 WSL Linux runner 的 POSIX-only 測試；本 SOP 不會把它們標成已完成。
