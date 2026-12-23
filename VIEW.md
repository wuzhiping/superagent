# VIEW — dsh-superagent 架构解读、现状核对与改进建议

> **基线**：2026-12-24，分支 `main`，HEAD `9a506ac`（`chore: accept DSH 0.3.x`），工作树干净。
> **环境**：Windows，Node v26.15.0，pnpm 11.7.0，本机 DSH CLI `0.3.0-rc.4`。
> **核验方式**：读源码与 `HANDOFF.md`；运行 `pnpm typecheck`、`pnpm test`；对线上 `http://127.0.0.1:3080/orchestrator/api/*` 做只读 GET。
> **未做**：未构建（避免覆盖入库的 `lib/`）、未部署、未运行 `scripts/user-stories.mjs`（会写真实看板与设置）、未读取任何密钥文件内容。
>
> **证据标记**：〔验证〕= 本次读到或跑出；〔推论〕= 由代码与配置推出、未实跑；〔未验〕= 需要人或其他环境确认。

---

## 0. 一页结论

**定位**：`dsh-superagent`（面板名「自主进化」）是挂进 DSH 进程的 **bundle**，不是独立应用。它把「外部请求」变成「受策略约束的工单」，在独立 DSH Session 里执行，再把结果写回原对话。当前唯一直接任务来源是 **Kanban 看板**；Gitea 只做宪章/职责仓库，ntfy 与 Gitea 事件先落成看板卡，MinIO 只做交付载体。

**成熟度判断**：README 自述为 research prototype。领域模型、幂等键、闸门链的设计是扎实的；但**恢复语义不自洽、多 Host 排他只靠部署约定、线上触发边界与入库设计冲突、凭据入库、测试基线不可用**这五点，使它目前只适合「单台 Host、有人盯看板」的形态，不具备多 Host 或无人值守的可靠性。

**现在最该做的五件事**（详见 §7）：

| # | 事项 | 类型 | 一句话动作 |
| --- | --- | --- | --- |
| A1 | 凭据入库 | 仓库卫生 | 两个凭据文件被 Git 跟踪；停止跟踪 + 轮换 + 加扫描 |
| A2 | 线上触发边界 | 配置 + 护栏 | 监听列是 `to-do`，与「入库卡等 PM 指派」的设计冲突；改配置并加代码护栏 |
| A3 | 多 Host 排他 | 设计 | 把「名单只含本机账号」从约定变成代码强制 |
| A4 | 恢复机制 | 设计 | 看门狗的恢复条件不自洽、重投无上限、状态全在内存 |
| A5 | 管理面鉴权 | 安全 | 管理 API 对本机匿名可达，而 worker 在同机拥有 shell |

---

## 1. 系统定位与边界

### 1.1 它是什么

- **形态**：DSH bundle。`package.json:39-55` 声明 `dsh.bundle.patch` 与 Web 客户端注入；`cordis.patch.yml` 插入 1 个主插件 + 4 个来源插件（kaneo / gitea / ntfy / s3）+ 2 个 agent preset（worker / router），GitHub 与 Feishu 来源默认 `disabled`。
- **运行位置**：与 DSH 同进程。`src/index.ts:8` 注入 11 个 DSH 服务；`Runtime` 以 Cordis service `orchestrator` 暴露给来源插件（`src/app/runtime.ts:56-57`）。
- **状态**：`stateDir` 下的单库 SQLite（`orchestrator.sqlite`）+ `projects.json` + `work/` 目录。进程用 `proper-lockfile` 锁住 `stateDir`（`src/app/runtime.ts:111-115`）。
- **界面**：DSH 侧栏面板（概览/编队/来源/触发/评估/执行/清理/设置/提示词），通过 `/orchestrator/api/*` 管理路由读写。

### 1.2 运行时链路

```
Kanban 列 ──轮询──> Trigger ──Intake──> Eval(Gate + 主 Session 研判) ──Decision(accept)──> Ticket
   ▲                                                                                          │
   │                                                                          Assignment ──> Executor Session（独立目录/预设）
   │                                                                                          │
   └──────────── Channel：任务评论 + 移列（认领/交付） ◄──────────── Outbox ◄──── Report ◄──────┘
```

旁路：ntfy / Gitea 事件 ──`ingestEvents`──> Kanban `to-do` 列建卡（不指派）；宪章与职责说明存 Gitea 仓库；非代码交付物存 MinIO。

### 1.3 当前真实的来源分工（与 `HANDOFF.md` 早期描述不同）

`HANDOFF.md` 开头仍写「三来源均已实现为完整 Source：Trigger、Channel 回复、Thread 上下文……」。按现行代码与线上配置，真实分工是：

