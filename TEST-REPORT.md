# SuperAgent 設計文件場景覆蓋測試報告

- **日期**：2026-12-30
- **環境**：Windows、Node `26.15.0`、pnpm `11.7.0`、DSH `0.4.0-rc.2`
- **程式基準**：`449fb16` 起的工作樹；包含測試依賴／鎖檔、測試修正、Feishu 測試停用、單元測試憑據隔離、environment 平台期待與 Kanban UI 文案修正
- **設計依據**：`docs/001-domain.md` 至 `docs/010-maintenance.md`；測試與模組對照表見 `docs/007-architecture.md#Tests`
- **實際 Host**：`http://127.0.0.1:3080`，Pid `121048`，目前載入含 Worker 工具 guard 與 Kanban 文案修正的 `dsh-superagent@0.1.1` 候選建置

## 1. 執行摘要

- 自動化場景測試覆蓋 **80 / 83 個測試檔、1344 項，1336 通過、0 失敗、8 跳過**；8 項跳過是 7 項 Feishu event consumer（依需求在 Windows 停用）與 1 項 POSIX 檔案權限位。
- 另有三個獨立套件：`tests/runtime.spec.ts`（93 項：93 通過／0 失敗，使用延長的 test/hook timeout，並加入單元測試憑據隔離）、`tests/environment.spec.ts`（13 項：10 通過／0 失敗／3 跳過）、`tests/service-script.spec.ts`（15 項：全部在 Windows 跳過，需 POSIX `python3`／`tmux` 環境）。
- 83 個測試檔的分組結果合計：**1465 項，1439 通過、0 失敗、26 跳過**（含 7 Feishu、1 store 權限位、3 environment shim 執行、15 service-script）；此為分組執行彙總，非單次全量執行。
- 本輪自動修正了兩項依賴缺口：在 `dev/package.json` 加入 `@deepseek-ai/cordis-plugin-include@1.0.10-alpha.1` 與 `@deepseek-ai/dsh-http-proxy@0.2.1-alpha.2`，更新 `pnpm-lock.yaml` 並安裝；另修正 `tests/bundle-patch.spec.ts` 對 S3 來源與主 Session web/todo 工具的過時期待。
- `tests/bundle-patch.spec.ts` 修正後 **2/2 通過**；`tests/environment.spec.ts` 修正 git origin 路徑引號與 PATH `delimiter` 期待後為 **10 通過／0 失敗／3 跳過**，3 項跳過是需要實際 POSIX shell 執行無副檔名 `#!/bin/sh` shim 的案例。`runtime.spec.ts` 修正平台／過時期待並隔離憑據後由 82/11 改善為 **93/93**；另跑 9 個相關測試檔共 **130/130 通過**。
- 依需求在 Windows 停用 `tests/sources.spec.ts` 的 `feishu event consumer` 測試（`describe.skipIf(process.platform === 'win32')`）；該檔最新為 **64 通過／7 跳過**。Feishu 來源與其他測試保留，`cordis.patch.yml` 原本已將 `dsh-superagent-feishu` 設為 `disabled: true`。
- 修正 Kanban 工單詳情的授權文案：`addressed: 'direct'` 且來源為 Kaneo 時顯示「直接请求／Direct request」，Feishu 私訊仍顯示「私聊／Direct message」。`panel-execution.spec.tsx` 與 `locales.spec.ts` 共 **19 項通過**；候選已換裝到 3080，CUA 在 Chrome 的 #62 詳情確認顯示「直接請求」。
- 以 CUA 在目前開啟的 Chrome 中確認「自主進化」的評估、總覽、來源、執行、清理、設定頁皆依實際資料渲染；實驗過程未按任何儲存、清理、派工或送訊按鈕。
- 2026-12-30 14:11–14:16 以 CUA 在 3080 候選上完成 #64 完整 E2E：任務建立→Kanban `ready`→Trigger／評估接單→工單／Worker→Kanban `done` 與兩筆回寫；Worker summary `SuperAgent CUA E2E OK`，未投遞 0，總覽 problems 0（詳見第 4 節）。
- 2026-12-30 14:30–14:39 依 `sa-tdd-rpa` v0.2.0 完成 #65 完整業務場景：10 張時間戳 CUA Chrome 截圖、`evidence.json` 與 `index.html` 位於 `tdd-rpa/20261230T063008Z_65/`；Worker summary `SuperAgent RPA E2E OK`、未投遞 0、Kanban done、總覽 problems 0；報告同步 `admin/dsh/tdd-rpa/` 並發佈 `pub_abc`（ntfy id `PVZ4ZBeg5i6c`）。

