# 铁子日记数据库

服务启动时以 [账号和运行表](../../server/src/db.ts)、[聊天与日记表](../../server/src/journal-db.ts) 和 [记忆表](../../server/src/journal-memory.ts) 的 DDL 建库。数据库使用 Node 24 内置 SQLite，开启 WAL、外键和五秒繁忙等待。默认路径为 `server/data/tiezi.db`，可用 `DB_PATH` 覆盖。开发期版本表会启动迁移为每篇当前快照，并删除历史日记快照表。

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

`POST /api/journal/turn` 事务保存原话、照片用量和操作摘要。模型在事务外工作。回合完成时核对草稿与日记修订号，并一并提交助手回复、草稿或当前正式快照、正文额度及操作回执。失败后同操作号重试不会重复计图或写入。

`PUT /api/journal/draft` 保存完整草稿。`POST /api/journal/documents` 和 `PUT /api/journal/documents/:id` 覆盖当前快照。预期修订号保护并发编辑，用户历史回顾从原始聊天读取。分享接口仅为当前修订号生成图片，渲染前后都检查正文与来源状态。

## 档位和管理

| 表 | 主键 | 作用 |
| --- | --- | --- |
| `user_plans` | `user_id` | 显式设为勤练或自用，勤练可设到期时间。无记录时使用日常档。 |
| `plan_tier_limits` | `plan` | 日常和勤练的照片及正文重写上限。 |
| `plan_usage` | `user_id`、`day` | 上海当日已送去识别的照片数和模型正式写入正文的次数。 |
| `feedback` | `id` | 用户反馈、可选联系方式、处理状态及备注。 |
| `ai_calls` | `id` | 铁子模型回合结果和 UTC 时间。 |
| `wx_visit_daily` | `ref_date` | 微信访问数据的按日缓存。 |
| `wx_cube_cache` | `cache_key` | 微信数据立方的其他查询缓存。 |

## 备份

照片、聊天和当前日记快照保存在同一数据库。运行中使用 SQLite 一致性备份，例如官方 `sqlite3` 命令的 `.backup`。文件级拷贝前先停止服务并确认 WAL 检查点完成。
