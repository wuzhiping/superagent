# SuperAgent 长期改进路线图

按验收证据推进，不按日期承诺。每阶段先在本地或隔离环境验证；生产配置、凭据轮换、部署和扩容由所有者另行批准。

## 基线与证据

| 项目 | 已确认 | 未确认 |
| --- | --- | --- |
| 凭据 | Git 基线 `69ef14a` 跟踪两个疑似凭据路径。 | 未读内容，未验证有效性或撤销状态。 |
| 入库 | 源码先在 `to-do` 创建未指派卡，再贴来源标签；单靠标签不能挡住这个窗口。`requiredLabels` 按完整标签名匹配。 | 旧线上 `watchColumns=to-do`、`ingestEvents=true` 仅是历史快照；未重验。 |
| 恢复 | 合成事件接真实追踪器和看门狗：先成功再失败误重排 1 次，冷启动先失败再成功漏重排。 | 不是生产事件；没有验证长故障、重启或无消息唤醒情形。 |
| 测试和运行时 | 设计场景矩阵见 `TEST-REPORT.md`：80/83 个测试文件，五组＋补跑 1344 项中 1336 通过、0 失败、8 跳过；`runtime` 长 timeout 93/93 通过，`environment` 10 通过/0 失败/3 跳过，`service-script` 15 项跳过；83 档分组合计 1439 通过/0 失败/26 跳过。开发依赖与运行版本不是同一套；仓库带构建产物。 | 仍缺非 WSL Linux runner；`store` 的 POSIX 权限、`environment` 的 3 项 POSIX shim 执行与 `service-script` 的 15 项未解；Windows 依需求停用 Feishu event consumer。 |
| 管理面和并发 | 本地去重不构成跨 Host 排他；同一张卡只有分别满足两台准入时才可能双跑。Gitea 当前启动路径只检查宪章。 | 旧管理 API 观测不是当前鉴权结论；未做真双 Host 验证，未测线上发现时延。 |

## 阶段与退出门槛

| 阶段 | 主责角色 | 交付与放行证据 | 暂停或回滚 |
| --- | --- | --- | --- |
| 0 · 安全止损 | 凭据所有者、维护者 | 所有者轮换或撤销疑似凭据，验证旧凭据已失效、新凭据可用；另审跟踪清理、历史范围、分支保护和预防性扫描。 | 无撤销证据不放行；不恢复已暴露的旧凭据。 |
| 1 · 入库隔离与恢复时序 | 维护者、QA | 本地回归覆盖未贴标、未指派、指派移列后只触发一次、关闭入库时旧行为；覆盖先成功后失败不重排、故障后成功只扫描一次。隔离看板验证从入库到工单，并对比迁移前后的积压。 | 发生误接单或正常接单停滞先暂停新接单。恢复旧包前须保持看板入库列与监听列分离。 |
| 2 · 可重放恢复与发布契约 | 维护者、QA | 为 relay 定义原始 ID、可持久化的重试预算、退避及耗尽告警；覆盖冷启动、无消息、重启和写入边界。为实际报出 429 的调用记录来源、尝试次数与下一次可尝试时间。建立受支持运行时的 CI 矩阵，在隔离工作树构建并验证发布产物，给全量失败分类。 | 不启用无界重试；状态格式不兼容则停止升级，按备份恢复。 |
| 3 · 执行隔离与单 Host 试点 | 部署、权限管理员、项目负责人 | 在隔离环境验证管理角色权限、执行预设不能访问管理操作、入库和回写失败能定位。试点记录卡片到接单时延、积压、误接单、重复执行与恢复次数；用实测建立目标。 | 未知访问、重复副作用或积压不可解释时停止放量，保留日志和状态快照。 |
| 4 · 按需扩容与可用性 | 项目负责人、架构与运维 | 先用负载和停机数据证明单 Host 不足；不同账号按指派路由不是共享账号高可用。若确需共享所有权，先验证原子认领、失效接管、旧执行者隔离和幂等副作用；隔离并发测试覆盖同卡、超时接管与分区。 | 缺少原子认领证据或发生双写时保持单一执行所有者，不用标签加回读承诺排他。 |

## 第一阶段迁移和验证边界

- 开启事件入库时，先确认看板有独立执行列（例如 `ready`），再把 `watchColumns` 从 `to-do` 迁到该列。先盘点积压、去重状态和首轮 `bootstrap` 行为；不要清空去重，也不要用 `requiredLabels=duty:` 代替迁移。`ingestEvents=false` 会改变事件来源行为，不是默认迁移方法。
- 迁移验收至少记录：新入库卡留在 `to-do` 时没有新请求，未指派不消耗去重，指派并移到执行列后只出现一次请求，原有人工作业仍可接单。隔离并发与真实看板测试不由合成测试代替。
- 第一阶段只处理本进程观测到的故障与恢复，不声称解决 relay 持久化、退避或自动唤醒，也不批量重放历史不可用决定。
- 启用入库时，`to-do` 不接单；若有人在贴来源标签前已将卡移出该列，标签保护不能识别它。隔离环境验收须包含建卡、贴标、指派、移列的实际顺序。
- 自动恢复只在主 Session 观测到 `error` 后又 `completed` 时执行。每次恢复最多检查最近 200 条 `unavailable`，并只重排窗口内、当前未处理的超时决定。时间相关性不证明故障原因；恢复后才到期、未扫描就发生新故障、重启前的候选，仍由人工核查。