## 2. 場景覆蓋矩陣

| 案例 | 設計依據 | 覆蓋場景 | 自動化／實測證據 | 結果 |
| --- | --- | --- | --- | --- |
| D1 領域流程與冪等 | `docs/001-domain.md` Flow、Concepts | Source→Trigger→Thread→Eval→Mandate→Ticket→Assignment→Channel；重複接受只建一單；訂閱扇出；主/Ended Ticket 行為 | `core-engine.spec.ts`、`policy.spec.ts`、`stage.spec.ts`、`timeline.spec.ts`、`runtime-concurrency.spec.ts` | 通過（第 1、2 組） |
| D2 授權與准入 | `docs/002-authorization.md` Two paths、Admission、Accept mode、Policy version | 明確請求 vs 推斷候選；allowlist／admission table；機器人不得 explicit；`off`／`observe`／`auto`；規則匹配；Policy 變更 | `policy.spec.ts`、`admission-context.spec.ts`、`assessment.spec.ts`、`passes.spec.ts`、`charter-gate.spec.ts`、`pm-execution.spec.ts`、`followups.spec.ts` | 通過（第 1 組 525 項） |
| D3 執行生命週期 | `docs/003-execution.md` Ticket stages、Background work、Concurrency、How a Ticket ends | 全部 stage 分類；背景 shell/subagent；slot 與併發；Merge 與 PR 收尾；跟進、handback、context | `stage.spec.ts`、`background.spec.ts`、`runtime-concurrency.spec.ts`、`followups.spec.ts`、`delivery.spec.ts` | 通過（第 1、2 組） |
| D4 恢復與失敗 | `docs/003-execution.md` Failure and recovery | blocked／failed；retry；restart；stored work／Effects 重試；source/channel failure；pause；invalid config | `effects.spec.ts`、`watchdog.spec.ts`、`queue.spec.ts`、`outbox.spec.ts`、`health.spec.ts`、`delivery.spec.ts`、`relay-budget.spec.ts`、`retry-health.spec.ts`、`role-models.spec.ts` | 通過（第 2 組 155 項） |
| D5 提示詞與版本 | `docs/004-prompts.md` What a team writes、Assembly and precedence、Versions | Team sections／技能；內建 parts 與 placeholder；組合順序；override 版本、衝突與 default changed；prompt 大小上限 | `prompts.spec.ts`、`prompt-config.spec.ts`、`cards.spec.ts`、`model-surface.spec.ts`、`panel-prompts.spec.tsx` | 通過（第 3 組） |
| D6 面板 | `docs/005-panel.md` Tabs、Settings groups、Search | Overview／Source／Trigger／Eval／Execution／Settings；搜尋與單筆記錄；專案選擇；清理頁；搜尋／保留頁面狀態 | 全套 `panel-*.spec.tsx`、`client.spec.tsx`、`navigation.spec.ts`、`controls.spec.tsx`、`views.spec.ts`、`settings.spec.ts`；CUA 實機 UI 確認 | 通過（第 3 組 260 項＋`panel-trigger` 8 項；UI 實測見第 4 節） |
| D7 來源與身分對應 | `docs/006-deployment.md` Sources、`docs/001` Source/Channel | Kaneo 首次 baseline／label／claim／觀察更新；Gitea 憲章；ntfy；S3；storage-record 金鑰遮蔽與快取；Kanban／Gitea／郵件映射 | `kaneo.spec.ts`、`gitea.spec.ts`、`ntfy.spec.ts`、`s3.spec.ts`、`bdd-storage.spec.ts`、`kaneo-users.spec.ts`、`projects.spec.ts`、`topics.spec.ts`、`narrative.spec.ts` | 通過（第 4 組）；Feishu consumer 7 項依需求在 Windows 跳過（見第 5 節） |
| D8 憲章、職責與崗位閘門 | `docs/010` 相關治理；`docs/007` Tests | PM 不執行 worker 職責；職責解析與 `duty:` 標籤；資料夾職責讀寫；無憲章不可開工；Publisher／Charter 版本 | `pm-execution.spec.ts`、`duties.spec.ts`、`duties-folder.spec.ts`、`charter-gate.spec.ts`、`charter-gitea.spec.ts`、`charter-publish.spec.ts`、`charter-template.spec.ts`、`resources-charter.spec.ts` | 通過（第 1、4 組） |
| D9 維護與清理 | `docs/010-maintenance.md` 清理頁列出什么、安全边界 | 只列已結束且仍有殘留職責；共享目錄、未結束職責與路徑越界拒絕；Session 刪除與投影快取；兩個可選項預設關閉 | `maintenance.spec.ts`、`panel-maintenance.spec.tsx`；CUA 清理頁實測 | 通過；CUA 顯示 2 個已結束職責，未執行清理 |
| D10 部署、管理 API 與設定 | `docs/006-deployment.md` Settings、Management API、Setup checks | 同源／loopback 檢查；狀態碼與 body limit；settings 並發 revision；restart／policy sync；setup／account 檢查；agent 環境 | `http.spec.ts`、`deployment.spec.ts`、`settings.spec.ts`、`index.spec.ts`、`tools.spec.ts`、`bundle-patch.spec.ts`、`environment.spec.ts` | 第 5 組 84/85（另 1 項 store 權限位在 Windows 跳過）；`environment` 10 通過／3 項 POSIX shim 跳過；`service-script` 15 項 Windows 跳過 |
| D11 文件、型別與資源契約 | `docs/007-architecture.md` Tests | 類別 JSDoc；模組與測試表；文件連結與衝突標記；工具 schema 與模型可讀表面；schema 11 migration、store／KV 鍵 | `class-docs.spec.ts`、`docs.spec.ts`、`model-surface.spec.ts`、`tools.spec.ts`、`migration.spec.ts`、`store.spec.ts`（除權限位外） | 第 5 組除 `store.spec` 1 項之外通過 |
| D12 真實執行與 UI | `docs/005-panel.md`、`docs/006-deployment.md` | 實際 3080 Host、真實評估／接單／工單／Worker 回寫；Chrome UI 讀取 | 測試卡 #64、#65 在 3080 候選的完整 E2E；#62 換裝前 E2E；#61 PM 保護；#63 候選中斷；CUA Chrome UI＋tdd-rpa 圖文證據 | #64、#65 通過（Worker 完成、Kanban done、兩筆留言、未投遞 0）；#65 有 10 張時間戳截圖與 HTML 報告；#62 通過；#63 僅完成 intake→accept→建單 |