| 来源 | 实际职责 | 证据 |
| --- | --- | --- |
| Kanban | **唯一直接任务来源**：轮询监听列产生 Trigger，评论回写，认领/交付移列 | `src/sources/kaneo.ts:304-358`、`src/sources/kaneo-channel.ts:44-74` |
| Gitea | **只做宪章/职责仓库**，不监听 Issue/PR | `src/sources/gitea.ts:150-151,347`；线上 health：「issues and pull requests are not watched」 |
| ntfy | 消息按 tag 过滤后**落成看板卡**，不直接成为请求 | `src/sources/ntfy.ts:167-220`、`src/sources/kaneo-inbox.ts:75-101` |
| MinIO/S3 | 只做交付载体与连通性自检，不产生任务 | `src/sources/s3.ts:53-99` |

---

## 2. 架构分层解读

### 2.1 领域模型与不变量

| 概念 | 职责 | 代码落点 | 关键不变量 |
| --- | --- | --- | --- |
| Source / SourceKind | 事件流与配置实例；kind 可复用 | `src/sources/kind.ts`、`registry.ts` | 来源只经 `SourceHost` 能力面访问核心 |
| Trigger | 不可变事件 | `src/core/model.ts` | id 幂等；Kanban 的 id 由 taskId 决定（`kaneo-trigger.ts:48`） |
| Thread | 同一线程上 Eval 串行 | `src/core/*` | 订阅只给上下文，不新增授权 |
| Eval / Decision | Gate + 主 Session 研判 | `src/app/assessment.ts`、`src/core/evals.ts` | accept 才产生 Mandate |
| Ticket / Assignment | 工单与派工 | `src/core/tickets.ts`、`src/executor/dsh.ts` | 工单 ended 后 worker 工具被 guard 关闭 |
| Channel / Outbox | 写回原对话 | `src/app/outbox.ts`、`src/sources/*-channel.ts` | 收据持久化；同 id 不重复入队 |
| Effects | 持久化副作用队列 | `src/app/effects.ts` | 失败退避重试 |

**评价**：核心（`src/core`）不依赖具体来源，来源通过 `SourceContext` 能力面（`src/sources/host.ts`）接入，这是本项目最值得保留的设计。写 Trigger/Thread/Decision/Ticket 的入口集中在 Engine，事务边界清楚。

### 2.2 组合根与生命周期

`Runtime` 构造器（`src/app/runtime.ts:108-241`）在约 130 行内完成：加锁 → 开库 → 装配 15 个部件（Setup/Prompts/Commands/Effects/Sources/Sessions/Watchdog/Settings/Executor/Assessor/Outbox/Engine/Passes…）→ 失败时释放锁。`initialize()` 之后启动 `passes`、`effects`、`watchdog`（`:303-305`），`stop()` 先停三者再关库放锁（`:322-339`）。

**风险**：组合根承担了闸门闭包（`charterAllows`/`dutyOf`/`dutyOfTicket`）、看门狗接线、事件通知扇出等多种职责；部件之间靠闭包隐式连接，新增闸门只能继续往构造器里塞。

### 2.3 持久化与事务

- 单库 SQLite，`WAL` + `synchronous=FULL`（`src/app/store.ts:64`）。领域对象以 JSON 列存储，KV 存设置版本、游标、幂等标记。
- `store.atomic()` 提供嵌套事务与 `afterCommit` 回调（`src/app/store.ts:150-162`）；需要跨崩溃存活的副作用走 `Effects`，只影响内存的走 `afterCommit`，区分是清楚的。
- 设置按「块」做乐观并发（`blockRevision`），策略版本变化会计算受影响开放工单并通知（`src/app/settings.ts:176-186`）。

**风险**：`projects.json`（项目/岗位/宪章档案）用 `writeFileSync` 直接覆盖（`src/app/narrative.ts:157-160`），没有临时文件 + rename；档案是**每台 Host 一份**，而宪章正文在 Gitea（共享），存在两份真相。

### 2.4 副作用、Outbox 与交付语义

`Outbox.send()` 在一个事务里写收据并入队 `reply` 副作用；`deliver()` 先发外部消息，再 `settle` 本地收据（`src/app/outbox.ts:39-51`）。因此：

- **本地不丢**：崩溃后收据仍是 `pending`，会重试。
- **外部可能重复**：进程在「外部已发出」与「本地已记账」之间崩溃时，重试会再发一次。
- Kanban 通道用评论里的 HTML marker 去重（`src/sources/kaneo-channel.ts:55-62`），能覆盖这个窗口；**前提是 `client.comments()` 能读到那条评论**（`src/sources/kaneo-api.ts:233-234` 未见分页参数）〔未验：评论很多时是否会漏读〕。ntfy 等无幂等能力的通道没有这层保护。

### 2.5 授权与闸门链

一条 Trigger 要成为工单，依次经过：

1. **来源策略**：`policy.sources.<id>.allowed` 名单 + 按列的准入表（如 `to-do`：`listedUnaddressed=true`）。
2. **评估模式**：`eval.mode=observe` 只影响**主动候选**；显式请求（卡片进入监听列，`addressed:'direct'`）按派工规则路由，任何模式都一样（`src/app/prompts.ts` 的设计说明）。
3. **宪章闸门**：无已发布宪章 → `noCharter` 忽略（`src/app/runtime.ts:139-140`）。
4. **PM 执行闸门**：`role: pm` 的岗位除非宪章写明可执行职责，否则拒绝（`src/app/pm-execution.ts`）。
5. **职责闸门**：卡片 `duty:<id>` 必须在 `duties/` 中定义且由本岗位承接，否则 `dutyUndefined` / `dutyUnsupported`（`src/app/duties.ts`、`runtime.ts:143-153`）。

