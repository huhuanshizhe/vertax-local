# TEST_MATRIX.md — 后端测试矩阵（node-service）

> 目标：后端业务代码行覆盖率 **90%+**，分模块分层逼近；全仓百分比仅作趋势，不搞一刀切。
> 覆盖率基线采集于 `npx vitest run --coverage`（v8），数字随补测更新。
> 浏览器侧 Playwright e2e 独立维护，不在本矩阵；前端组件本轮不纳入。
> 测试 env：`.env.local` 由 vitest 全局 `setupFiles`（`src/common/testing/setup-env.ts`）基于 `__dirname` 固定定位仓库根加载，与启动 cwd 无关；spec 无需自行 loadEnvLocal，`hasLlmKey()/hasXxxKey` 仅做 `it.skipIf` 守门。

## 规则

1. **邻接 tests**：每个模块的测试放 `node-service/src/<module>/tests/`，命名 `*.spec.ts`（单/集成）、`*.api.spec.ts`（supertest HTTP 集成）。
2. **新增模块/入口必须**：同步建邻接 `tests/`，至少 1 个真实入口测试，并在本表登记；缺登记视为未交付。
3. **改行为同变更改测**；缺陷修复先补一个失败用例再修。
4. **少 mock、测真入口**：只 mock 贵/不稳边界（真实 LLM、外网 API、浏览器、最终发帖动作）；DB 用 `src/common/testing` 的临时 SQLite 隔离实例。
5. **本地最小证据**：宣称完成/推送前只跑与本次改动相关的 focused 用例，不默认全仓跑；全量矩阵交 CI（待建）。
6. **豁免**：真实 LLM 提示词渲染、外网抓取、浏览器自动化、最终对外发帖等不可本地复现的边界，在“缺口/豁免”列登记，不计入硬阈值。

## 模块矩阵