## 3. 測試執行結果

命令格式：`pnpm exec vitest run <files> --maxWorkers 1 --testTimeout 20000 --hookTimeout 30000 --reporter=json --outputFile=<path>`。

| 分組 | 檔案數 | 總數 | 通過 | 失敗 | 跳過 | 備註 |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| 領域／授權（D1–D3） | 10 | 525 | 525 | 0 | 0 | 通過 |
| 執行／恢復（D3–D4） | 11 | 155 | 155 | 0 | 0 | 通過 |
| 提示詞／面板（D5–D6） | 25 | 260 | 260 | 0 | 0 | Vitest JSON `success=true`；`pnpm` 包裝層因 Node `localStorage` ExperimentalWarning 回報 exit 1，非測試失敗 |
| 來源／治理／維護（D7–D9） | 22 | 308 | 301 | 0 | 7 | Windows 依需求跳過 `sources.spec.ts` 的 Feishu event consumer；其餘通過 |
| 部署／文件（D10–D11） | 9 | 85 | 84 | 0 | 1 | `store.spec.ts` 的 POSIX chmod 權限位在 Windows 跳過 |
| 補跑 `panel-trigger`／`cache`／`styles` | 3 | 11 | 11 | 0 | 0 | `panel-trigger` 8 項、`cache`+`styles` 3 項 |
| **五組＋補跑小計** | **80** | **1344** | **1336** | **0** | **8** | 80/83 測試檔 |
| `runtime.spec.ts`（長 timeout＋憑據隔離） | 1 | 93 | 93 | 0 | 0 | 修正平台／過時期待，並以 setup 阻止單元測試讀取操作者憑據或連 storage；全數通過 |
| `environment.spec.ts`（平台限制） | 1 | 13 | 10 | 0 | 3 | Windows 無法直接 spawn 無副檔名 `#!/bin/sh` shim；3 項明確 skip，其餘通過 |
| `service-script.spec.ts` | 1 | 15 | 0 | 0 | 15 | Windows 無 POSIX `python3`／`tmux`／shell；全檔以 `describe.skipIf` 跳過，需非 WSL Linux runner |
| **全部 83 檔合計（分組執行彙總）** | **83** | **1465** | **1439** | **0** | **26** | 非單次全量執行；26 項 skip 均保留 POSIX 或需求邊界 |