**评价**：闸门链可解释、每条拒绝有理由码，两条接受路径（评估 / 显式派工）都过闸，这是优点。**风险**在配置层：闸门 1 的准入表与监听列是人工对齐的（见 §5 P0-2）。

### 2.6 会话、预设与工具边界

- 主 Session（router 预设）：工具白名单 `skill + shell + read + read_image + job_*`（`src/app/sessions.ts:306-310`），另有 `noWait` guard 防止 sleep/长等待阻塞候选。
- Worker Session（worker 预设）：`WORK_TOOLS ∩ 父作用域可见工具`（`sessions.ts:62-65,335-343`），工单结束后 guard 拒绝一切工具。
- Worker 的子代理：向上找父链到工单，同样套 `workOnly`（`sessions.ts:349-358`）。
- 两者都被设为 `danger-full-access`（`sessions.ts:173`）。

**风险**：读不可信卡片文本的**主 Session 也拥有 shell 且是 danger-full-access**。卡片内容是外部输入，提示注入后可直接执行命令。`executor.blockedCommands` 机制存在但线上为空。

### 2.7 来源适配层（以 Kanban 为例）

- 轮询：`pollRound()` 读监听列 → 标签过滤 → `seen` 去重 → 生成 Trigger → `ctx.receive()`（`src/sources/kaneo.ts:304-358`）。**触发只发生在「第一次看见」**：`seen` 按 taskId 记录且从不清除（`:326-333`），所以卡片移出再移入监听列不会再次触发〔验证：全仓只有 `pollRound` 读写 `seen`（1 处读、2 处写），没有任何清除或按列更新〕。
- 认领/交付：都是**工单建立之后**的 best-effort 移列，失败即静默（`src/sources/kaneo-channel.ts:19-41`），没有 CAS 或租约。
- 观察模式：对开放工单的卡片做快照差分，把评论/标题/描述/列变更作为 Input 投给运行中的 Session（`kaneo.ts:247-283`）。
- 限流：按 key 共享额度、读 `x-ratelimit-*`、剩余 ≤3 时主动等待、429 按 reset 退避、客户端复用、`me()` 缓存（`src/sources/kaneo-api.ts:5-7,85-90`）。这一块做得细。

### 2.8 管理面

`registerHttp()` 要求 Web 服务器绑定回环，`sameOrigin()` 要求 Host 头是 `127.0.0.1|localhost:<port>`、带 `x-orchestrator-request: 1`、Origin 缺省或同源（`src/app/http.ts:96-100,419-482`）。浏览器跨站请求会被 Origin/自定义头挡住。**但 Origin 缺省即放行**，且本次实测：不带任何凭据的回环 GET 直接返回 200 与完整状态〔验证〕。DSH 0.3 的 `webserver.register` 默认策略是 `auth ?? 'required'`（已读安装的 `dsh-host-webserver/src/index.ts:780-791`），线上却匿名可达，说明被某个授权监听器放行〔未验：是谁放行的〕。

### 2.9 与 DSH 的契约面

`src/index.ts:8` 注入 11 个服务；两个 agent preset 由 patch 定义；子代理 API 在 DSH 0.2.1→0.2.2 改名（`waitForChildren`→`waitForTreeWork` 等），项目用「能力侦测 + `as Subagents` 强转」兼容（`src/executor/background.ts:18-38`）。`package.json:64` 已把 `engines.dsh` 放宽到 `<0.4.0-0`，但 `dev/package.json` 仍钉在 `0.2.1-alpha.2`——**类型检查与测试都不覆盖 0.3**。

---

## 3. 现状核对

### 3.1 线上运行态〔验证：只读 GET `/state`、`/settings`、`/capabilities`〕

| 项 | 值 |
| --- | --- |
| runtime | `ready`，自 2026-12-17T12:55:58Z 连续运行 |
| 四来源 | kaneo / gitea / ntfy / s3 全部 `ready` |
| 主 Session | `idle`；`paused=false`；运行中 0、排队 0、`maxWorkers=1` |
| 评估 | `mode=observe`，`timeoutSeconds=120`，模型 `aife/MiniMax-M3.1-Flash` |
| Kanban 来源（rev 82） | 项目 `at8xrho45bisco2umjzgl1xp`，监听列 **`to-do`**，认领列 `in-progress`，交付列 `done`，`observeUpdates=true`，`ingestEvents=true`，`bootstrap=skip`，`requiredLabels=""`，`pollSeconds=65`，`maxTasksPerColumn=50`，`actorFallback=kaneo` |
| 策略 | `allowed` 只有本机账号 `bsFdwgQXqZpYKvD5E2emqQ5TQ81eJ3zG`（吴志平）；准入行 `to-do`：`listedUnaddressed=true` |
| 本机账号 | 同一 id，role `admin`，`canManageFlow=true`（工作区 ATEAM、FEIT） |
| 执行器 | 同模型，`maxWorkers=1`，`directory=""`，`prepare=""`，`blockedCommands=[]` |

