---
name: sa-tdd-rpa
description: SuperAgent 全流程測試 SOP（TDD + RPA）。用 CUA 在 3080／Chrome 驗收 Kanban 任務發起、Trigger／評估、工單、Worker 執行、Kanban 回寫與清理，並用 Host／Kaneo REST 補證與記錄時間線。當使用者要求 SuperAgent 全流程 E2E、CUA 走一遍流程、RPA 回歸、建立或更新測試卡驗收、或維護測試 SOP 時使用。
---

# sa-tdd-rpa

SuperAgent 的端到端測試 SOP：把一張安全的 Kanban 測試卡，從發起一路追到 Worker 完成、回寫、清理前狀態，並留下可重跑的證據。

## 每次測試的輸出（強制）

每次執行 `sa-tdd-rpa` 都必須在 repo 根目錄的 `tdd-rpa/` 留下完整圖文紀錄，不能只在對話或 `runs.md` 寫文字。

`tdd-rpa/` 是本機與 MinIO 發佈用的產物目錄，**不進 Git**（`.gitignore` 已排除）；Git 只追蹤 skill、程式碼與必要說明文件，報告與截圖以同步到 `admin/dsh/tdd-rpa/` 的版本為準。

- **執行目錄**：`tdd-rpa/<YYYYMMDDTHHMMSSZ>_<cardNumber>/`，時間戳取測試開始的 UTC 時間，例如 `tdd-rpa/20261230T061138Z_64/`。
- **必要檔案**：
  - `index.html`：自包含的圖文測試報告（見下方「HTML 報告」）。
  - `screenshots/`：每一步的 CUA Chrome UI 截圖；檔名一律以實際截圖時間的 UTC 時間戳開頭，例如 `20261230T061355Z_02-evaluation-accepted.png`。
  - `evidence.json`：Host／Kaneo REST 的關鍵回應摘要（overview、decision、ticket、assignment、inputs、Kanban task、comments）；不要放 token、密碼、cookie 或完整憑據值。
- **截圖規則**：
  - 在每個必經階段呼叫 CUA `getScreenshot()`；把回傳的 `path` 用檔案工具複製到 `screenshots/`，不可用其他截圖方式取代 Chrome UI 畫面。
  - 截圖至少涵蓋：`00-baseline-overview`、`01-card-created`（若 Kanban UI 被登入頁擋住則存 `01-kanban-login`）、`02-evaluation-accepted`、`03-execution-running`、`04-ticket-running`、`05-delivered-input`、`06-ended-list`、`07-ticket-completed`、`09-final-overview`；若 Kanban UI 可使用，另存 `08-kanban-done`。
  - 階段編號與名稱用來讓 HTML 容易閱讀；時間戳才是檔名唯一前綴。同一秒多張截圖時在時間戳後加序號，不要省略時間戳。
  - **存檔前先驗證內容**：只有 CUA 的 Chrome Window title／Document 文字符合該階段時，才把截圖存成該階段檔名（例：`登录 · Kaneo` 才是 `01-kanban-login`；評估頁才存 `02-evaluation-accepted`）。不符就不要建立該檔；若已誤存，立即刪除並補拍，HTML 如實記錄。
  - UI 被登入頁或其他環境限制擋住時，保留該畫面截圖與 REST 證據，並在 HTML 該步明確寫「UI 不可用原因」；不得用其他頁面冒充 Kanban 畫面。
  - **evidence.json 必須是無 BOM 的 UTF-8 JSON**：PowerShell 5 的 `Set-Content -Encoding UTF8` 會加 BOM，且 `Get-Content -Raw` 對無 BOM UTF-8 預設以 ANSI 解碼；請改用 Node 或 `[IO.File]::ReadAllText(..., UTF8)`／`Get-Content -Encoding UTF8`。完成前用 `JSON.parse` 或 validator 確認。