## 4. 完整業務流程腳本與 CUA / Chrome UI 確認

CUA 在目前開啟的 Chrome（`127.0.0.1:3080`）執行以下唯讀業務流程腳本；過程開啟頁籤、已結束篩選與工單詳情，沒有按儲存、派工、清理或送出訊息按鈕，也沒有關閉視窗。

| 流程腳本 | 設計依據 | CUA 操作步驟 | UI 觀察結果 |
| --- | --- | --- | --- |
| BF-01 已接受並完成 | `docs/001` Flow；`002` Authorization；`003` Execution；`005` Panel | 評估頁 → 執行頁 → 已結束 → 開啟 #62 工單詳情 → 查看授權詳情與訂閱線程 | #62 顯示「已完成」、授權「明確」、發起來源 Kanban／崗位 ux-fdep、憲章 v14、決策「接單」、範圍與策略版本、點名方式「直接請求」；訂閱線程顯示「工單已結束」 |
| BF-02 PM 崗位保護 | `docs/002`、`008`；`docs/003` | 評估頁 → 全部 → 檢視 #61 決策 | #61 有兩筆忽略：卡在 PM 崗位而憲章未允許 PM 執行 worker 職責，未建工單 |
| BF-03 停止後不再派工 | `docs/002` Resume and stop；`docs/003` | 評估頁 → 開啟 #63 的看板列更新決策；執行頁 → 已結束 → #63 | #63 列更新因工單已人工停止而不受理；已結束清單顯示 #63「人工停止」 |
| BF-04 系統健康與負載 | `docs/005` Overview；`docs/006` Management API | 總覽頁 | 主 Session 空閒、待處理工單 0；24 小時到達 4、已評估 4、接單或續做 2；執行中 0/1、排隊 0；崗位 3、在飛職責 0、異常 0；1 個憲章過期 |
| BF-05 來源狀態 | `docs/005` Source；`docs/006` | 來源頁 | Gitea、Kanban、ntfy、MinIO 全部「運行中」 |
| BF-06 執行器狀態 | `docs/003`；`docs/005` Execution | 執行頁（進行中） | 執行器運行中、執行中 0/1、排隊 0、進行中清單空 |
| BF-07 清理預設安全 | `docs/010` 清理頁與安全边界 | 清理頁（不勾選、不執行） | 已結束職責 2 個、合計 0 B；刪除工作區與清理 Session 兩個選項預設未勾；列出 #63 人工停止與 #62 已完成 |
| BF-08 設定就緒 | `docs/005` Settings；`docs/006` | 設定頁 | 設定檢查 7/8 就緒；四個來源已連線 4/4；無儲存動作 |

端到端證據仍保留先前記錄：測試卡 #62 在換裝前的已部署建置完成輪詢→Trigger→accept→工單→Worker→Kanban `done` 與回寫，報告 `SuperAgent E2E OK`，未投遞 0。測試卡 #63 在候選熱重載後完成 intake→accept→建立工單，但 Worker 未完成回報，已人工停止並移回 `to-do`。2026-12-30 的 #64 在目前 3080 候選上完整走通，詳見下節。