### 3.2 交接文档与事实的偏差

| `HANDOFF.md` 声明 | 事实 | 判定 |
| --- | --- | --- |
| 顶部「实施阶段已暂停；web profile 安装已回滚」与「最终状态：已安装并运行」并存 | 线上在运行 | 文档自相矛盾，读者无法判断 |
| 环境表：Node v24.19.0、dsh 0.2.1-rc.5 | Node v26.15.0、dsh 0.3.0-rc.4 | 过时 |
| §7「代码与文档都在仓库里，尚未提交」 | 工作树干净，HEAD `9a506ac` | 过时 |
| §5.3 监听 `ready`、`maxWorkers=3`、项目 FDEP、允许 5 位成员 | 监听 `to-do`、`maxWorkers=1`、项目 RSI、允许 1 位（本机账号） | 过时 |
| 「其余未绿套件是环境限制」 | 至少 8 项是改名/陈旧断言/平台耦合断言 | 不准确（见 §3.3） |
| 全量 1340 条、63 项失败 | 1416 条、62 项失败 | 数字过时 |

### 3.3 测试与构建基线〔验证〕

- `pnpm typecheck`：退出码 0。
- `pnpm test`：82 个文件 68 通过 / 14 失败；1416 项 1354 通过 / 62 失败；16 个未处理错误；耗时 392 s。
- 按输出逐条归类（约数，含重复列出）：

| 成因 | 数量 | 例子 |
| --- | ---: | --- |
| Windows/POSIX 环境（`sh`/`sleep`/`gh`/`lark-cli`/`python`/tmux、文件权限位、Node 26 无 `localStorage`） | ~50 | `service-script` 16、`sources`(feishu) 12、`panel-perspective` 9、`runtime-concurrency` 6 |
| 缺开发依赖 | 3 | `bundle-patch` 缺 `cordis-plugin-include`；`environment` 缺 `dsh-http-proxy` |
| 产品改名后陈旧断言 | 5 | `client.spec` 期望 `Superagent` 实得 `自主进化`；`panel-source`/`panel-deployment` 期望 `dsh-superagent` |
| 工具白名单陈旧断言 | 2 | 子代理白名单期望 9 项、实得 24 项（夹具继承列表已扩到 31 项，断言未更新） |
| 平台耦合断言 | 1 | 主 Session 白名单期望 `bash`、实得 `pwsh` |
| 超时与串扰 | ~9 | `runtime.spec` 的 `beforeEach` 超时后出现 `Source kind already registered` |

**结论**：子代理白名单那条**不是权限泄漏**——多出的名字全在 `WORK_TOOLS` 内，`restrict` 遇到非继承工具会直接抛错，生产逻辑（`WORK_TOOLS ∩ 父作用域可见工具`）行为正确。但它证明：**红基线里混着非环境失败，而文档把它们一并归为环境限制**，真实回归会被淹没。

### 3.4 仓库卫生〔验证〕

- `git ls-files` 命中：`.dsh/skills/kaneo-mcp/.key`、`.dsh/skills/kaneo-mcp/.cache/token.json`（均自 `1626c92`，2026-11-03 入库）。`.gitignore` 虽有 `*.key`，但对**已跟踪**文件无效。本次**未读取、未验证**其内容与有效性，按已泄漏处理。
- `lib/` 29 个构建产物入库（最后随 `5403fa6` 更新）。「部署的是哪份代码」因此不可判定，只能靠人工重建。
- 仓库规模：`src` 146、`tests` 88、`scripts` 76、`TDD` 73、`images` 35、`templates` 26、`.dsh` 20、`prompts` 15、`docs` 11。

---

## 4. 设计上做得好的（应保留）

1. **核心与来源隔离**：`src/core` 不认识 Kanban/Gitea/ntfy，来源只经 `SourceHost` 能力面接入；换来源不动引擎。
2. **幂等键成体系**：Trigger id 确定性、Outbox 收据、评论 marker、入库 `filed` 标记、Session 消息 id（`src/app/delivery.ts:16`）。
3. **闸门可解释**：宪章 / PM / 职责三道闸各有理由码，两条接受路径都过闸。
4. **设置的并发与影响面**：按块乐观并发 + 策略版本变化通知开放工单。
5. **限流处理细致**：共享额度感知、reset 等待、客户端复用、身份缓存。
6. **文档与证据文化**：`HANDOFF`/`TDD`/`artifacts`/故事脚本，且失败与未验证项如实记录（如 block live 未成功）。

---

## 5. 系统性问题

### P0-1 凭据入库〔验证〕

