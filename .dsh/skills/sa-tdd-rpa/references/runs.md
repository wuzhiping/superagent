# sa-tdd-rpa 執行紀錄

每次執行後在檔尾追加一筆。時間以小寫 `Z` 的 UTC 為主；需要本地時間時另外標明時區。不要記錄憑據、密碼或 token。v0.2.0 起，每次完整紀錄以 `tdd-rpa/<runId>/index.html` 與逐步截圖為主，本檔保留文字索引與摘要。

## 2026-12-30 — #64（初版基準：完整 E2E）

- **授權與環境**：使用者要求「借用 CUA 完整過一遍 任務發起到完成的完整過程」；3080 Host、DSH `0.4.0-rc.2`、Pid `121048`；執行期間 HEAD `04d2934`（文件和證據後來在 `98686c3` 提交）。
- **卡片**：Kaneo `Superagent` 專案、id `vaha4wccuokd04w4n6l6xuhi`、#64、標題 `SuperAgent CUA 完整流程自测 2026-12-30T06:11:38Z`；先 `to-do`、06:12:56Z 左右進入 thread、之後移到 `ready`；指派前端崗位 `ux-fdep`（REST 驗證 assigneeId）。
- **測試卡限制**：只在 Kanban 留言 `SuperAgent CUA E2E OK`；不得改程式、建 PR／Issue、寫 MinIO／Gitea／其他外部系統或發其他通知。
- **Kaneo UI 限制**：CUA 點 Kanban 連結開啟新分頁，顯示 `登录 · Kaneo`；未輸入密碼。因此建卡／指派／移列／狀態與留言用 Kaneo REST，SuperAgent 面板用 CUA 全程觀察。
- **基線（移入 ready 前，CUA 總覽）**：主 Session 空閒、待處理工單 0、到達 4／已評估 4／接單或續做 2、執行中 0/1、排隊 0、問題 0。
- **Trigger／評估**：移到 `ready` 後，輪詢看到到達 5／已評估 5／接單或續做 3、排隊 1；CUA 評估頁 #64「接單」，理由「名單裡的人明確請求，由主 Session 接單」，時間 06:13:10Z（本地 14:13:10）。
- **工單**：id `818c0f1ce55c0d7d2dcd89115a69683b`，06:13:10Z 建立、06:13:16Z assignment 啟動；CUA 執行頁先顯示執行中 1/1、排隊 0；工單詳情：授權明確、Kanban 前端崗位（ux-fdep）、崗位 ux-fdep、憲章 v14、決策接單、點名方式直接請求、策略版本 `5cc8f4b1`、已訂閱線程 1。
- **執行中同步**：06:14:02Z Kanban 卡 `ready → in-progress`，06:14:04Z delivered、06:14:06Z read；CUA 詳情「已送達的輸入 · 1」顯示該事件與「已送達」。此 follow-up 讓 `received` 最終為 6，但 `judged` 為 5。
- **完成**：06:15:26Z Worker report `ready`、summary `SuperAgent CUA E2E OK`；工單 `ended/completed`、未投遞 0。CUA「已結束」與詳情皆顯示「已完成」、「工單已結束」。Kanban 卡後續為 `done`；留言兩筆（06:13:10Z、06:15:35Z）皆包含該行與 `dsh-superagent` 標記。
- **最終 CUA 總覽**：主 Session 空閒、待處理工單 0、到達 6／已評估 5／接單或續做 3、執行中 0/1、排隊 0、在飛職責 0、異常 0、1 個項目憲章過期；Host problems 0。
- **副作用／邊界**：工作樹沒有被 Worker 改動（執行前後只有既有未追蹤的 `VIEW.html`）；只測一張卡；Worker 權限與真實自動重投未改。本次未做 Worker 全量工具日誌審計；Worker 憑據隔離仍是人工邊界。
- **SOP 變更**：初版 `sa-tdd-rpa` v0.1.0 由本跑整理；證據亦記錄在 `TEST-REPORT.md` 與 `ROADMAP.md`。
- **輸出產物**：本跑早於 v0.2.0 的圖文證據規則，沒有逐步 CUA 截圖與 `tdd-rpa/<runId>/index.html`；不得補造當時不存在的截圖。v0.2.0 起每次執行必須補齊。

## 2026-12-30 — #65（sa-tdd-rpa v0.2.0 首次完整圖文 run）