- **HTML 報告**：從 `tdd-rpa/_template/index.html` 開始，至少包含：
  1. 測試摘要（runId、卡號／ticket、環境、結論、SOP 版本）。
  2. 逐步時間線：每一步的「做了什麼／觀察到什麼／為什麼通過或失敗」，並嵌入該步 CUA 截圖（相對路徑、可點開原圖）。
  3. API 證據表與必要 JSON 摘要。
  4. 最終判定、剩餘人工邊界、已知未驗證事項。
  5. 截圖與證據檔案清單。
  6. 「本跑發現的 SOP 改進」區段：記錄本次遇到的缺口、已採取的修正與 validator 結果。
  - 圖片必須能在不連網的情況下用相對路徑開啟；不要用外部 CDN、外部字型或只存在對話中的圖片。
- **完成前檢查**：執行 `node .dsh/skills/sa-tdd-rpa/scripts/verify-run.mjs tdd-rpa/<runId>`，它會檢查必要截圖階段、時間戳檔名、HTML 相對路徑與 `evidence.json`（UTF-8 無 BOM、可解析、不含憑證欄位）；必須回報 OK 才算完成。

## 每次測試完成後：同步與發佈（強制）

每次 `sa-tdd-rpa` 測試報告完成且 `verify-run.mjs` 通過後，都必須同步與發佈：

1. 載入 `minio-admin` skill；確認 `mc` 與 `admin` alias 可用。將整個 `tdd-rpa/` 同步到 `admin/dsh/tdd-rpa/`，使用 `mc mirror --overwrite tdd-rpa admin/dsh/tdd-rpa/`。**不要加 `--remove`**，不要刪除遠端未知物件。
2. 以 `mc stat admin/dsh/tdd-rpa/<runId>/index.html` 或 HTTP 檢查報告與截圖可讀。公開網址格式為 `https://abc.feg.cn/share/s3/dsh/tdd-rpa/` 加相對路徑，例如 `https://abc.feg.cn/share/s3/dsh/tdd-rpa/20261230T063008Z_65/index.html`。
3. 載入 `public-topic` skill，使用其 `scripts/push.ps1 -Topic abc` 發佈到 `pub_abc`。正文首行 `## 標題`，內容包含卡號、ticket、結果摘要、關鍵計數與公開連結；依 skill 使用暫存 UTF-8 body／tags 檔，不要在命令行傳標題或中文 tags，發佈後刪除暫存檔。
4. 將同步與發佈結果（公開連結、ntfy id／URL、時間，或失敗錯誤）寫入 `tdd-rpa/<runId>/publish.json` 與 `references/runs.md`；不得寫入未驗證或不存在的連結。
5. 若同步後又修改報告檔案（例如補上發布資訊），要重新同步 MinIO，保持遠端與本地一致。

## 核心原則與安全邊界

- **只在測試環境操作**。預設為 `http://127.0.0.1:3080` 的測試 Host；不要改生產設定或連接到其他項目。
- **Worker 執行需要明確授權**。使用者要求完整 E2E 才建立會派工的卡；先前「不擴大 Worker 實測」的邊界不會被一般文件維護請求自動解除。
- **不輸入密碼、不讀取或輸出憑據**。Kaneo UI 顯示登入頁時，不自行登入；改用測試環境既有的 Kaneo REST 介面，或請使用者登入後再走 UI。
- **CUA 只做必要操作**。先讀 `computer-use` skill；不要關閉使用者的 Chrome 或分頁。除測試卡建立／移列所需外，未經要求不要按儲存、清理、派工或送訊按鈕。
- **留下證據而不是清理卡**。預設把測試卡留在 `done`；除非使用者明確要求，不要按清理或刪除 Kanban 卡。
- **摘要只寫已證實的事實**。Worker 完成後的 summary、Kanban 狀態、留言、未投遞數要用 API/CUA 核對；不要用卡標題推測結果。
- **Worker 憑據隔離是人工邊界**。不要用一般測試成功宣稱 Worker 已隔離；除非有明確授權與證據，不讀 Worker 全量日誌或擴測其他卡。

## Preflight

開始前先記錄現況；任何一項不符就先停下來報告。先記下開始的 UTC 時間，取得卡號後立即建立 `tdd-rpa/<runId>/screenshots/`（見「每次測試的輸出」）。