两个凭据文件被 Git 跟踪，因而存在于历史与远端。影响：任何能读仓库的人可获得 Kanban 访问权；`.gitignore` 规则不能补救已跟踪文件。详见 A1。

### P0-2 线上触发边界与入库设计冲突〔验证配置 + 代码；未实跑触发〕

- 设计（`src/sources/kaneo-inbox.ts:2-3,45`）：入库卡停在 `to-do`、不指派，「等 PM 指派并移入监听列后才成为职责」。
- 线上：监听列就是 `to-do`，`requiredLabels` 为空，准入行 `to-do` 的 `listedUnaddressed=true`，而 `allowed` 唯一条目正是本机账号（入库卡的创建者）。
- 代码：`fileEventOnce()` 成功后**不写** `seen`（`kaneo-inbox.ts:94-101`），`pollRound()` 对未 `seen` 的卡生成 Trigger（`kaneo.ts:326-333`），actor = assignee ?? creator（`kaneo-trigger.ts:50`）。
- 结论：ntfy 消息（tag `dsh`）→ 建卡 → 下一个轮询周期（≤65 s）→ 显式请求 → 主 Session 路由。**最后一道闸是职责闸门**（无 `duty:` 标签 → `dutyUndefined`），是否放行取决于当期宪章是否允许 PM 执行 `*`〔未验：未读线上宪章〕。
- 附带影响：`seen` 一旦写入不再清除，所以这张卡之后被 PM 移到 `ready` 也**不会**再触发；文档描述的「进入监听列即请求」在当前配置下退化为「建卡即请求，且仅此一次」。

### P0-3 多 Host 排他只靠部署约定〔推论〕

- 触发过滤只有三项：监听列、标签、本地 `seen`（`kaneo.ts:317-333`）；没有「指派给本机账号」的判定。
- 认领是工单建立后的事后移列（`kaneo-channel.ts:19-41`），无 CAS/租约；`stateDir` 锁只保护本机目录（`runtime.ts:114`）。
- 线上这台之所以安全，是因为 `allowed` 只含本机账号：别人创建的卡 actor 是别人 → 被过滤。**这是约定，不是代码强制**。任何一台 Host 若照抄 `HANDOFF.md` §5.3 的「5 位成员」名单，或把 `actorFallback` 放进名单，两台 Host 就会对同一张卡各建一张工单、各跑一个 worker。
- `TDD/008` 的租约并发是独立脚本的模拟，双 profile 真并发未验。

### P0-4 恢复机制语义不自洽、无上限、状态全在内存〔验证代码；测试缺口已核〕

`TurnOutcomes.answered` 在**任何一次** turn 正常结束时置 true 且**永不清除**（`src/app/turn-outcomes.ts:83,114`）。`Watchdog.check()` 的重排分支要求 `failing() && recovered()`（`src/app/watchdog.ts:83-91`）：

- `failing()` = 最近一次 turn 失败；`recovered()` = 历史上曾有 turn 成功。二者同时为真**只可能来自粘滞标记**——即「模型仍在挂，但历史上有过成功」→ 故障期间就会重排 dropped requests，与注释「once the model answers again」相反。
- 反过来，若把标记改成非粘滞，`failing()` 与 `recovered()` 互斥，重排分支**永远不可达**；冷启动即故障时（从未成功过）dropped requests 永不重排。两种语义都错，说明需要显式的故障周期状态机，而不是一个布尔量。
- 重投无上限：`redeliver()` 递增 `attempts`（`sessions.ts:204-208`），但 `attempts` **没有任何读取方**；模型长时不可用时，看门狗每 15 s 重投一次，每次用新 requestId（`${id}#${n}`），消息在主 Session 里无界增长。
- 恢复状态全在内存：`relays`/`attempts`（`sessions.ts:101-106`）、`turns`、`restored`（`watchdog.ts:51-52`）。重启即丢；`droppedRequests()` 另有 200 条上限（`runtime.ts:64-71`）。
- 测试缺口：`tests/watchdog.spec.ts` 的 fake 默认 `answered: true`，没有任何用例覆盖「成功 → 失败」的序列；`TurnOutcomes` 的 `recovered()`/`failing()` 无直接用例。

### P1-1 控制面与执行面同机，管理 API 匿名可达〔验证可达性；未验沙箱〕

worker 与主 Session 都在同机、同一进程、都是 `danger-full-access` 且有 shell；管理 API 只靠回环 + 自定义头，Origin 缺省即放行，本次无凭据请求拿到 200。代码注释自认 `origin` 只是护栏、不是安全边界（`src/app/settings.ts:143`）。因此**被提示注入的 worker 理论上可以改策略、停工单、清理 Session**。worker 沙箱是否允许访问回环端口〔未验〕。

### P1-2 DSH 契约漂移与产物入库〔验证〕

`as Subagents` 强转曾让线上 worker 收尾报 `AggregateError`（`HANDOFF` 2026-11-13 记录）；现在 `engines.dsh` 放宽到 0.3.x，但开发依赖仍在 0.2.1-alpha.2，**没有任何 0.3 的类型检查或测试**；`lib/` 入库使部署内容不可判定。兼容目前是「声明」，不是「验证」。