### 2026-12-30 #64 候選完整 E2E（CUA／Chrome＋Kanban REST 驗證）

- Kaneo UI 分頁顯示登入頁，未輸入憑證；測試卡以測試環境 Kaneo REST 在 `Superagent` 專案建立並指派 `解雨心`。CUA 用於全程觀察 SuperAgent 面板，Kanban 狀態、評論與工單細節用 Host／Kaneo API 核對。
- 測試卡 #64 `vaha4wccuokd04w4n6l6xuhi` 標題為 `SuperAgent CUA 完整流程自测 2026-12-30T06:11:38Z`，先建在 `to-do`，再移到 `ready`；描述明確要求只回覆一行 `SuperAgent CUA E2E OK`，不得改程式、建 PR／Issue 或寫入其他外部系統。
- CUA 基線（移入 `ready` 前）：主 Session 空閒、待處理工單 0、24 小時到達 4／已評估 4／接單或續做 2、執行中 0/1、排隊 0、問題 0。移入 `ready` 後輪詢結果：到達 5、已評估 5、接單或續做 3、排隊 1、問題 0；CUA 評估頁顯示 #64「接單」，理由「名單裡的人明確請求，由主 Session 接單」。
- 06:13:10Z 工單 `818c0f1ce55c0d7d2dcd89115a69683b` 建立、06:13:16Z 指派啟動；CUA 執行頁顯示執行中 1/1、排隊 0、#64「執行中」，工單詳情為授權明確、Kanban 前端崗位（ux-fdep）、崗位 ux-fdep、憲章 v14、決策接單、點名方式「直接請求」、策略版本 `5cc8f4b1`、訂閱線程 1。
- 06:14:02Z Kanban 卡更新 `ready → in-progress`，06:14:04Z 送達並於 06:14:06Z 讀取；CUA 詳情的「已送達的輸入 · 1」顯示這筆更新、送達狀態「已送達」。
- 06:15:26Z Worker report 為 `ready`、summary `SuperAgent CUA E2E OK`；工單 `ended/completed`、未投遞 0。CUA「已結束」清單與詳情都顯示 #64「已完成」，詳情包含「工單已結束」與已送達輸入。Kanban 卡隨後為 `done`；`GET /comment/...` 讀到兩筆留言（06:13:10Z 接受階段與 06:15:35Z 完成後），都含 `SuperAgent CUA E2E OK` 與 `dsh-superagent` 標記。
- 最終 CUA 總覽：主 Session 空閒、待處理工單 0、到達 6／已評估 5／接單或續做 3、執行中 0/1、排隊 0、在飛職責 0、異常 0（1 個項目憲章過期）；Host Pid 121048、problems 0。本次只建立並執行這一張 #64 測試卡；工作樹無新增變更（`git status` 只有既有的未追蹤 `VIEW.html`）。Worker 權限與真實重投設定未變更；本次未做 Worker 全量工具日誌審計，Worker 憑據隔離仍是人工邊界。
- 可重跑的 CUA／RPA SOP 已整理為 skill `sa-tdd-rpa`（`.dsh/skills/sa-tdd-rpa/SKILL.md`）；v0.2.0 起每次測試強制在 `tdd-rpa/<UTC 時間戳>_<卡號>/` 留下逐步 CUA Chrome 截圖（時間戳檔名）、`evidence.json` 與 `index.html` 圖文報告；規範與 HTML 模板在 `tdd-rpa/README.md` 與 `tdd-rpa/_template/index.html`。#64 早於此規則，未補造逐步截圖，已在 skill 的 `references/runs.md` 標註。

### 2026-12-30 #65 sa-tdd-rpa v0.2.0 全流程圖文實跑