## 第二阶段已落地：Kanban 请求退避

- 429 支持 `Retry-After` 秒数和 HTTP 日期；未提供时优先使用有效的限流重置时间，否则使用带抖动的指数退避。单次调用最多发送 6 次；若服务要求等待超过 90 秒，直接返回错误，不缩短等待。同一客户端在预算耗尽后仍保留冷却期限。
- 普通 4xx 不重试。网络或 5xx 故障只对读请求自动重试；结果不明的写入交给上层核对，不能把传输失败当作未写入。调用方可取消等待。本次没有连接线上服务，不能据此归因用户遇到的 429。
- 冷却不跨客户端实例、进程或 Host；轮询复用自己的实例，回写、上下文读取和部分入库路径使用其他实例。轮询现在累计连续失败，成功后重置；停用来源或更换 API key 时也重新计数。隔离环境仍须确认共享配额、持续限流的告警和恢复行为。

### 第二阶段剩余：区分三层重试

1. **模型调用**：读取运行时的模型重试和退出事件，不叠加第二个模型请求循环；不把配额耗尽与 HTTP 限流混为一谈。
2. **首次投递**：复用现有持久化 Effects 机制；先确认其幂等标识和失败分类。
3. **投递后未处理**：当前 watchdog 直接重投，派生 ID 又变成新的计数键。后续须让原始 relay ID 贯穿尝试，记录可恢复的到期时间、终止原因和尝试序号；用故障注入验证记录前后崩溃不会跳过预算或重复产生业务副作用。状态与已知消息无法对账时，转人工，不猜测是否应重投。

#### 重投契约（存储已验证，真实投递未接入）

- **身份**：持久层按 `(sessionId, producerRequestId)` 记预算。首次投递保留原请求 ID；每次允许的重投用单独的、与原始 ID 及序号一一对应的投递 ID。同一次投递的传输重试必须复用 ID；不从旧 ID 的 `#` 后缀推断身份，不改写旧历史。
- **写入顺序**：先在 SQLite 原子记录尝试序号、投递 ID、到期时间、状态，再调用 Session 投递；跨 SQLite 和 Session 日志不假定原子性。到期前不发送；预算耗尽后保留可查询的终止原因，不再自动唤醒。不叠加模型请求循环。
- **重启对账**：目标 Session 已有该投递 ID 时不重复发送；存在未完成预约且不能确定是否已投递或执行时，保留记录并告警。当前本机 DSH `0.4.0-rc.2` 的 `agent/inbox/claimed` 是即时事件；若拟议步骤被拒，已领取消息可能不写入 `user/message`。因此日志未命中或没有 `assistant/message` 都不足以证明重播安全。对有副作用的请求，只在有可靠的未执行证据或业务幂等保障时自动重投。
- **生产者边界**：目前追踪范围包括正式 relay（跟进、worker 报告和待人工答复）、以及绕过 relay 队列直接投递的评估候选。生产者 ID 可去重同次投递，但不能证明下游动作幂等。默认不扩大这些路径的自动重投；先用不带业务副作用的合成生产者验收，再逐个审查真实生产者。
- **验收夹具**：连续失败贯穿同一预算；在预约前、预约后但调用前、Session 接收后但 SQLite 未确认、回读失败四处注入中断；另测已领取但未写入消息历史、耗尽、旧 ID 兼容和无消息启动。
- **本地存储**：独立组件在首次排程时固定尝试上限和退避配置，用条件更新原子预约。重复排程不能提前到期或刷新预算；只有在确认原投递进程不再运行时才能对账遗留预约。组件不启动定时器、不发消息、不改变部署数据库的初始化路径。
- **评估候选**：卡片生成后和同步写入收件箱前核对评估 ID。过期候选不入队，真正的传输错误仍由 Effects 处理。该保护不撤回已入队消息，也不保证旧候选重放安全：裁决工具入口只给出 Trigger ID，可能读到新一代评估。

## 本轮本地验收记录