| 模块 | 邻接 tests | 现有覆盖（基线 Lines%） | 目标 | 缺口 / 豁免 |
|------|-----------|----------------------|------|------------|
| auth | `src/auth/tests/` | 98.5% | ≥90% | 基本达标，补边缘分支 |
| db | —（基础设施） | 94.7% | ≥90% | 迁移/路径工具，保持 |
| assistant | `src/assistant/tests/` | 100% | ≥90% | 已达标 |
| decision-center | `src/decision-center/tests/` | 72.2% → 72.4% | ≥90% | 已补 getCore/getBriefing 结构 + buildPendingActions/buildJourneyStage 条件分支 + buildMetrics 阈值文案/buildRulesBriefing highlights/recommendations 分支 |
| company-profile | `src/company-profile/tests/` | 49.0% | ≥90% | 已补 target-regions 全函数、版本管理/补丁/重置、getUpdateStatus/buildUpdateEvent/listAnalyzableDocuments、activateVersion 应用/source 分支、startUpdate 守卫(冲突/成功/入队失败)、registerCompanyProfileJobs 转发、profile-analyze 纯逻辑 + 2 LLM 真跑；company-profile-controller.spec 实例化 controller+mock service：current/bootstrap/analyzableDocuments/targetRegions 透传、update 抽 document_ids、saveVersion 整体透传、activate 传 versionId+changeNote、deleteVersion/patch/reset 透传、updateStream SSE 头+snapshot/completed/failed/超时终态（fake timers）；handleUpdateJob LLM 主流程豁免 |
| agent | `src/agent/tests/` | 37.4% | ≥85% | LLM 对话主路径；chatText/embedTexts 真跑冒烟（无 key 自动 skip，embedTexts 断言返回非零向量）；llm-mock.spec 在末端请求层（chatText/chatJsonSchema/chatWithVision/embedTexts）锁全局真跑/mock 开关：setLlmMockMode + env LLM_MOCK=1，mock 短路 HTTP 返回最小占位、无 key 可跑，关闭走真路；agent-internals.spec 补 controller.models、AgentService.normalizeMessages/deltaFromStreamItem 纯解析、buildAgentTools/getDatetimeTool/resolveInputFile 本地分支/downloadToTemp 错误分支(mock fetch)；rag-subagent.spec 用 vi.mock 拦 createChatModel 测 retrieveContext 无命中提示/命中拼接 Source·Content；deepagents 编排(streamChat/chat/createAgent)、read_image/read_video 视觉与 ffmpeg 抽帧主流程豁免 |
| common | `src/common/tests/` | 40.5% | ≥90% | 已补 ids/timeutil/json/paths/owner + errors 工厂、provider-errors 配额判定、multipart Latin-1 还原；exa-client.spec 锁公共 Exa client（exaSearchRaw：x-api-key 鉴权、POST api.exa.ai/search、超时、HTTP 非2xx抛错、无 key empty/throw、body numResults/type/useAutoprompt/maxCharacters、results 过滤）；tavily-client.spec 锁公共 Tavily client（tavilySearchRaw：Bearer 鉴权、POST api.tavily.com/search、超时、HTTP 非2xx抛错、无 key empty/throw、body max_results/search_depth、results 过滤）；radar discovery-search / growth seo-geo-pipeline / outreach candidate-intelligence·contact-search-run 的 Exa 与 Tavily 查询已统一接入两个 client（radar 私有 requestJson 已删，outreach 内 requestJson 仍供 TED/hunter.io 专用）；media-gen/file-logger 外部边界豁免 |
| growth | `src/growth/tests/` | 40.4% | ≥85% | 已补 seo-scoring/topic-cluster/buyer-personas 纯函数 + content-generate 两个 LLM 真跑；growth-service.spec 喂临时库覆盖 plan/content CRUD、saveTopics/getTopics/getSyncStatus、contentStats、seoScore、registerGrowthJobs 转发；seo-geo-exa.spec mock fetch 锁 searchExaHits 契约(无 key 空/x-api-key/numResults=8/映射/错误软降级)、mergeSerpResults 聚合去重、formatExaForLlm；LLM 真跑守门(hasLlmKey+skipIf，无 key 自动跳过)：seo-geo-live(runSeoGeoPipeline 五段)、topic-sync-live(syncTopicClusterFromKnowledge，喂 companyProfile ICP、evidence 空)、plan-generate-live(generatePlanFromSelection，companyProfile+growthTopicClusters，临时词+规划两次 LLM)、content-from-plan-live(generateContentFieldsFromPlan，companyProfile+ready contentPlans 转调五段)；growth-controller.spec 实例化 controller+mock service：plans/contents 的 limit 转 Number、planId→plan_id 映射、syncStream 转发、CRUD 透传；SSE 流式本体、Exa 真外网豁免 |
| queue | `src/queue/tests/` | 41.7% | ≥85% | jobs.service enqueue 三分支/obliterate/drain/cancelByDocumentId 两态移除/isQueueDisabled 已补（fake queue，不连 Redis）；processor 实际消费归 worker 侧 |
| kb | `src/kb/tests/` | 24.1% → service 39% | ≥90% | 已补 CRUD/分组/证据/删除清队列/组重算/源文件纯 DB + headerStatus/webImportStatus（纯读）+ web-discover 纯函数（normalizeUrl/canonicalHostname/filterUrls/extractLocTags/extractPageLinks）+ discoverPages 真跑；kb-controller.spec 实例化 controller+mock service：groupDetail/documentDetail/chunks/summary 的 id||document_id 回退、webImportStatus camel/snake/taskId 归一、deleteGroup/deleteDocument body||query 回退、search limit 转 Number、upload fixMultipartText、source resolveSourceFile 空/文件不存在→notFound 与存在时 setHeader+StreamableFile（mock node:fs）；parser 服务/handleParseJob/processDocuments/extractEvidence 长流程【豁免】 |
| radar | `src/radar/tests/` | 28.7% | ≥80% | 已补 discovery-keywords/extract 纯函数 + 2 LLM 真跑、enrichment-contacts 解析、candidate-identity 归一、serialize 映射；Exa/Tavily mock 契约+真跑守门、online 获客 mapOnlineCandidate/buildClientContext/runOnlineDiscovery（mock fetch，真跑守门）；radar-settings.spec 喂临时库覆盖 getOrCreateSettings/quotaBlocksDiscovery/quotaWorkspaceFields/licenseMonthlyLimit/patchDiscoverySettings；radar-candidate.spec 喂临时库覆盖 upsert 幂等/count/list/get/updateReview/updateFields/deleteCandidates/discovery与enrichment锁/run 记录/deductMonthlyLeads；radar-controller.spec 实例化 controller+mock service：listCandidates limit/offset clamp+tier 白名单、runDiscovery/enrich async 异常映射（RadarBusinessError→mapRadarBusinessError、普通 Error→badRequest/notFound、HttpException 透传）、batchDelete ids 回退、其余只读透传；富集抓取外网豁免 |
| outreach | `src/outreach/tests/` | 22.9% | ≥80% | 已补 outreach-json 解析、normalizeTierValue、executeOutreachPackRun 与 executeProspectDossierRun 临时库+内嵌 LLM 集成真跑、job-state 状态机(begin/complete/fail/read)、serialize 系列映射、candidate-intelligence 名称优先级/payload 解析；exa-contract.spec mock fetch 锁 candidate-intelligence Exa/Tavily 契约 + contact-search-run Exa（无 key 硬抛、循环契约、单失败跳过）；outreach-repository.spec 临时库纯DB：contact CRUD、countDedupedContacts 去重计数、getSourceCandidate、dossier/pack upsert、insertOutreachRecord、listOutreachRecords 过滤+stats、listCompaniesPendingContactSearch/listCompaniesPendingDossier 过滤、ensureCandidateImportedToProspectCompany（新建复用+回写 importedTo）；outreach-controller.spec 实例化 controller+mock service：listCompanies/records 参数 clamp 与 tier/filter 白名单校验、enrichCompany overwriteExisting 转换、三类草稿 body 字段抽取、OutreachBusinessError→mapOutreachBusinessError 抛出、只读 handler 透传；外网发送/contact-search 主流程豁免 |
| social | `src/social/tests/` | 17.5% | ≥75% | 已补 campaign-ai 3 LLM 真跑 + campaign-status 生命周期、prompt-gen 截断、封面随机纯函数；social-crud.spec 喂临时库覆盖 campaign/strategy/prompt 的 create/get/patch/delete/list 与守卫；social-generated.spec 喂临时库覆盖 listGenerated/getGenerated/patchGenerated/patchGeneratedText（空字段/类型/超长/notFound）；publish-log-store.spec 临时 DATA_DIR 覆盖路径分段(非法字符替换/空段 unknown/双下划线)、save 空参短路、save→load 往返、损坏JSON/非法status归一pending、clear 删除；social-jobs.spec 捕获 register handler 测三回调(SOCIAL_PROMPT/CONTENT/PUBLISH)缺参短路{skipped:true}与齐全转发(handlePromptJob/handleContentJob 透传 promptId、executeBrowserPublish 归一 platforms 过滤空串)；social-controller.spec 实例化+mock service/browser 测内联返回(publishTest/publishResults/aiStrategy)、badRequest 校验抛错(assetsUpload 无buffer/importLocal 空path/mediaProxy URL·protocol·fetch非ok)、字段映射(reviewStatus/review_status、scheduledAt/scheduled_at、accountGroupId/account_group_id)、retryGenerated 有promptId走regenerateContentForPrompt否则generateNow、startPublish 归一 accountGroupId/platforms、campaigns offset/limit 空串归一与Number转换、mediaProxy 成功 setHeader+StreamableFile、纯转发抽样；social-enqueue.spec 临时库造 campaign+completed prompt 测 enqueueContentForPrompt 校验短路(未就绪/不属于活动/generating/重复completed)与成功新建GC置generating·写taskId·prompt转generating、noop jobId 回滚pending并抛入队失败；成稿 LLM 生成本体、浏览器真实发布/自动化豁免 |
| schedule | `src/schedule/tests/` | 31.0% | ≥80% | 已补 scan-timing 时钟 + parseSchedulerAnchorDelayMs 锚点 env 解析；scanners-scheduler.spec 不调 onModuleInit、直接驱动 private scan，真跑 DB 开关/due 判断，mock 末端 BullMQ enqueue/license.evaluateExpiry/social 扫描，覆盖 discovery/enrichment/contact/dossier/kb 的开关关与未到期短路 + 到期入队、license 吞错、campaignStatusRefresh、social 自动生成/发布开关分支；定时器循环（setTimeout/setInterval）与任务链主体豁免 |
| app-settings | `src/app-settings/tests/` | 15.9% | ≥90% | 已补默认值/debug 开关/读写/校验，纯 DB 全覆盖 |
| license | `src/license/tests/` | 缺测 → 已建 | ≥85% | 已补 mock/upsert/激活开关/过期/清除持久化；验签在 Tauri 壳层不在此测 |
| task-settings | `src/task-settings/tests/` | 缺测 → 已建 | ≥90% | 已补 payload/patch/purge/校验 + 配额 remaining/provider/interval 写库读回 |
| system | — | 缺测 | 冒烟 | 健康面，随 api 覆盖 |

## 本地命令（node-service 目录）

```bash
# 跑单个模块/文件（本地最小证据）
npx vitest run src/kb/tests/kb-api.spec.ts
# 跑某模块全部邻接测试
npx vitest run src/kb/tests/
# 全量单测 + 覆盖率报告（仅自查/CI，不做默认门槛）
npx vitest run --coverage
```

## 公共基座

`src/common/testing/`：
- `db.ts` —— 临时隔离 SQLite + seedOwnerUser / seedTaskSettings
- `app.ts` —— `createTestApp()` 进程内 supertest 工厂（不监听端口）
- `queue.ts` / `wait.ts` —— 真实 Redis+worker 队列 e2e、终态轮询