- 使用者要求再用 `sa-tdd-rpa` 完成一次完整業務場景並給出改進意見；run `20261230T063008Z_65`，開始 06:30:08Z、HEAD `140ec4e`。Kaneo UI 建卡當下是登入頁（未輸入帳密），卡片操作以 REST；稍後登入後 CUA 拍到 Kaneo Done 欄。
- 測試卡 #65 `bgsleztf81pbp9zn18meulfk` 06:30:35Z 建立、`to-do`→`ready`；ticket `d6e6de72ffa7553c3b6075c162befee4` 06:34:39.581Z accept（`explicitRouted`）、assignment startedAt 06:34:48.528Z；Kanban `ready → in-progress` 06:35:38.549Z、deliveredAt 06:35:39.702Z、readAt 06:35:43.360Z；06:36:57.253Z Worker report `ready`、summary `SuperAgent RPA E2E OK`、ticket ended/completed、未投遞 0；Kanban 兩筆留言 06:34:39.169Z、06:38:04.850Z 均含約定字串與 `dsh-superagent` 標記。
- 首次依 v0.2.0 產出 `tdd-rpa/20261230T063008Z_65/`：`index.html`、`evidence.json`、`publish.json` 與 10 張 UTC 時間戳 CUA Chrome UI 截圖（00 baseline、01 kanban login、02 evaluation、03 execution、04 ticket running、05 delivered input、06 ended list、07 completed detail、08 kanban done、09 final overview）；`verify-run.mjs` 回報 OK。
- CUA 全程確認：評估頁 #65 接單；執行頁執行中 1/1、排隊 0；工單詳情授權明確、Kanban 前端崗位（ux-fdep）、崗位 ux-fdep、憲章 v14、策略版本 `5cc8f4b1`、點名方式直接請求、已送達輸入 1；已結束清單與詳情「已完成」「工單已結束」；Kaneo Done 欄可見 RSI-65；最終總覽到達 8／已評估 6／接單或續做 4、執行中 0/1、排隊 0、在飛職責 0、異常 0、problems 0。
- 使用後將 SOP 升級為 **v0.3.0**：截圖存檔前先驗證 Window title／Document 內容、Chrome 背景分頁切換與 `USER_ACTIVE` 處理、Kanban UI 登入狀態中途改變的記錄方式、無 BOM JSON 與 PowerShell 5 ANSI 讀取陷阱、`scripts/verify-run.mjs`、HTML「本跑發現的 SOP 改進」區塊；新增「每次報告完成後同步 `admin/dsh/tdd-rpa/` 並發佈 `pub_abc`」規則。誤標的總覽截圖已刪除並補拍，未留假證據。
- 同步與發佈：`tdd-rpa/` 同步至 MinIO `admin/dsh/tdd-rpa/`；公開報告 `https://abc.feg.cn/share/s3/dsh/tdd-rpa/20261230T063008Z_65/index.html`（HTTP 200、text/html）、截圖 image/png；`pub_abc` HTTP 200、ntfy id `PVZ4ZBeg5i6c`；紀錄在 `publish.json`。
- 邊界：只建立並執行 #65 一張卡；工作樹無 Worker 變更；Worker 權限與真實重投設定未改，未做全量工具日誌審計；本次卡片流程通過不代表 Worker 憑據隔離或生產放行。

**UI 文案修正與部署驗證**：先前 BF-01 的 Kanban 工單詳情把授權欄位「點名方式」顯示成「私聊」的問題已修正。`src/client/ticket.tsx` 只對 `mandate.actor.source === 'kaneo'` 且 `addressed: 'direct'` 套用新 key `addressed.kanbanDirect`（「直接请求／Direct request」）；Feishu 的 `direct` 仍用 `addressed.direct`（「私聊／Direct message」）。新增 UI 測試覆蓋中英文與兩個來源，`panel-execution`＋`locales` 19 項通過，`pnpm typecheck` 通過。