- 修复前：在 Kanban 与 watchdog 两个测试文件中，新增用例有 3 项失败、其余 41 项通过。失败覆盖未贴标入库卡消耗去重、两种相反的故障恢复顺序。
- 修复后：watchdog、Kanban、职责和策略四文件合计 396 项通过；独立的运行时 relay 重投集成用例 1 项通过（同文件其余 91 项未执行）。新增轮询测试先复现未告警，再验证两次合成 429 告警、成功恢复、下一次孤立失败不告警。请求层的合成 429 验证了等待指示、抖动、次数上限和取消，不构成线上可用性证明。
- 评估、Effects、投递、看门狗和 SQLite 预算五个文件合计 61 项通过；另有 3 项候选与旧 relay 运行时集成通过。两项过期候选用例先复现再通过。SQLite 预算直接覆盖重启、旧回执隔离、预算耗尽、配置不被覆盖、退避封顶和两个连接不能重复预约。
- Windows、Node `26.15.0` 的初次广测（排除 POSIX 服务脚本，仅用本地数据）记录 1348 项通过、52 项失败，另有 3 个工作进程启动超时。初次基线也复现了缺依赖、部分 POSIX 夹具失败和 `localStorage` 问题，但基线输入不完整且并发时序不同，不能比较失败总数。已补齐一处类注释和两条架构索引，定向复跑通过；全量未验收。
- 从 `b8ff221` 补齐文档、其受 Git 追踪的链接目标及章程模板。未改动的 LF 基线在 Windows、Node `24.8.0` 上通过文件和模板共 12 项。原架构索引测试只按 LF 拆行，在 CRLF 实件上误报两张表缺失；改为同时接受两种行尾，隔离 CRLF 验证 6 项通过。目前仍无法解析 `@deepseek-ai/dsh-http-proxy` 和 `@deepseek-ai/cordis-plugin-include`，POSIX 夹具也尚未在可比环境复验。
- Node `26.15.0` 原有 9 个视角测试在读取 Node 的 `localStorage` 时失败。面板夹具改用 Vitest 的实际 jsdom 存储，并新增重新挂载后仍保留视角的检查；Node 24 和 26 视角套件均通过 10 项。Node 26 面板全组初跑 119/123；余下 4 项是基线已有的旧中文产品名断言。仅更新这两个受影响套件的断言后，完整复跑 22/22；加上未再改动的 11 个套件，分两次覆盖全部 123 项面板测试。不改变生产界面或打包产物。
- Windows、Node `26.15.0` 在工作树与 `b8ff221` 隔离基线均复现侧栏中文词条误比英文，以及命令测试的两处平台偏差：`sh` 报数字退出码、`sleep` 启动失败。客户端测试改为从已注册的词典验证中英文；命令测试改用 Node 子进程实测退出和取消，合成 POSIX 信号验证错误格式，且只输出与断言有关的合成环境变量。两个完整套件在 Node `24.8.0` 和 `26.15.0` 各通过 26 项；不改变生产界面、命令执行器或打包产物，也不构成 POSIX 服务脚本验收。
- Windows、Node `26.15.0` 的部署套件在工作树与 `b8ff221` 隔离基线均为 2 项通过、3 项失败：固定的 PATH 分隔符导致找不到假 CLI，按绝对路径找到的 POSIX 脚本也无法启动。夹具保留真实文件查找、目录别名及 worker shim 排除，按完整参数模拟 GitHub 和飞书命令应答。修正后 Node `24.8.0` 和 `26.15.0` 均通过 5 项；不改变部署逻辑，不证明目标 Host 可启动真实 CLI 或通过鉴权。
- DSH `0.4.0-rc.2` 将模型目录移到 `modelController.catalog()`。模拟新版 Host 先复现设置请求的同一条 HTTP 500；修复后三处入口共用适配器，仅在新版接口缺失时回退到旧接口。两代宿主的 HTTP 与资源读取、分页、工作会话权限及文档和注释检查定向合计 11 项通过。未修改默认模型，也未请求真实供应商。
- 隔离目录构建了服务端、浏览器和类型文件，再离线打包。包含模型目录修复的 `dsh-superagent@0.1.1` 包为 439188 字节、54 个文件，15 项清单目标（含类型、安装器、补丁和 locale 通配符）通过检查；该构建步骤未改工作树的既有构建产物，也未安装或启动 Host。独立预算组件未接入实际投递或打包入口。
- `pnpm typecheck` 与 `git diff --check` 均通过；Git 仅提示工作树换行转换。
- Kaneo 策略页原先把保留的 `to-do` 显示为执行列。4 个新增用例中，混合列和仅入库列先复现错误。修复后，策略页与轮询使用同一个执行列判定；关闭入库仍可监听 `to-do`，原有健康警示和已存策略不变。Kaneo、策略页和来源页共 70 项本地测试通过。此修复未部署。
- 包含策略修复的离线候选同为 `dsh-superagent@0.1.1`，但不是已部署的构建：438372 字节、53 个文件，SHA-256 `66C7B250E3C95C27CB147E2ECFA64479273884E52EB5D60AB3D8D98860781A17`。解包后通过 15 项清单目标、JavaScript 语法、7 个服务端入口导入及 4 项 Kaneo 执行列检查。导入复用本机已有依赖，不调用插件的 `apply`；未安装、未启动 Host，也未验证浏览器。已链接构建的 29 个文件哈希均未变。

### 跨平台回归交接