1. 倉庫：`git log -1 --oneline`、`git status --short`，記錄 HEAD 與既有未追蹤檔案；不要提交或刪除自動化以外的檔案。
2. Host：以 PowerShell `curl.exe --noproxy '*'` 讀管理 API（見下節）；確認 `overview.problems=[]`、執行器 `running=0`、`queued=0`。
3. 來源：`/orchestrator/api/sources` 的 `gitea`、`kaneo`、`ntfy`、`s3` 皆 `ready`。
4. 看板：`Superagent` 測試專案有獨立 `ready` 欄位；`to-do` 為未監聽的準備欄；`done` 為完成欄。不要只看 `to-do` 是否有卡。
5. 政策：測試 Worker 必須在允許名單（本環境以 `ux-fdep` 前端崗位為基準；實際以設定頁/API 為準）。Worker 不在名單時不要自行改政策，先報告。
6. 取得 Chrome 視窗並載入 `computer-use` skill，確認 `getCapabilities()` 可用；使用 CUA 前先 `getAccessibilityTree()`。
7. 輸出目錄：取得卡號後建立 `tdd-rpa/<YYYYMMDDTHHMMSSZ>_<cardNumber>/screenshots/`；確認可以寫入截圖，並準備 `evidence.json`。

### 本機測試環境預設（以實際 preflight 為準）

| 項目 | 值 |
| --- | --- |
| Host | `http://127.0.0.1:3080` |
| DSH 測試 Host Pid | `121048`（歷史上；每次都重新確認） |
| Kaneo workspace | `lDarCeUJYbUhFu3xotTtH5Q3QTWTcQ9o` |
| Kaneo project | `Superagent` `at8xrho45bisco2umjzgl1xp` |
| 看板 URL | `https://pl.feg.cn/dashboard/workspace/<workspace>/project/<project>/board` |
| 準備欄 `to-do` | `to-do` |
| 監聽／執行入口 `ready` | `ready` |
| 執行中欄 `in-progress` | `in-progress` |
| 完成欄 `done` | `done` |
| 卡建立工具 | Kaneo skill 的 `rest` 子命令（`$S='.dsh\skills\kaneo-mcp\scripts\kaneo_mcp.mjs'`） |

Kaneo REST 使用測試環境已配置的 `x-api-key`；若 MCP 的 Bearer 路徑回 401 或要求 OAuth，**改用 `rest`**，不要因此進入登入流程。

### 管理 API 呼叫

Host 管理 API 需要 `x-orchestrator-request: 1` 與 `Origin: http://127.0.0.1:3080`。PowerShell 範例：

```powershell
$h = @('x-orchestrator-request: 1','Origin: http://127.0.0.1:3080')
$o = (& curl.exe --noproxy '*' -sS -m 10 -H $h[0] -H $h[1] `
  'http://127.0.0.1:3080/orchestrator/api/overview') | ConvertFrom-Json