候選已在隔離目錄重建並替換 3080 工作樹 `lib`（29 檔；`client.js` SHA-256 `D1BA41C8F32BFDADB9826FC4AAF9E2A1A7DC265E35E59795D015534D32EC6E71`、`index.js` SHA-256 `618B9E6739F94719324297E9FDF2AD43D17C4FBE1ABEC3F66CFD3C88392A8A94`）。Pid `121048` 未重啟，管理 API `overview.problems=[]`、四個來源 ready。換裝前 `lib` 備份在 `C:\Users\shawoo\AppData\Local\Temp\superagent-ui-live-26b07148b35d4f2ba71db66241adda71\previous-lib`。CUA 刷新 Chrome 後先回到 DSH 首頁，再從側邊欄重開「自主進化」；面板回到「執行 → 已結束 → #62」，詳情顯示「點名方式：直接請求」。過程未按儲存、派工、清理或送訊按鈕，Chrome 視窗未關閉。

## 5. 本輪自動修正與仍失敗項目

### 已修正

1. **缺少測試依賴**：`dev/package.json` 新增 `@deepseek-ai/cordis-plugin-include@1.0.10-alpha.1`、`@deepseek-ai/dsh-http-proxy@0.2.1-alpha.2`，更新 `pnpm-lock.yaml` 並安裝；原本 `bundle-patch` 與 `environment` 的 `MODULE_NOT_FOUND` 已消失。
2. **過時 patch 斷言**：`tests/bundle-patch.spec.ts` 更新 S3 來源列，以及主 Session 已配置的 web/todo 工具期待；同步修正 `cordis.patch.yml` 的主 Session 註解，避免描述與配置不一致。
3. **runtime 測試平台／過時期待**：更新 `tests/runtime.spec.ts`：Worker／subagent allowlist 改用目前 24 項 `WORK_TOOLS`、主 Session shell 依平台選 `pwsh`／`bash`、gitconfig helper 依相同引號規則比對、PATH 改用 `node:path` 的 `delimiter`。平台／過時期待修正後先由 82/11 改善為 91/2；另發現單元測試繼承 `DSH_HOME` 會讀取操作者 `.credentials.yaml` 並嘗試 storage 網路，造成 beforeEach 偶發 timeout 與級聯重複註冊；完成下列憑據隔離後，長 timeout 完整執行為 **93/93 通過**。
4. **單元測試憑據隔離**：新增 `tests/setup.ts`，透過 `vitest.config.ts` 的 `setupFiles` 在每個測試檔開始時把 `DSH_CREDENTIALS_PATH` 指向暫存目錄中不存在的檔案，並在 `afterAll` 清理該目錄。`storedConnections.warm` 因找不到憑據立即回報 credential failure，不讀取操作者真實 `.credentials.yaml`，也不向 storage host 發送 masked key。`runtime.spec.ts` 重跑 **93/93 通過**；另跑 9 個直接建立 Runtime 或相關測試檔共 **130/130 通過**（`model-surface`、`settings`、`health`、`tools`、`outbox`、`followups`、`queue`、`runtime-concurrency`、`bdd-storage`）。
5. **Feishu 測試依需求停用（Windows）**：`tests/sources.spec.ts` 的 `feishu event consumer` 改用 `describe.skipIf(process.platform === 'win32')`，該檔最新為 **64 通過／7 跳過**。Feishu 來源與其他測試保留，`cordis.patch.yml` 原本已將 `dsh-superagent-feishu` 設為 `disabled: true`。
6. **Kanban 文案修正**：`src/client/ticket.tsx` 與 `src/client/locales.ts` 依來源區分 `addressed: 'direct'` 文案，`tests/panel-execution.spec.tsx` 補中英文 UI 測試；19 項通過、型別檢查通過，候選已熱重載並由 CUA 確認（見第 4 節）。
7. **environment 平台期待**：`tests/environment.spec.ts` 依 Git 對 Windows origin 路徑的引號規則解碼後比對，PATH 移除測試改用 `node:path` 的 `delimiter`；3 項直接執行無副檔名 `#!/bin/sh` shim 的測試以 `it.skipIf(process.platform === 'win32')` 明確跳過。該檔最新 **10 通過／0 失敗／3 跳過**，`pnpm typecheck` 通過；3 項仍待非 WSL POSIX runner 驗收。
8. **剩餘 POSIX-only 測試明確跳過**：`tests/store.spec.ts` 僅將 `statSync` 權限位案例以 `it.skipIf(process.platform === 'win32')` 跳過（該檔 16 通過／1 跳過）；`tests/service-script.spec.ts` 全檔以 `describe.skipIf(process.platform === 'win32')` 跳過（15 項），因需 POSIX `python3`、`tmux`、shell 與訊號。此整理不把平台跳過計為通過，仍需非 WSL Linux runner 驗收。