- 本机服务脚本和对应测试与 `b8ff221` 无差异；Git Bash 仍使用 Windows Node，本机也没有可用的本地 Linux 容器引擎。服务脚本套件依赖 Python 3 的 `fcntl` 和 POSIX 进程信号，该轮未执行、后续在 Windows 明确 skip（15 项，见下节）；不使用 WSL。
- 先在获准的非 WSL Linux runner 上准备两个完整的隔离工作树（基线 `b8ff221` 和待验候选源码），记录 OS、Node、pnpm、Python 3、依赖来源及两份源码标识。此前锁文件只有两个 peer 声明；本轮已将 `@deepseek-ai/cordis-plugin-include@1.0.10-alpha.1` 与 `@deepseek-ai/dsh-http-proxy@0.2.1-alpha.2` 加入 `dev/package.json`、更新锁档并安装。`tests/bundle-patch.spec.ts` 2/2 通过（修正 S3 行与主 Session web/todo 的过时断言）；`tests/environment.spec.ts` 修正 git origin Windows 路径引号与 PATH `delimiter` 期待后为 10 通过/0 失败；3 项需要实际 POSIX shell 执行无扩展名 shim 的测试在 Windows 明确 skip，仍需非 WSL Linux runner。
- 旧版测试曾用本机 DSH 0.4 的 `cordis-plugin-include@1.3.0`／`dsh-http-proxy@0.4.0-rc.2` 临时替代并失败；该历史结果说明不能用较新包替代锁定版本，现已改用上一条锁定版本。`tests/runtime.spec.ts` 修正过时平台期待后（24 项 `WORK_TOOLS`、主 Session `pwsh`/`bash`、gitconfig 引号、PATH `delimiter`），先由 82 通过/11 失败改善为 91 通过/2 失败；进一步发现单测继承测试 Host 的 `DSH_HOME`，使 `storedConnections.warm` 读取操作者真实 `.credentials.yaml` 并逐服务尝试 storage 网络（每服务最长 8 秒），造成 beforeEach 偶发 timeout 与级联重复注册。加入 `tests/setup.ts` 凭据隔离后，在 30 秒测试／40 秒 hook timeout 下完整执行为 **93/93 通过**，不再读取真实凭据或发起 storage 请求；跨环境验收仍需非 WSL Linux runner。
- 在两份工作树以同一工具链先运行 `pnpm --dir dev run test tests/service-script.spec.ts tests/bundle-patch.spec.ts`，再运行 `pnpm test`。只使用测试夹具，不挂载实机配置、状态或凭据，不直接调用服务管理脚本。保存失败用例名、错误和启动超时；只有输入与环境可比，才能区分环境问题、基线已有失败和候选新增回归。

## 实际 Web Host 的运行验证

- 在当前 DSH `0.4.0-rc.2` 的 `127.0.0.1:3080` Host（Pid 121048）上直接验证已链接的 `dsh-superagent@0.1.1` 构建；29 个 `lib` 文件的 SHA-256 与保存的部署清单一致。此前整目录换装与热重载测试保留原目录作回滚；含 Kaneo 策略显示修复的离线候选当时尚未部署（后续热重载见下）。
- 同一 Host 的 15 个本机管理 GET API 均返回 HTTP 200：状态、能力、总览、叙述、项目归档、来源、设置、线程、决策、工单、清理、策略历史、模型目录、提示词与搜索。状态为运行就绪、未暂停，主会话空闲，运行和排队均为 0；模型目录返回 1 组、5 个模型且无失败项。
- 补验来源读取 API：`projects` 返回 2 个工作区与 3 个项目，`duties` 返回 10 个职责与 10 个文件（folder 模式），`kaneo-users` 返回 6 名成员；均 HTTP 200。只记录数量，不记录身份；未修改看板、仓库或来源配置。
- 验证开始时，编队页与 `narrative` 的看板列是 `to-do` 10、`in-progress` 1、`in-review` 0、`done` 35、`qa-驗收` 0，没有独立的 `ready` 列；因此要先建立独立执行列再迁移 `watchColumns`，不能只改字符串或关闭入库。
- 在单独的 Chrome 窗口直接打开该 Host 的「自主进化」面板：总览、编队、来源、触发、评估、执行、清理、设置八个页签均完成渲染；评估与执行的模型下拉显示目录值，提示词和部署子页可读；清理页加载后显示已结束职责 0。来源页显示 Gitea、ntfy、S3 运行中；当时 Kanban 报 `to-do` 同时用于入库和执行监听的配置冲突，总览因此有 1 个问题。本次只读验证未保存设置、改动来源、派工、发消息或调用模型供应商。
- 上述第一批验证覆盖完整面板和已部署构建的读取路径，不等同于从新请求到派工、执行与回写的端到端；端到端结果见下节。Kaneo 迁移前先按第一阶段清单盘点积压，并确认首次扫描的 `bootstrap` 模式；不要仅为清除警示而停用入库或清除去重状态。放行仍由凭据所有者处理阶段 0，再由部署负责人确认隔离验收、迁移和回滚条件。

### 3080 测试环境端到端实测（2026-12-30）