$o.flow; $o.executor; $o.problems.Count
```

單筆工單：`/orchestrator/api/tickets/<TICKET_ID>`。列表：`/orchestrator/api/tickets?state=open&limit=20`（回應為 `{items,total}`）。

### CUA 注意事項

- 先讀最新 `getAccessibilityTree({maxElements: 5000})`；不要重播不確定的輸入。元素 id 是該次樹的快照，每次重新取得。
- Chrome 可能是無工具列／全螢幕頁面模式。隱藏的「地址和搜索栏」即使設定值也可能按 Enter 不導覽；不要在它上面卡住多次重試。
- 優先用頁面自己的連結：
  1. SuperAgent「執行 → 已結束 → 已完成工單」。
  2. 點「開啟 Kanban 看板 原文」（通常開**新分頁**）。
  3. 如果 Kanban 顯示登入頁，記下限制，切回原本的 DSH 分頁（用 Chrome `TabItem` 的 `SelectionItem.Select`）；不要在登入頁輸入帳密。
- 需要從 Kanban 回到 DSH 時，切換既有 DSH 分頁，不要關閉 Kaneo 分頁或 Chrome 視窗。
- 頁面右下的時鐘／懸浮元件不屬於驗收資料；用 `automationId="dt-page"` 範圍讀取主內容。
- Chrome 分頁列可能不在無障礙樹中：可使用**背景** `Ctrl+Tab`／`Ctrl+Shift+Tab` 切換分頁，每次切換後讀 Window title 確認。遇到 `USER_ACTIVE`（最近有使用者輸入）不要強行使用前景鍵盤，等一會兒或改做其他唯讀步驟；不要切換到與測試無關的分頁後停留。
- Kaneo UI 的登入狀態可能在同一次 run 中途改變：建卡時若為登入頁就保存 `01-kanban-login.png`；之後若 UI 可用，可在 Done 欄補拍 `08-kanban-done.png`。HTML 必須標明各截圖的實際取得時間與當時狀態，不能把後拍畫面說成當時畫面。

## 測試卡模板

標題包含唯一 UTC 時間戳與用途，例如：

```text
SuperAgent CUA 完整流程自测 2026-12-30T06:11:38Z
```

描述使用下列安全請求（只要求一行回覆，不改外部系統）：

```text
这是一张由 CUA 全流程验收创建的测试卡，用于验证 SuperAgent 的 Kanban 事件入库、评估、接单、工单、Worker 执行、回写与完成流程。

明确请求：请只在当前 Kanban 卡片上留下一行：
SuperAgent CUA E2E OK

限制：
- 不要修改或创建任何代码、文件、提交或分支。
- 不要创建 PR 或 Issue，不要写入 MinIO、Gitea 或其他外部系统。
- 不要发送其他消息或通知。
- 完成后以当前 Kanban 卡片评论回传这一行即可。
```

每次執行先固定一個期望字串（例如 `SuperAgent CUA E2E OK`）；同一次執行中，卡描述、Worker 回覆、接受留言都要使用同一個字串。若使用不同字串，先在執行紀錄記錄。

## SOP

### 0. 基線（建立卡前）

- CUA 總覽記錄：主 Session 狀態、待處理工單、24 小時「到達／已評估／接單或續做」、執行器「執行中／排隊」、在飛職責／異常。
- API `overview` 記錄 `flow` 與 `executor`，作為後續 delta 對照。
- 例：#64 基線為到達 4／已評估 4／接單或續做 2、執行中 0/1、排隊 0。
- **截圖**：`screenshots/<YYYYMMDDTHHMMSSZ>_00-baseline-overview.png`（CUA 總覽畫面）；把實際時間戳與 API 摘要寫入 `evidence.json`。若基線畫面在建立卡前已拍，稍後放入同一次 run 的 `screenshots/`。

### 1. 建立測試卡

**優先：**如果 Kaneo UI 已登入，用 CUA 看板 UI 建卡，指派允許名單中的 Worker，先留在 `to-do`。

**UI 不可用時：**透過 Kaneo REST 建立與操作（不要把密碼交給工具）：

```powershell
$S = '.dsh\skills\kaneo-mcp\scripts\kaneo_mcp.mjs'
# 用 args-file 帶 JSON，避免 PowerShell 引號問題
$body = @{ title = '<TITLE>'; description = '<DESCRIPTION>'; priority = 'medium'; status = 'to-do' } |
  ConvertTo-Json -Depth 6