### 仍跳過（平台或需求）

| 項目 | 數量 | 原因與影響 | 建議 |
| --- | ---: | --- | --- |
| `tests/sources.spec.ts` Feishu event consumer | 7 跳過 | 依需求在 Windows 停用（`describe.skipIf`）；假 CLI 為 POSIX shell，Feishu 在 `cordis.patch.yml` 已 `disabled: true` | 本輪不阻擋場景驗收；若重新啟用 Feishu，於非 Windows POSIX runner 執行 |
| `tests/store.spec.ts` 權限模式 | 1 跳過 | Windows 不套用 `0o700`／`0o600`，實測回傳 `0o666`；此測試驗證 POSIX 檔案權限，非 Windows ACL；已明確 skip | 在 POSIX runner 驗收；Windows 另立 ACL 專用驗收 |
| `tests/environment.spec.ts` POSIX shim 執行 | 3 跳過 | Windows 無法直接 spawn 無副檔名的 `#!/bin/sh` shim；其餘 10 項已通過 | 以非 WSL Linux runner 執行這 3 項，涵蓋 wrapper PATH 保留、`lark-cli` 與 blocked command 行為 |
| `tests/service-script.spec.ts` | 15 跳過 | 服務腳本依賴 Python `fcntl`、tmux、POSIX shell 與訊號；Windows 無可比環境，全檔已明確 skip | 由維護者提供非 WSL Linux runner 執行全部 15 項 |

## 6. 設計邊界與未驗證事項

- **Worker 憑據隔離**：`docs/006-deployment.md`「Permissions and isolation」已明確說明兩個 preset 以操作者 OS 身分 `danger-full-access` 執行，Worker 可讀取操作者家目錄；若要隔離必須使用專用 OS 帳號。本次觀察到候選 Worker 讀取 `.credentials.yaml` 並向 storage 交換 endpoint 取得 Kaneo 金鑰，符合這個已文件化的風險邊界，不是單憑提示詞可阻止。已部署的 CUA/PTC guard 只阻止 `cua`／`cua_run_code`／`run_code` 動態入口；DSH 的 `workspace-write` 只限制寫入，不能用來阻止讀取。憑據所有者仍需評估輪換與獨立 OS／容器隔離。
- **測試憑據隔離不等於執行時隔離**：本輪的 `tests/setup.ts` 只讓單元測試不再讀取操作者憑據或連 storage；正式 Worker 仍以 `danger-full-access` 執行，Worker 憑據邊界與輪換仍待憑據所有者處理。
- **真實外部整合**：本輪沒有新增真實 GitHub／Feishu／ntfy 發訊、PR 或模型呼叫；Kaneo 測試板與測試卡 #62/#63 僅為既有測試環境證據。
- **POSIX 服務腳本、完整 Linux 全量回歸、生產遷移**：未驗證，保留在人工／跨環境邊界。
- **自動重投**：真實 producer 的自動重投仍停用；沒有未執行證據或下游冪等保障。

## 7. 建議下一步

1. 由維護者提供非 WSL Linux runner，以目前已補齊的開發依賴執行完整基線與候選對照；優先處理 `store.spec` 的 1 項 POSIX 權限位、`environment.spec` 的 3 項 POSIX shim 執行、`service-script.spec` 的 15 項，以及若重新啟用 Feishu 的 7 項 consumer 測試。
2. 由憑據所有者決定輪換流程與 Worker 專用 OS／容器帳號；在此之前不擴大 worker 實測，也不啟用真實自動重投。
3. 候選完整 E2E 已由 #64 驗證（Worker 完成、Kanban done、兩筆留言、CUA 確認）；後續在權限邊界處理後進行正式或更長流程的複驗與生產放行。