- 用户确认该 Host 的 `dsh-superagent` 配置为测试环境并授权自主决策。经 Kaneo Workflow API 在 `Superagent` 项目建立 `Ready` 列（slug `ready`），再经插件设置 API 将 Kaneo 来源 `watchColumns` 从 `to-do` 迁到 `ready`（配置 revision 83），保留 `ingestEvents=true`、`bootstrap=skip`、`claimColumn=in-progress`、`doneColumn=done`。下一次轮询后来源健康为 `ready`，报告 `0 new tasks from ready`。
- 测试卡 #61 指派给原始允许名单中的 PM 岗位，实际研判以 explicit 强度拒绝（`pmExecutionNotAllowed`：卡片挂在 PM 岗位、宪章未声明 PM 可执行 worker 职责），未建工单，保护生效。确认 actor 取 `assigneeId` 后，测试政策把两个 worker 岗位加入允许名单（保留原政策快照，政策 revision 6，未改章程）；最终允许名单为 PM 与两个 worker。
- 测试卡 #62 指派给允许名单中的前端 worker，在 `to-do` 创建后移入 `ready`。实际链路：轮询接收 1 个新任务 → Trigger → 研判 accept（`explicitRouted`）→ 工单 `e3713a5d…` → Worker assignment 于 03:43:57Z 启动、03:44:27Z 结束，报告 `ready` 且 summary 为 `SuperAgent E2E OK`；工单 ended/completed、未投递 0，主 Session 与执行器均空闲。Kanban 卡 #62 被移至 `done`，出现两笔留言：接受确认（03:43:50Z，在 Worker 启动前）与 Worker 最终回复（03:44:35Z），均带插件标记。
- 清理与最终状态：#61 移回 `to-do`，`ready` 为 0，保留已完成的 #62 在 `done` 作为测试证据。最终看板计数 `to-do` 11、`in-progress` 1、`in-review` 0、`done` 36、`qa-驗收` 0、`ready` 0；来源健康 `ready`、总览 problems 0。Worker 未修改代码、提交或其他外部资源；本轮配置和看板改动仅限上述测试项目、来源和政策。离线候选随后热重载部署（见下节），凭据处置与真实重投边界不变。

### 离线候选热重载与回滚

- E2E 完成后，将已验证的离线候选 `lib` 整目录替换当前链接构建；部署前核对现有 29 个文件与保存的部署清单一致，并把原目录及 `before.sha256.txt`／`after.sha256.txt` 留在暂存回滚目录 `C:\Users\shawoo\AppData\Local\Temp\superagent-live-candidate-bafa1de3a2fe461b91b5a2c80340381b\previous-lib`。换装后 29 个文件的哈希全部匹配候选目录。
- 通过 `plugin_manager set_bundle(target=dsh-superagent, enabled=true)` 触发 profile 重新组合，结果为 `application=applied`、`changed=false`；3080 Host 的 Pid 121048 未重启。随后设置 API 的来源文案已从“监听列”变为“执行列”，`policyRows=["ready"]`，runtime 与 Kaneo 健康均回到 `ready`，执行器负载 0、总览 problems 0，确认运行中的进程实际载入了候选代码，而不只是磁盘替换。
- 候选差异（Kaneo 保留列从策略可执行列中排除）已有 4 个本地测试与离线解包检查；上面的 E2E 是在换装前的已部署构建上完成，候选热重载后只核验了已加载文案、策略输出与健康状态。回滚只需把备份目录还原到链接 `lib` 后再调用一次相同的 `set_bundle` 重组，不改 SQLite；原政策快照也已保留供回退允许名单。

### 候选热重载后的复测与权限发现

- 热重载后新建测试卡 #63，指派允许名单中的后端 worker 并移入 `ready`。实际完成轮询 → Trigger → 研判 accept（`explicitRouted`）→ 工单 `360881739445…`；但 Worker 读取卡片状态更新输入后运行数分钟，未产生最终回报。我通过 `POST tickets/:id/stop` 停止工单（Stage ended、summary 空），并把 #63 移回 `to-do`；卡片只留下 Host 的接受确认留言，没有 Worker 最终回复。
- 审计 Worker Session 日志与工具：25 次 `cua_run_code` 调用中未见写文件、提交或 Kanban 写请求；读取了仓库、profile、state 与 `D:\Refine\Books\ntop\AI\dsh\.credentials.yaml`，并由该凭据中的遮蔽值向 BDD storage 的 Kaneo 端点发 POST 换取 API 金钥，之后对 Kaneo 只做 GET。`.credentials.yaml` 的修改时间仍为 2026-12-27，未变；未见外传或凭据落盘新副本。
- 这暴露了权限边界：即使测试卡明确要求只回覆一行，Worker 仍可读取 Host 凭据文件并调用凭据交换端点。提示词不是安全边界；在凭据所有者评估轮换或收窄 Worker 权限前，不继续扩大 worker 实测。候选在 Stop 前未完成；成功的 #62 E2E 在换装前的已部署构建上完成，凭据处置与 Worker 最小权限仍是放行人工门禁。

### Worker 程序工具 guard 硬化与新候选