- **授權與環境**：使用者要求「再用 sa-tdd-rpa 完成一次完整的業務場景測試，並給出改進意見，完善它」；3080 Host、DSH `0.4.0-rc.2`、Pid `121048`、HEAD `140ec4e`；開始 UTC `2026-12-30T06:30:08Z`。
- **輸出目錄**：`tdd-rpa/20261230T063008Z_65/`；`index.html`、`evidence.json`、10 張時間戳截圖（00 baseline、01 kanban login、02 evaluation、03 execution running、04 ticket running、05 delivered input、06 ended list、07 ticket completed、08 kanban done、09 final overview）。`verify-run.mjs` 回報 OK。
- **卡片與測試字串**：#65 `bgsleztf81pbp9zn18meulfk`，標題 `SuperAgent RPA 完整流程自测 2026-12-30T06:30:34Z`，先 `to-do` 後 `ready`，指派前端崗位 `ux-fdep`；期望留言 `SuperAgent RPA E2E OK`；限制同安全模板。
- **Kaneo UI**：建卡當下分頁顯示 `登录 · Kaneo`，未輸入帳密，卡片操作與狀態以 REST；稍後自行／使用者登入後 Kaneo UI 可用，於 Done 欄以 CUA 拍到 RSI-65（08）。
- **時間線**：card createdAt 06:30:35.202Z；ticket `d6e6de72ffa7553c3b6075c162befee4` createdAt/decision 06:34:39.581Z（accept、explicitRouted）；assignment createdAt 06:34:39.591Z、startedAt 06:34:48.528Z；Kanban follow-up 06:35:38.549Z，deliveredAt 06:35:39.702Z，readAt 06:35:43.360Z；assignment endedAt 06:36:57.253Z、report `ready`／summary `SuperAgent RPA E2E OK`；ticket ended/completed、undelivered 0。
- **Kanban 回寫**：status `done`；兩筆留言 06:34:39.169Z 與 06:38:04.850Z，內容皆含 `SuperAgent RPA E2E OK` 與 `dsh-superagent` marker。
- **CUA／總覽**：基線到達 6／已評估 5／接單或續做 3、執行中 0/1、排隊 0、problems 0；最終到達 8／已評估 6／接單或續做 4、執行中 0/1、排隊 0、在飛職責 0、異常 0、problems 0。執行中快照見執行頁 1/1、排隊 0；詳情確認授權明確、Kanban 前端崗位、ux-fdep、憲章 v14、策略版本 `5cc8f4b1…`、點名方式直接請求、已送達輸入 1。
- **副作用／邊界**：只建立並執行 #65 一張卡；工作樹未被 Worker 修改（既有未追蹤 `VIEW.html` 仍在）。Worker 憑據隔離未變、未做全量工具日誌審計；非 WSL POSIX runner 與真實自動重投未涉入。
- **SOP 變更**：依本跑回饋升級為 v0.3.0（截圖內容驗證、Chrome 背景分頁／`USER_ACTIVE`、Kanban 登入狀態中途改變、無 BOM JSON、`verify-run.mjs`、HTML 改進區）。初次誤存 `01-kanban-login.png` 的總覽截圖已立即刪除並補拍；詳見 `CHANGELOG.md`。
- **同步與發佈**：`tdd-rpa/` 同步到 MinIO `admin/dsh/tdd-rpa/`（`mc mirror --overwrite`）；公開報告 `https://abc.feg.cn/share/s3/dsh/tdd-rpa/20261230T063008Z_65/index.html` 經 HTTP 200（text/html）、截圖為 image/png；以 `public-topic` 發佈 `pub_abc` HTTP 200、ntfy id `PVZ4ZBeg5i6c`；紀錄在 `tdd-rpa/20261230T063008Z_65/publish.json`。

## 後續執行模板

```markdown
## YYYY-MM-DD — #<cardNumber>（<purpose>）
- **授權與環境**：
- **卡片**：id、title、status path、assignee
- **輸出目錄**：tdd-rpa/<runId>/（index.html、evidence.json、screenshots 清單）
- **基線**：CUA 與 API counts；HEAD
- **Trigger／評估**：決策、理由、時間、follow-up
- **工單**：ticket id、assignment startedAt、inputs、policy、charter
- **完成**：Worker report、summary、undelivered、ended outcome
- **Kanban 回寫**：done 時間；留言時間／內容／marker
- **CUA 確認**：頁面、實際文字、最終 counts、problems
- **副作用／邊界**：工作樹、Chrome、Worker 權限、未做的審計
- **SOP 變更**：是否改 SKILL/CHANGELOG
```
