# 铁子日记数据库

服务启动时以 [账号和运行表](../../server/src/db.ts)、[聊天与日记表](../../server/src/journal-db.ts)、[记忆表](../../server/src/journal-memory.ts) 和 [计费表](../../server/src/billing/schema.ts) 的 DDL 建库。已有库在启动时补齐缺失列。数据库使用 Node 24 内置 SQLite，开启 WAL、外键和五秒繁忙等待。默认路径为 `server/data/tiezi.db`，可用 `DB_PATH` 覆盖。开发期版本表会启动迁移为每篇当前快照，并删除历史日记快照表。

## 账号、聊天和日记

| 表 | 主键 | 作用 |
| --- | --- | --- |
| `users` | `id` | 微信身份 `openid` 唯一，保存昵称、训练目标、引导状态和代笔风格。 |
| `chat_messages` | `id` | 按账号和上海业务日保存原始消息，含角色、文字、有序照片引用、操作号及 UTC 创建时间。 |
| `journal_media` | `ref` | 保存所属账号、会话、创建时间和私有 JPEG。未发送照片在七天后清理。 |
| `journal_drafts` | `user_id`、`thread_id` | 当前未发布草稿完整快照，含草稿修订号和其所基于的日记修订号。 |
| `journal_draft_revisions` | `user_id`、`thread_id` | 记录草稿已分配的修订号，避免删除草稿后旧写入被当作新稿。 |
| `journal_documents` | `id` | 每篇正式日记只保存一个当前 Markdown 快照、单调递增的冲突保护修订号、来源引用及可复用状态。 |
| `journal_operations` | `user_id`、`operation_id` | 按会话记录请求摘要和已提交回执。相同操作可安全重试。 |
| `journal_memories` | `id` | 用户确认的长期记忆，每条指向一条同账号用户原话。 |
| `journal_hidden_messages` | `message_id` | 对后续模型和分享禁用的消息，用户仍可回看原始聊天。 |

草稿和日记快照都含 `markdown`、可选 `title`、`sourceMessageIds` 和 `photoRefs`。正式日记更新会覆盖当前快照并递增修订号，不保存被替换的正文。删除或隐去来源时保留现有正文、清除无效引用并标记 `excluded`。修订正文后可根据新的有效来源重新使用。日记删除时级联删除当前快照，账号删除时级联删除聊天、日记、媒体、记忆和操作。

## 写入与恢复

`POST /api/journal/turn` 先判断已完成操作并重放回执；通过后做计费预检，再在事务中锁定新照片、计入当日照片用量、保存原话和操作摘要。模型在事务外工作。回合完成时核对草稿与日记修订号，并一并提交助手回复、草稿或当前正式快照、正文额度及操作回执。预检失败不扣照片、不保存原话。失败后同操作号重试不会重复计图、对话或写入。

`PUT /api/journal/draft` 保存完整草稿。`POST /api/journal/documents` 和 `PUT /api/journal/documents/:id` 覆盖当前快照。预期修订号保护并发编辑，用户历史回顾从原始聊天读取。分享接口仅为当前修订号生成图片，渲染前后都检查正文与来源状态。

## 档位和管理

| 表 | 主键 | 作用 |
| --- | --- | --- |
| `user_plans` | `user_id` | 显式设为勤练或自用，勤练可设到期时间。无记录时使用日常档。 |
| `plan_tier_limits` | `plan` | 日常和勤练的照片、正文重写、勤练每日对话次数与近 30 个上海自然日费用上限。 |
| `plan_usage` | `user_id`、`day` | 上海当日已送去识别的照片数和模型正式写入正文的次数。 |
| `trial_pack_config` | `id` | 新用户默认体验包是否自动发放，以及有效天数、识图、对话、费用上限和发放备注。已有库启动时补齐 `note`。 |
| `trial_pack_templates` | `id` | 体验包模板，含名称、备注、有效天数、识图、对话、费用上限和是否启用。已有库启动时补齐 `enabled`。 |
| `trial_packs` | `id` | 发给用户的体验包，记录来源、备注、额度、已用识图/对话/费用、发放与到期时间，以及模板快照、撤销时间和撤销原因。同一用户默认新用户包只自动发放一次。已有库启动时补齐 `template_id`、`template_name`、`revoked_at`、`revoked_reason`。已撤销的包不再参与额度扣减。 |
| `ai_turn_charges` | `id` | 每次 AI 回合的费用账本，含操作号、上海业务日、档位、体验包、pending/settled、预扣与实扣纳元、文本 token、图片张数和结果。同一用户同时最多一条 pending。近 30 天费用按上海自然日 `day` 汇总。 |
| `feedback` | `id` | 用户反馈、可选联系方式、处理状态（待处理、处理中、已解决）及备注。 |
| `ai_calls` | `id` | 铁子模型回合结果和 UTC 时间。 |
| `wx_visit_daily` | `ref_date` | 微信访问数据的按日缓存。 |
| `wx_cube_cache` | `cache_key` | 微信数据立方的其他查询缓存。 |

## 备份

照片、聊天和当前日记快照保存在同一数据库。运行中由服务端使用 Node 24 内置 `node:sqlite` 做在线热备：先写 `*.tmp`，独立只读连接执行 `PRAGMA quick_check` 必须为 `ok`，再原子重命名为 `tiezi-YYYYMMDD-HHMMSS.db`。成功后按 `DB_BACKUP_RETENTION_DAYS`（默认 14 天）清理旧文件，并始终至少保留最新 1 份。每日定时由 `DB_BACKUP_TIME` 控制，默认北京时间 03:30；开关为 `DB_BACKUP_ENABLED`，目录为 `DB_BACKUP_DIR`。手动备份使用 `npm run backup`。文件级拷贝前先停止服务并确认 WAL 检查点完成。