- 根因不只提示词：CUA 提供者在每个 Agent 的私有 scope 动态注册 `cua_run_code`，这些注册在本机 scope 的 `cua`/`cua_run_code` 与 PTC `run_code` 虽不在 `WORK_TOOLS`，却不受 `tools.restrict()` 遮罩。于是在 `workOnly()` 的执行 guard 中，对 live ticket 明确拒绝这三个程序工具；保留 `read`/`bash`/`pwsh` 等工作工具与 `orchestrator_*`、subagent 工具，ticket ended 时仍拒绝全部，并让 worker subagent 共用同一 guard。
- 新增自包含 runtime 测试 `denies an Executor Session the profile's dynamic program tools...`，断言三个程序工具被拒、工作及 orchestration 工具允许、worker 与 subagent 的 ended 行为不变；定向运行该测试 1 项通过，`pnpm typecheck` 通过。当时完整 `tests/runtime.spec.ts` 为 82 通过、11 失败（Windows 平台/顺序期待、hook timeout、重复 Source kind 及 subagent allowlist 过时期待）；新增 guard 测试通过，后续已修正过时期待，见下节。
- 在隔离目录重建含 guard 的新离线候选：53 文件、438557 bytes、SHA-256 `5FDE12C75ACD1B308A2FD4B2ED5642568806AF8B7F60D2AD994E87BDBD438BD0`；解包后语法与七个入口导入通过，并确认构建含 guard 文案。将当前候选 `lib`（29 文件）备份至 `C:\Users\shawoo\AppData\Local\Temp\superagent-guard-live-a4159bc16b39417f8eb411b4387ca7b0\previous-lib` 后整目录换装新候选；`set_bundle` 热重载返回 applied、changed=false，3080 Pid 121048 未重启，runtime/Kaneo 均 ready、load 0、总览无问题。
- 此 guard 只阻止 CUA/PTC 动态程序入口，不阻止 Worker 以 `read`、`pwsh`/`bash` 读取凭据文件，也没有改变 `danger-full-access` 权限设置；Worker 凭据隔离与轮换仍需要凭据所有者手工处置。未再触发 worker 试验来验证运行中 guard 拒绝（按权限边界停止扩测），新候选上的 guard 行为由本地测试与构建检查覆盖。
- 进一步确认 DSH sandbox 语义：`read-only`／`workspace-write` 只限制文件写入，Windows ACL runner 明确允许未受限读取；把 Worker 从 `danger-full-access` 降级不能阻止读取 `.credentials.yaml`，还会限制 worker 的工作目录外写入。因此没有做这个无法兑现隔离承诺的权限切换；需要独立的 OS/容器隔离，或让凭据不出现在 Worker 可见文件系统，属于人工安全设计。

### 场景测试补证与 Kanban 文案修正（2026-12-30）

- 依 `docs/001`–`docs/010` 编排五组场景并补跑遗漏套件，覆盖 80/83 个测试文件；五组＋补跑 1344 项中 1336 通过、0 失败、8 跳过（7 项 Feishu、1 项 store POSIX 权限位）。`runtime.spec.ts` 修正过时平台期待并隔离凭据后为 93/93 通过；`environment.spec.ts` 为 10 通过、0 失败、3 跳过；`service-script.spec.ts` 全档 15 项在 Windows 以 `describe.skipIf` 跳过（需 POSIX python3/tmux）。详见 `TEST-REPORT.md`。
- 单元测试凭据隔离：新增 `tests/setup.ts` 并经 `vitest.config.ts` 的 `setupFiles` 在每档测试开始把 `DSH_CREDENTIALS_PATH` 指向暂存目录中不存在的文件，`afterAll` 清理目录。`storedConnections.warm` 因而立即返回 credential failure，不读操作者真实凭据、也不向 storage host 发送 masked key。`runtime.spec.ts` 重跑 93/93 通过；另 9 个相关测试档（`model-surface`、`settings`、`health`、`tools`、`outbox`、`followups`、`queue`、`runtime-concurrency`、`bdd-storage`）共 130/130 通过。该隔离只用于单元测试，不改变 Worker 运行时凭据边界。
- `tests/environment.spec.ts` 修正 git origin 的 Windows 路径引号与 PATH `delimiter` 期待后为 10 通过/0 失败；3 项需要实际 POSIX shell 执行无扩展名 `#!/bin/sh` shim 的测试以 `it.skipIf(process.platform === 'win32')` 明确跳过，留给非 WSL POSIX runner 验收。`pnpm typecheck` 通过。
- `tests/store.spec.ts` 仅将 POSIX `0700`/`0600` 权限位案例在 Windows 跳过（该档 16 通过/1 跳过）；`tests/service-script.spec.ts` 全档以 `describe.skipIf` 在 Windows 跳过 15 项。Windows 测试不再把这两类 POSIX-only 测试计为失败，但仍保留为非 WSL Linux runner 的验收项。
- 依用户要求，`tests/sources.spec.ts` 的 Feishu event consumer 在 Windows 以 `describe.skipIf` 停用（该档 64 通过、7 跳过）；Feishu 源码与其他测试保留，`cordis.patch.yml` 原本已把 `dsh-superagent-feishu` 设为 `disabled: true`。不把停用测试计为通过，仍保留非 Windows POSIX 复验条件。
- CUA/Chrome 完整业务流程脚本确认 #62 详情正确，但发现 Kanban `addressed: 'direct'` 被显示为「私聊」。修正为只有 `mandate.actor.source === 'kaneo'` 使用新 key `addressed.kanbanDirect`（「直接请求／Direct request」）；Feishu direct 保留「私聊／Direct message」。新增中英文来源区分测试，`panel-execution` 与 `locales` 19 项通过，`pnpm typecheck` 通过。
- 从当前工作树在隔离目录重建 `lib`（29 个文件、1,487,656 bytes），JavaScript 语法与关键文案/guard 检查通过。将含 guard 的现有 `lib` 备份至 `C:\Users\shawoo\AppData\Local\Temp\superagent-ui-live-26b07148b35d4f2ba71db66241adda71\previous-lib` 后整目录换装；`lib/client.js` SHA-256 `D1BA41C8F32BFDADB9826FC4AAF9E2A1A7DC265E35E59795D015534D32EC6E71`、`lib/index.js` SHA-256 `618B9E6739F94719324297E9FDF2AD43D17C4FBE1ABEC3F66CFD3C88392A8A94`。`set_bundle` 返回 applied、changed=false，3080 Pid 121048 未重启，总览 problems 0、四个来源 ready。CUA 刷新 Chrome 后回到 DSH 首页，再从侧栏重开「自主进化」；#62 详情显示「点名方式：直接请求」，Chrome 保持开启，未按保存、派工、清理或送讯。