### P1-3 测试基线不可用〔验证〕

见 §3.3。62 项失败混着环境、缺包、改名、陈旧断言、平台耦合五类；没有 Linux CI；真实回归会被淹没。

### P1-4 交付语义的剩余窗口〔推论〕

见 §2.4：外部发送先于本地记账，崩溃窗口靠 Kanban marker 兜底；marker 依赖评论列表可完整读回。

### P2-1 宪章 / 职责 / 档案的一致性〔推论〕

- 版本号 = `previous.version + 1`（`src/app/charter.ts:219`），Gitea 写有 sha 冲突重试一次（`:236-250`）；两台 Host 并发发布可产生同版本号不同内容。
- 工单派工时保存职责简报快照，但 `orchestrator_read duty` 在执行中**实时**读 `duties/`（`runtime.ts:155-167`）——工单看到的可能已是新版。
- `projects.json` 非原子写，且是每台 Host 一份，宪章正文却在共享载体上。

### P2-2 轮询与外部自动化的竞态〔文档自述 + 配置〕

`HANDOFF` 记录看板有「进入 ready 即开工」的自动化（约 20 s），60 s 轮询会漏请求；线上 `pollSeconds=65` 比这更长。代码层没有「未见卡审计」来发现漏单。

### P2-3 复杂度集中〔验证〕

`src/client/locales.ts` 约 1114 行、`src/executor/dsh.ts` 673、`src/app/migration.ts` 606、`src/app/http.ts` 483、`src/sources/github.ts` 457、`src/core/tickets.ts` 424、`src/app/sessions.ts` 398、`src/sources/kaneo.ts` 402。`Runtime` 构造器单函数装配 15 个部件并内联三套闸门闭包。

### P2-4 清理中心的高危操作〔验证代码〕

`POST maintenance/clean` 直接 `rm -rf` Session 目录并删除投影缓存（`src/app/http.ts:436-465`）。路径校验存在（目录名 = session id、文件名匹配 `session.*.jsonl`），但没有审计记录，也不检查该 Session 是否仍被开放工单引用。

---

## 6. 改进方向（系统性主张）

1. **把「谁该接这张卡」写进数据与代码，而不是写进部署约定。** 看板没有 CAS，就不要在它上面造分布式共识；用「指派给本机账号」作为唯一接单条件，名单只作二次闸门，代码强制、默认开启。
2. **恢复机制要有显式的故障周期状态机，并且持久化。** 「失败 → 成功」的边沿触发重排；重投有上限与退避；状态落 KV，重启可续。
3. **契约面要版本化并被测试覆盖。** DSH 版本矩阵 + 契约测试；能力侦测结果在启动时打印；产物不入库，发布即构建。
4. **控制面与执行面分离。** 读不可信文本的评估者不应拥有 shell；管理 API 需要进程级令牌；危险操作需要人工二次确认。
5. **可验证的测试基线。** Linux CI 全绿是底线；平台差异用显式 skip + 原因；断言从实现派生，不硬编码。
6. **配置与凭据治理。** 密钥不入库、单一来源（存储记录）、部署清单可核对；触发边界这类安全相关配置要有代码护栏与启动自检。

---

## 7. 可执行项

> 规模：S ≤ 半天，M ≤ 2 天，L > 2 天（单人，含测试）。每项给出落点与验收，验收以可跑的命令或断言为准。

### 7.1 P0

**A1 清除入库凭据并轮换**（S，仓库 + Kanban 后台）
- 动作：`git rm --cached .dsh/skills/kaneo-mcp/.key .dsh/skills/kaneo-mcp/.cache/token.json`；`.gitignore` 增加 `.dsh/`；在 Kanban 后台作废该 API key 并新建（**由人操作**）；用 `git log --all --full-history -- <两个路径>` 评估暴露范围；若远端已共享，用 `git filter-repo` 清历史并通知重新克隆。
- 验收：`git ls-files | Select-String '\.key$|token\.json$'` 无输出；新克隆不含这两个文件；旧 key 在 Kanban 侧失效（所有者确认）；CI 增加密钥扫描（如 gitleaks）阻断回归。
- 备注：本次未读取、未验证这两个文件的有效性。

**A2 修正线上触发边界 + 代码护栏**（配置 S / 代码 M）
- 配置（立即）：`watchColumns` 改回 `ready`（或任何非 `to-do` 列），或把 `requiredLabels` 设为 `duty:`；确认准入表与监听列一致。
- 代码：① `KaneoConfigSchema` 增加 refine：`ingestEvents=true` 时 `watchColumns` 不得包含 `INBOX_COLUMN`（`src/sources/kaneo-config.ts`）；② `pollRound()` 跳过「带 `from:*` 标签且未指派」的入库卡，并在 health 里计数（`src/sources/kaneo.ts:317-333`）；③ 单测两条：入库卡在 `to-do` 被监听时不产生 Trigger；PM 指派并移入监听列后产生 Trigger。
- 验收：新单测通过；线上 `GET /state` 的 kaneo health 显示监听列为 `ready`；在测试环境发一条带 `dsh` tag 的 ntfy 消息 → 产生卡但无 Trigger/Decision。