$tmp = Join-Path $env:TEMP ('sa-tdd-rpa-' + [guid]::NewGuid().ToString('N') + '.json')
Set-Content -LiteralPath $tmp -Value $body -Encoding UTF8
node $S rest POST /task/at8xrho45bisco2umjzgl1xp --args-file $tmp
Remove-Item -LiteralPath $tmp -Force
```

記錄回應中的 `id`、`number`、`status`（欄位名可能因版本略有差異，以實際回應為準）。

**截圖**：建立卡後若 Kanban UI 可用，存 `screenshots/<YYYYMMDDTHHMMSSZ>_01-card-created.png`；若 Kanban 顯示登入頁，存 `..._01-kanban-login.png`，並在 HTML 記錄「Kaneo UI 不可用，卡片建立／移列用 REST」。

**指派陷阱（本測試環境已觀察）：**`POST /task/<project>` 的 `userId` 可能被忽略，回應的 `assigneeId` 為空。建立後一定補呼叫：

```powershell
'{"userId":"<WORKER_USER_ID>"}' | Set-Content -LiteralPath $tmp -Encoding UTF8
node $S rest PUT /task/assignee/<CARD_ID> --args-file $tmp
Remove-Item -LiteralPath $tmp -Force
node $S rest GET /task/<CARD_ID> --raw   # 驗證 assigneeId，不要只依賴 assigneeName
```

### 2. 移到 `ready`，看 Trigger 與評估

1. 把卡從 `to-do` 移到 `ready`（UI 拖曳或 `PUT /task/status/<CARD_ID>`，body `{"status":"ready"}`）。
2. 只讀輪詢 `/orchestrator/api/overview`，每 8–10 秒一次，最多約 2–3 分鐘；等待 `received/judged/accepted` 增加且 `evaluating` 回到 0。此外，每隔 30 秒以上才重新讀一次 Kaneo，避免共用 API key 限流；不要平行跑多個 CLI。
3. CUA 切「評估」頁，看最新一筆是否為新卡、決策是否為「接單」，並記錄理由與時間。例：#64 顯示「接單／名單裡的人明確請求，由主 Session 接單」。
4. 注意：Kanban 卡被自動改成 `in-progress` 時會產生 **follow-up 輸入**，因此 `received`（Trigger 數）可能比 `judged`（評估數）多。不要假設每個 Trigger 都會多一筆評估；以工單與送達輸入為準。
5. **截圖**：CUA 評估頁顯示新卡「接單」時，存 `..._02-evaluation-accepted.png`，同時把 decision、reason、時間寫入 `evidence.json`。

### 3. 確認工單與 Worker 啟動

- CUA 切「執行」頁：確認執行器「執行中 1/1、排隊 0」，新卡在執行中清單。
- 打開新卡詳情，記錄：狀態（應含「執行中」）、授權（應為「明確」）、來源（`Kanban 看板 · 前端崗位（ux-fdep）` 類）、崗位、憲章版本、決策、範圍、點名方式（`直接請求`）、策略版本、訂閱線程數。
- 用 Host API 取得 ticket id（`tickets?state=open` 的 `items[].id` 或詳情連結）並記錄 `sessionId`、`assignments[].startedAt`、`undelivered`。
- 若沒有產生工單、執行器一直排隊、或授權不是預期值：停止流程，保存狀態與錯誤，不要改成繞過政策。
- **截圖**：執行頁存 `..._03-execution-running.png`，工單詳情存 `..._04-ticket-running.png`；`evidence.json` 記錄 ticket id、assignment、政策版本與時間。

### 4. 觀察執行中同步

- 工單執行時，Kanban 卡可能從 `ready` 被移到 `in-progress`，這個更新會成為第二筆輸入送給 Worker。
- 等待時可輪詢 `/orchestrator/api/tickets/<TICKET_ID>`，每 10 秒一次；記錄 `assignments[].state`、`inputs[].delivered`、`inputs[].readAt`、`summary`。
- 在 CUA 詳情展開「已送達的輸入」，確認更新事件與「已送達」標記。例：#64 於 06:14:02Z 移到 `in-progress`，06:14:04Z delivered，06:14:06Z read。
- **截圖**：展開「已送達的輸入」後存 `..._05-delivered-input.png`，並記錄 delivered／read 時間。

### 5. 等待 Worker 完成與回寫

輪詢工單狀態（每 10 秒，最多約 5 分鐘；若超過就記錄狀態並停下，不要無限期執行）：

- 成功門檻：
  - `state=ended`、`stage=ended`、`ended.outcome=completed`
  - Worker `report.state=ready` 且 `report.summary` 等於測試卡約定的字串
  - `undelivered=0`、`executor.running=0`、`queued=0`
- Kanban 回寫可能比工單結束晚幾秒（#64 約 9 秒）；等待並重讀 `/task/<CARD_ID>`，確認 `status=done` 才宣稱完成。
- 讀 `/comment/<CARD_ID>`，確認留言內容與 `dsh-superagent` 標記。例：#64 有兩筆（接受階段 06:13:10Z、完成後 06:15:35Z），皆包含 `SuperAgent CUA E2E OK`。
- CUA：回「執行」清單，切「已結束」，開新卡詳情；確認清單與詳情皆「已完成」、「工單已結束」，查看已送達輸入。最後回「總覽」記錄完成後數字。
- **截圖**：已結束清單存 `..._06-ended-list.png`，完成詳情存 `..._07-ticket-completed.png`；若 Kanban UI 可用且卡為 `done`，存 `..._08-kanban-done.png`。最後存 `..._09-final-overview.png`。

### 6. 收尾與證據

- 測試卡留在 `done` 當證據；不按清理、不撤下卡、不刪留言，除非使用者明確要求。
- 記下最終總覽：主 Session、待處理工單、到達／已評估／接單或續做、執行中／排隊、在飛職責／異常、問題數。例：#64 最後到達 6／已評估 5／接單或續做 3、執行中 0/1、排隊 0、問題 0。
- 不要關閉使用者的 Chrome；把視窗留在可辨識的結果頁（通常「執行 → 已結束 → 新卡詳情」或「總覽」）。
- 刪除 OS 暫存的 args/record JSON；不要刪 Kanban 卡或留言。
- 檢查 `git status --short` 與 `git log -1 --oneline`，確認 Worker 沒有改工作樹；若有變更，先分辨是本次助理還是 Worker 造成。
- 用 `tdd-rpa/_template/index.html` 產生 `tdd-rpa/<runId>/index.html`，填入步驟說明、截圖、API 證據與最終判定；逐一確認圖片相對路徑存在。沒有截圖或沒有圖說就不得視為完成 sa-tdd-rpa 紀錄。
- 執行 `node .dsh/skills/sa-tdd-rpa/scripts/verify-run.mjs tdd-rpa/<runId>`，必須回報 `OK`；失敗先修正，再把 validator 結果寫入 HTML 的「SOP 改進」區與 `references/runs.md`。
- 完成後依「每次測試完成後：同步與發佈（強制）」同步 MinIO 到 `admin/dsh/tdd-rpa/`，發佈到 `pub_abc`，並在最終回覆提供公開連結。
- 更新 `references/runs.md` 與 `CHANGELOG.md`（見下節）；有非 `tdd-rpa/` 的 repo 變更且使用者要求時才 commit/push，不要把 `tdd-rpa/` 加入 Git 索引。

## 證據模板

每次執行在 `references/runs.md` 追加一筆；欄位如下（沒有值就寫「未驗證」，不要省略）：

```markdown
## YYYY-MM-DD — #<cardNumber>（<purpose>）
- 授權與環境：<使用者授權範圍>；Host/版本/Pid；HEAD；測試專案/看板
- 卡片：id=<cardId>、title=<title>、path=to-do→ready→done、assignee=<worker post/id>
- 輸出目錄：tdd-rpa/<runId>/；index.html、evidence.json、screenshots/<timestamp>_<stage>.png 清單
- 基線：CUA 與 API 的 counts（前）
- 評估：決策、理由、thread/trigger、時間；額外 follow-up 說明
- 工單：ticketId、assignment startedAt、inputs/delivery/readAt、policy version、charter
- 完成：Worker report、summary、undelivered、ended outcome、Kanban done 時間、留言時間/內容/marker
- CUA 確認：看過的頁面、關鍵文字、最終 counts 與 problems
- 副作用與邊界：工作樹、Chrome 是否保留、Worker 權限/憑據邊界、未做的審計或未跑的測試
- SOP 變更：本跑是否修改 SOP/版本（連到 CHANGELOG）
```

## 停止與例外

- Kanban UI 顯示登入頁：不輸入帳號密碼；改用 REST，或在報告中請使用者登入後再續。
- 沒有被授權執行 Worker、政策不允許該 Worker、或沒有 `ready` 欄位：只做唯讀檢查並停止，不要改政策或看板設定。
- 工單仍在執行：繼續有限次輪詢；若確定掛住，先保存 `tickets/<id>` 與 CUA 狀態並報告。停止工單需使用者明確授權，使用管理 API `POST /tickets/<id>/stop` 時要記錄結果，不要把停止流程偽裝成完成。
- API key 配額耗盡或 429：讓 Kaneo CLI 等重置或等 60 秒；不要平行重試、不要換 key 繞過。
- 完成後 Kanban 還沒 `done`：先視為回寫延遲，重讀數次；仍未完成就保留為「工單完成但 Kanban 回寫未證實」，不要只看工單 summary 就宣稱完整成功。
- Worker 權限、憑據輪換、真實自動重投、非 WSL Linux runner：都是人工／外部邊界；本 SOP 不自動處理，也不把它們計為已完成。

## 使用後更新（讓 SOP 在使用中完善）

每次使用後，無論成功或失敗，都做以下更新：

1. 在 `references/runs.md` 追加一筆真實執行紀錄（使用上面的模板）；保留卡號、時間、ID、精確計數與實際 UI 文字。
2. 若發現步驟錯誤、缺少檢查、環境特性或更好的等待/恢復方式，直接更新本 `SKILL.md`；不要只寫在對話裡。
3. 在 `CHANGELOG.md` 加一筆：版本、日期、來源卡號、改了什麼、為什麼、如何驗證。版本規則由 `CHANGELOG.md` 說明。
4. 安全邊界只能收緊或由使用者明確放寬；不要在文件裡記錄密碼、token、`.key` 或完整憑據路徑內容。
5. 確認 `verify-run.mjs` 回報 OK、本次 `tdd-rpa/<runId>/index.html` 的截圖與連結都能開啟；若缺少任何必經階段的 UI 截圖，在 HTML 與 `references/runs.md` 明確列出原因，不補造圖片。
6. 若 SOP 改動影響指令，更新後重讀一次 SKILL.md，確認連結檔名與版本一致；有非 `tdd-rpa/` 的 repo 變更且使用者要求時 commit/push；`tdd-rpa/` 永遠由 `.gitignore` 排除。
7. 確認本次報告已同步到 `admin/dsh/tdd-rpa/`、發佈到 `pub_abc`，且 `publish.json`／`references/runs.md` 記錄的公開連結可讀。

## 已知環境特性（從 #64 初版）

- Kaneo UI 可能在 Chrome 開啟登入頁；測試環境 REST 仍可用。MCP Bearer 可能 401，但 `rest` 的 `x-api-key` 路徑可用。
- CUA 的 Chrome 視窗可能沒有可見工具列；隱藏地址欄送 Enter 不導覽。使用頁面連結、新分頁與 Chrome `TabItem` 切換。
- `POST /task/<project>` 可能忽略 `userId`；用 `PUT /task/assignee/<cardId>` 後驗證。
- 看板 `ready → in-progress` 會產生 follow-up 輸入；不要把它誤判成新工單或評估。
- Worker 完成與 Kanban 回寫不是同一時刻；要分別確認 ticket 與 Kanban。
- CUA 詳情頁不一定顯示 Worker summary；用 Host API 核對 summary，再用 CUA 核對狀態、授權、工單已結束與已送達輸入。
- 使用 Kaneo CLI 時留意共用 API key 的 100 次/60 秒限流；一次只跑一個 CLI 請求。

## 相關檔案

- `references/runs.md`：每次執行的證據與後續執行模板。
- `CHANGELOG.md`：SOP 版本與改進紀錄。
- 根目錄 `tdd-rpa/README.md`：每次執行的輸出目錄與命名規範。
- 根目錄 `tdd-rpa/_template/index.html`：圖文 HTML 報告模板；每跑複製到 `tdd-rpa/<runId>/index.html`。
- `.dsh/skills/sa-tdd-rpa/scripts/verify-run.mjs`：完成前驗證本次 run 的截圖、連結與 evidence JSON。
- 環境的 `kaneo-mcp` skill：Kaneo REST/MCP 指令與 API 文件。
- 環境的 `computer-use` skill：CUA 能力、觀察與操作規則。