### 候选完整端到端复验 #64（2026-12-30）

- 用户要求以 CUA 完整走一遍任务发起到完成。Kaneo 新分页显示登录页，未输入凭证；测试卡用测试环境 Kaneo REST 在 `Superagent` 项目建立并指派 `解雨心`，CUA 在 Chrome 的「自主进化」面板逐段观察；Kanban 状态与留言用 REST 读回。
- 测试卡 #64 `vaha4wccuokd04w4n6l6xuhi`（`SuperAgent CUA 完整流程自测 2026-12-30T06:11:38Z`）先建于 `to-do`，再移至 `ready`；只要求 Worker 在 Kanban 留言一行 `SuperAgent CUA E2E OK`，禁止改程式、建 PR/Issue 或写其他外部系统。
- 06:13:10Z 评估接受并建立工单 `818c0f1ce55c0d7d2dcd89115a69683b`，06:13:16Z 指派启动；06:14:02Z Kanban 卡 `ready → in-progress`，06:14:04Z 送達、06:14:06Z 读取。06:15:26Z Worker report `ready`、summary `SuperAgent CUA E2E OK`，工单 `ended/completed`、未投递 0；Kanban 卡随后 `done`，两笔留言（06:13:10Z、06:15:35Z）均含该行与 `dsh-superagent` 标记。
- CUA 全程确认：基线总览到达 4/已评估 4/接单或续做 2、执行中 0/1；评估页 #64 显示「接单／名單裡的人明確請求」；执行页先显示执行中 1/1、排队 0；工单详情为明确授权、Kanban 前端岗位（ux-fdep）、岗位 ux-fdep、宪章 v14、点名方式「直接请求」、策略版本 `5cc8f4b1`、订阅线程 1，最终显示「已完成」「工单已结束」与已送达输入 1（`ready → in-progress`）；结束页显示「已完成」。最终总览到达 6/已评估 5/接单或续做 3、执行中 0/1、排队 0、在飞职责 0、异常 0（1 个宪章过期），Host Pid 121048、problems 0。
- 本次只建立并执行这一张 #64 测试卡，工作树无新增变更；Worker 权限与真实重投设置未变。该 E2E 验证的是流程闭环，不构成 Worker 凭据隔离或生产放行；未进行 Worker 全量工具日志审计。
- 本次流程已整理为可复用 skill `sa-tdd-rpa`（`.dsh/skills/sa-tdd-rpa/SKILL.md`）；v0.2.0 起每次测试强制在 `tdd-rpa/<UTC 时间戳>_<卡号>/` 留下逐步 CUA Chrome 截图（时间戳文件名）、`evidence.json` 与 `index.html` 图文报告，规范与 HTML 模板见 `tdd-rpa/README.md` 与 `tdd-rpa/_template/index.html`。#64 早于该规则，已在 skill 的 `references/runs.md` 如实标注，不补造截图。

### 第二次完整 E2E #65 与 sa-tdd-rpa v0.3.0（2026-12-30）

- 用户要求再用 `sa-tdd-rpa` 完成一次完整业务场景并给出改进意见；run `20261230T063008Z_65`，HEAD `140ec4e`。Kaneo UI 建卡当下为登录页（未输入凭证，操作以 REST），登录后 CUA 另拍到 Done 栏。
- 测试卡 #65 `bgsleztf81pbp9zn18meulfk` 于 06:30:35Z 建立，`to-do → ready`；ticket `d6e6de72ffa7553c3b6075c162befee4` 06:34:39.581Z accept（`explicitRouted`）、assignment startedAt 06:34:48.528Z；Kanban `ready → in-progress` 06:35:38.549Z、deliveredAt 06:35:39.702Z、readAt 06:35:43.360Z；06:36:57.253Z Worker report `ready`、summary `SuperAgent RPA E2E OK`、ticket ended/completed、未投递 0；Kanban `done`，两笔留言 06:34:39.169Z、06:38:04.850Z 均含约定字符串与 `dsh-superagent` 标记。
- 首次完整产出 `tdd-rpa/20261230T063008Z_65/`：`index.html`、`evidence.json`、`publish.json`、10 张 UTC 时间戳 CUA Chrome UI 截图（00–09）；`verify-run.mjs` 通过。CUA 确认最终总览到达 8/已评估 6/接单或续做 4、执行中 0/1、排队 0、在飞职责 0、异常 0、problems 0。
- 使用后按本次缺口升级 skill 至 **v0.3.0**：截图前验证页面内容、Chrome 背景分页切换与 `USER_ACTIVE`、Kanban 登录状态中途改变、无 BOM JSON／PowerShell ANSI 读取陷阱、`verify-run.mjs`、HTML 改进区，以及每次报告完成后同步 `admin/dsh/tdd-rpa/` 并发布 `pub_abc`；误存的登录页截图已删除并补拍。
- 同步与发布：`tdd-rpa/` 已镜像到 MinIO `admin/dsh/tdd-rpa/`；公开报告 `https://abc.feg.cn/share/s3/dsh/tdd-rpa/20261230T063008Z_65/index.html`（HTTP 200、text/html）、截图 image/png；`pub_abc` HTTP 200、ntfy id `PVZ4ZBeg5i6c`；记录在 `publish.json`。本次只执行 #65 一张卡，Worker 凭据隔离与真实重投边界未变。