**A3 把多 Host 排他从约定变成代码**（M）
- 动作：Kanban 来源新增 `postAccountOnly`（默认 `true`）：`pollRound()` 只接受 `assigneeId === 本机账号 id` 的卡；未指派卡跳过并计数；`allowed` 名单保留为二次闸门，保存时若含非本机账号则给出警告（除非显式 `sharedActors=true`）。
- 落点：`src/sources/kaneo.ts`（过滤）、`src/sources/kaneo-config.ts`（字段）、`src/sources/kaneo-trigger.ts:50`（过滤用 assignee，actor 仅用于审计）、`tests/kaneo.spec.ts`。
- 验收：单测 4 条——指派给本机账号→Trigger；指派给他人→无；未指派→无；两个 `SourceContext` 监听同一列时各只收到自己的卡。集成：两个独立 `stateDir` 的 Runtime 对同一列跑一轮，断言只有一个 Ticket（测试环境脚本）。
- 若确需两台 Host 演同一岗位（HA）：再引入标签租约（`claimed:<hostId>` + 回读 + 确定性裁决），本期不做。

**A4 恢复机制：故障周期状态机 + 持久化 + 上限**（M–L）
- 动作：① `TurnOutcomes` 记录 `lastFailureAt`/`lastFailureTurn`，`recovered()` 改为「最近一次失败之后有 turn 正常结束」（`turn-outcomes.ts:83,114`）；② `Watchdog` 改为边沿触发：KV 持久化 `{since, lastFailureTurn}`，在「失败 → 成功」转换时重排 dropped requests（`watchdog.ts:70-92`）；③ 重投上限 3 次 + 退避 15 s → 1 min → 5 min，`attempts` 落 KV，超限后 health 报 `error` 并写明被丢弃的 relay id（`sessions.ts:101-106,199-210`）；④ `droppedRequests()` 去掉 200 条硬上限（`runtime.ts:64-71`）；⑤ `relays`/`restored` 摘要落 KV，重启可续。
- 验收：新增用例——成功→失败（模型仍挂）不重排；失败→成功重排一次；连续失败 4 次后不再重投且 health=error；重启后 `attempts` 不归零；冷启动即故障时模型恢复后能重排。

**A5 管理面鉴权与执行面隔离**（M）
- 动作：① 启动时生成一次性管理令牌，经 DSH 设置/宿主通道交给面板（worker Session 不可读），`sameOrigin()` 之外要求 `Authorization: Bearer <token>`（`src/app/http.ts:96-100,419-482`）；② 危险路由（`POST maintenance/clean`、`PUT settings/executor|policy`、`POST tickets/:id/stop`、`POST setup/check`）要求面板生成的一次性确认 nonce；③ 评估是否把主 Session 的 shell 去掉（它只做路由与研判），或至少改为受限权限预设 + 命令允许清单；④ `docs/002-authorization.md` 写明「worker 有 shell ⇒ 管理面不是安全边界」。
- 验收：无令牌请求 403（单测）；面板流程不受影响（面板测试）；一次真实 worker 任务中访问回环管理端口被拒绝（若沙箱支持网络策略）。

### 7.2 P1

| ID | 动作 | 落点 | 验收 | 规模 |
| --- | --- | --- | --- | --- |
| B1 | DSH 版本矩阵 + 契约测试：CI 跑 0.2.2-rc.2 与 0.3.0-rc.4 两套 `typecheck + test`；`as Subagents` 改为运行时形状校验；启动日志打印 DSH 版本与探测到的 API 变体；新增 `docs/dsh-compat.md` | `dev/package.json`、`src/executor/background.ts`、`src/index.ts` | 两套矩阵全绿；启动日志含版本与变体 | M |
| B2 | 产物不入库：`git rm -r --cached lib`，`.gitignore` 加 `lib/`；发布改为 CI 构建 | 仓库根、发布脚本 | `git ls-files lib` 为空；安装脚本在缺产物时自动构建 | S |
| B3 | 测试基线：Linux CI 跑 `pnpm check`；修 5 条改名断言、2 条工具白名单断言（从 `WORK_TOOLS ∩ 夹具` 派生）、1 条平台耦合断言；平台相关用例显式 `skipIf` + 原因；新增 `docs/test-baseline.md` 分类表 | `tests/client.spec.tsx`、`panel-source.spec.tsx`、`panel-deployment.spec.tsx`、`runtime.spec.ts` | Linux CI 全绿；Windows 失败数 = 已登记 skip 数 | M |
| B4 | 触发语义列位感知：`seen` 记 `{status, at}`，卡片从非监听列再次进入监听列时产生新 Trigger（id 加进入序号）；与 PM 流程一起评审 | `src/sources/kaneo.ts:326-333`、`kaneo-trigger.ts:48` | 单测覆盖「移出再移入」产生一次新 Trigger | M |
| B5 | 交付语义：重试前先回读评论确认 marker（已有），对无幂等通道记录 `duplicateSuspected` 计数到 health；确认 `comments()` 是否有分页上限 | `src/app/outbox.ts:39-51`、`src/sources/kaneo-api.ts:233` | 模拟「发送后崩溃」重启不重复评论；health 计数可见 | S–M |
| B6 | 评估者最小权限：从 router 预设移除 shell（或改受限权限预设），主 Session 只保留 `orchestrator_*` 工具 + 只读 web | `cordis.patch.yml:144-224`、`src/app/sessions.ts:306-310` | 主 Session 全部路由用例通过；预设中无 shell | S–M |