### 隔离验收交接

- 启动前记录候选包 SHA-256、目标 DSH 版本、独立的绝对 `stateDir` 和测试项目。使用独立凭据配置，核对 BDD 回退不会读取生产凭据；不挂载生产状态，不启用其他生产来源。全局暂停只阻止评估、派工和外发，来源仍可记录事件，不能代替隔离。
- 按第一阶段记录测试卡的入库、贴标、指派、移列、接单与回写；保存卡片、Ticket 和回写的对应证据，不记录凭据值。出现误接单、重复接单或生产连接时，停止隔离 Host 并保留证据，不自动重放请求。
- 回滚先停止使用该状态库的进程。若新版迁移了数据库，不让旧包直接打开新版数据库；使用升级前的一致性备份，并由部署负责人对账备份之后的外部副作用。替换构建产物本身不会撤销已经发生的回写。

### 当前发布门禁与搁置事项（人工后续，2026-12-30）

| 门禁 | 已有证据 | 仍需人工或外部条件 |
| --- | --- | --- |
| 真实自动重投 | 持久化 relay budget 的本地存储与合成生产者验收通过；真实 producer 路径未接入 | 逐个真实 producer 提供可靠的未执行证据或下游幂等保障；未具备前维持关闭 |
| Worker 凭据隔离 | CUA/PTC guard 已部署；3080 候选验证通过；Windows sandbox 读取不受限 | 凭据所有者轮换或撤销暴露凭据并提供独立 OS／容器账号与文件权限；后续未经明确授权不扩大 Worker 实测 |
| 跨环境验收 | Windows 分组汇总 1439 通过/0 失败/26 跳过；`runtime` 93/93；`environment` 10/0/3；`service-script` 15 跳过 | 维护者提供非 WSL Linux runner，实际执行 store 权限位 1 项、environment POSIX shim 3 项、service-script 15 项及重新启用 Feishu 时的 7 项 consumer 测试 |
| 目标运行时完整 E2E | #64、#65 在 3080 当前候选完整通过（#65 另有 10 张 CUA 截图、evidence/HTML 与 MinIO／pub_abc 发布记录）；评估接受、Worker `ready`、summary 相符、工单 completed、未投递 0、Kanban `done` 与两笔留言 | 无额外 E2E 阻塞；正式生产放行仍受 Worker 凭据边界约束 |

### 范围调整与搁置决定（2026-12-30）

- 用户指示「目标受阻，想办法搁置或修改方向，记录变更，100% 完成任务」。本次将目标范围明确为：有证据门槛的长期路线图、仓库内可安全验证的改进、可重复的 `sa-tdd-rpa` 测试 SOP，以及 #64/#65 图文证据与发布记录（MinIO、`pub_abc`）。
- 以下事项**搁置、不计入本次完成条件**，保留上表作为人工后续记录；没有把它们标成已通过或已解决：
  1. 非 WSL Linux runner 的跨环境验收：Windows 当前分组结果为 1439 通过／0 失败／26 跳过；store 权限 1 项、environment POSIX shim 3 项、service-script 15 项、Feishu consumer 7 项待实际执行。
  2. Worker 凭据隔离与凭据轮换：Worker 仍以 `danger-full-access` 运行，Windows sandbox 不阻止读取；需凭据所有者轮换或撤销凭据并提供独立 OS／容器账号与文件权限。
  3. 真实自动重投：relay budget 的本地存储与合成验收已通过，但真实 producer 路径未接入；需逐个 producer 提供可靠的未执行证据或下游幂等保障后才启用。
- 重启条件：上述人工／外部条件具备后，另行开启后续目标或新 Timeline；在此之前不扩大 Worker 实测、不启用真实自动重投、不宣称跨环境验收或生产放行。
- 本次完成依据：路线图与证据门槛在 `ROADMAP.md`，自动化测试与 #64/#65 E2E 证据在 `TEST-REPORT.md`，可重复 SOP 与验证器在 `.dsh/skills/sa-tdd-rpa/`，图文报告与发布记录在 MinIO `admin/dsh/tdd-rpa/`（公开报告见 `https://abc.feg.cn/share/s3/dsh/tdd-rpa/20261230T063008Z_65/index.html`）。