### 7.3 P2

| ID | 动作 | 落点 | 验收 | 规模 |
| --- | --- | --- | --- | --- |
| C1 | 档案原子写（临时文件 + rename）；发布前用载体 sha 校验版本，冲突则 bump；工单钉住 `dutySha`，`orchestrator_read duty` 返回 `pinned` 与 `current` 并标注差异 | `src/app/narrative.ts:152-161`、`src/app/charter.ts:217-273`、`src/app/runtime.ts:155-167` | 并发发布用例；工单读到旧版职责时给出提示 | M |
| C2 | 漏单审计：健康项增加「监听列中超过 N 分钟未见过的卡」计数；`pollSeconds` 建议小于外部自动化窗口并写进文档 | `src/sources/kaneo.ts:304-358` | 人为在监听列建卡并停轮询 → health 报 warning | S |
| C3 | 复杂度拆分：`locales.ts` 按域拆、`executor/dsh.ts` 拆为 launch/slots/report、`migration.ts` 按 schema 版本拆、`Runtime` 抽 `assemble()` | 对应文件 | 单文件 ≤ 400 行（生成物除外），测试不变 | L |
| C4 | 清理中心审计：写 KV 审计（who/when/ids/bytes）；拒绝清理仍被开放工单引用的 Session；UI 显示 dry-run 差异 | `src/app/http.ts:436-465`、`src/app/maintenance.ts` | 审计记录可查；被引用 Session 拒绝 | S–M |
| C5 | 交接文档：顶部改为单一「当前状态」段（机器生成），历史段落标为归档；新增 `scripts/status.mjs` 输出 `STATUS.md`（commit、DSH 版本、node、测试计数、线上 health 快照、配置摘要） | `HANDOFF.md`、`scripts/status.mjs` | `node scripts/status.mjs` 可重生成；文档不再自相矛盾 | S |

### 7.4 建议顺序

1. **本周**：A1（凭据）、A2 配置部分（监听列）、C5（文档状态段）。
2. **两周内**：A2 代码护栏、A3、A4、B3（先让基线可信）。
3. **一个月内**：A5、B1、B2、B4、B6。
4. **其后**：B5、C1–C4。

---

## 8. 附录

### A. 本次核验命令与结果

| 命令 | 结果 |
| --- | --- |
| `git status --short --branch` / `git log -7 --oneline` | `main...origin/main` 干净；HEAD `9a506ac` |
| `node -v` / `pnpm -v` / `dsh --version` | v26.15.0 / 11.7.0 / 0.3.0-rc.4 |
| `pnpm typecheck` | 退出码 0 |
| `pnpm test --reporter=dot` | 82 文件 68/14；1416 项 1354/62；16 个未处理错误；392 s |
| `pnpm exec vitest run tests/runtime.spec.ts -t "gives a subagent of a worker only the worker's work tools"` | 单独重跑仍失败（陈旧断言，非串扰） |
| `git ls-files -- '.dsh/skills/kaneo-mcp/.key' '…/token.json' 'lib/index.js'` | 三者均被跟踪 |
| `git log --diff-filter=A -- <两个凭据路径>` | `1626c92`（2026-11-03） |
| 只读 `GET /orchestrator/api/state`、`/settings`、`/capabilities`（无凭据） | 200；数据见 §3.1 |

### B. 未验证事项

- 两个凭据文件的内容与有效性（未读取）。
- ntfy → 入库卡 → Trigger 的实际触发（未发消息、未建卡）。
- 线上当期宪章是否允许 PM 执行 `*`（未读取 Gitea 宪章）。
- 多 Host 真并发（未起第二个 profile）。
- worker 沙箱是否允许访问回环管理端口。
- DSH 0.3 中放行匿名回环请求的授权监听器是谁。
- `KaneoClient.comments()` 是否分页（影响 marker 去重的可靠性）。
- `pnpm build`（避免覆盖入库产物）、部署、故事脚本。

### C. 阅读指引

- 想先看「它怎么被用」：`STORY.md`、`SOP.md`。
- 想看设计与决策：`TDD/001`–`TDD/016`、`docs/001`–`docs/007`。
- 想看本次结论的落点：§5 问题、§7 可执行项。
