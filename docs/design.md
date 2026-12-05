# App Manager 详细设计

自托管 NAS 软件库管理服务。扫描 Synology Drive / 飞牛同步目录，解析安装包元数据与图标，归档到统一目录结构，并提供 React Web UI 进行浏览、搜索、筛选、整理、分享与权限管理。

- 文档版本：v0.1（骨架实现阶段）
- 技术栈：Python 3.12 + FastAPI + SQLAlchemy 2 + SQLite/PostgreSQL；React 18 + TypeScript + Vite + Tailwind + shadcn/ui 风格组件
- 部署形态：单个 Docker 镜像，内置前端静态资源，支持 `linux/amd64` 与 `linux/arm64`

---

## 1. 目标与非目标

### 1.1 v1 目标

1. 用户映射一个主机目录到容器，目录内是同步的软件文件，可能存在多级子目录。
2. 在 Web 端选择 `mount_root` 本身或某个子目录作为 `source_root`：
   - `source_root == mount_root` 时，`inbox/`、`Z/`、`.appmanager/` 位于同步范围内；
   - `source_root` 为子目录时，上述受管目录位于同步范围外，但仍在同一挂载卷内。
   - 界面必须明确显示 `inbox/`、`Z/` 当前是否参与同步。
3. 自动/手动扫描 `source_root` 与 `inbox/`，解析安装包信息，建立 App / Version / Artifact 数据。
4. 浏览器端完成浏览、搜索、筛选、排序、批量操作、下载、按分片续传上传。
5. 可配置命名模板，支持原地重命名与一键整理到 `Z/`；失败可回滚、可审计。
6. 多用户（管理员/普通用户）+ 细粒度操作权限 + 应用级隐藏 ACL（默认全部可见，后端强制过滤）。
7. 分享链接（口令、有效期、下载次数限制）、回收站、官方链接监控。
8. AI 识别：兼容 OpenAI Chat Completions 与 Anthropic Messages 两种协议，密钥加密存储，支持图标视觉识别。

### 1.2 v1 非目标

- 不做在线预览/在线安装、不做多租户、不做对象存储。
- 不实现网页 HTML 抓取式版本监控（v1 只支持直链条件请求与 JSON 接口）。
- 不做多 `source_root` 并行；同一时间只允许一个活动来源。
- 不在本机执行上传的安装包（只解析元数据）。
- 不内置全文搜索引擎（v1 使用 SQL `LIKE`，预留 FTS/外部搜索扩展点）。

---

## 2. 总体架构

```
┌────────────────────────── Docker 容器（单镜像） ──────────────────────────┐
│                                                                         │
│  FastAPI (uvicorn)                                                      │
│   ├─ REST /api/*                                                        │
│   ├─ SPA 静态资源（React build，非 /api 路径回退 index.html）            │
│   ├─ 认证 / 权限依赖                                                     │
│   ├─ 任务生产者（API、APScheduler）                                      │
│   └─ Worker 线程（DB 队列，串行 claim）                                  │
│          │                                                              │
│          ├─ Scanner / Parser Registry (exe/msi/zip/7z/apk/iso/dmg/pkg)  │
│          ├─ Naming / Organizer                                          │
│          ├─ AI Client (OpenAI/Anthropic 兼容)                            │
│          └─ Link Watcher                                                │
│                                                                         │
│  SQLite (WAL) 或 PostgreSQL                                             │
└───────────────┬───────────────────────────────┬─────────────────────────┘
                │ bind mount                    │ bind mount
        /data（元数据、临时、图标）        /data/mount（用户软件目录）
                                                ├─ source_root（可选子目录）
                                                ├─ inbox/
                                                ├─ Z/
                                                └─ .appmanager/
```

### 2.1 挂载与目录约定

| 路径 | 用途 | 是否受管 |
| --- | --- | --- |
| `/data/mount` | 唯一用户挂载点 `mount_root` | 否 |
| `/data/mount/inbox` | 上传与监控下载的收件箱，参与扫描 | 是 |
| `/data/mount/Z` | 整理后的软件库 | 是 |
| `/data/mount/.appmanager` | 回收站、内部临时、日志引用 | 是，扫描时忽略 |
| `/data/db/appmanager.db` | SQLite（开发/默认） | 否，在 mount 之外 |
| `/data/tmp` | 分片上传、解析临时文件，绝不放进同步目录 | 否 |
| `/data/icons` | 提取出的图标缓存 | 否 |

受管目录始终固定在 `mount_root` 下，而不是 `source_root` 下。原因是：

1. 保证同一卷内 `rename()` 原子，移动/整理不跨设备；
2. 用户选择子目录时，`inbox/`、`Z/` 不进入该子目录的同步范围；
3. 用户选择根目录时，受管目录参与同步，UI 明确提示“回收站内文件也会同步”。

扫描角色：

- `source_root`：导入。若受管目录嵌套在其内部，必须排除 `inbox/`、`Z/`、`.appmanager/`。
- `inbox`：导入。上传与监控下载落点。
- `Z`：仅用于对账（标记缺失/修复路径），不主动导入，避免整理后的文件被再次导入。
- `.appmanager`：忽略。

### 2.2 后端分层

```
app/
├─ main.py                 # FastAPI 实例、生命周期、SPA 托管
├─ config.py               # 环境变量
├─ db.py                   # Engine/Session、SQLite WAL
├─ models.py               # SQLAlchemy 模型
├─ schemas.py              # Pydantic v2 DTO
├─ security.py             # 密码哈希、JWT、权限
├─ api/                    # 路由层，只做参数校验与编排
├─ services/
│  ├─ storage.py           # 路径安全、目录布局、同步范围判断
│  ├─ scanner.py           # 扫描、去重、入库
│  ├─ parsers/             # 解析器注册表与实现
│  ├─ naming.py            # 命名模板、清洗、预览
│  ├─ organizer.py         # 原地重命名、移动、校验、回滚
│  ├─ jobs.py              # DB 队列、入队、worker 注册
│  ├─ ai.py                # OpenAI/Anthropic 兼容客户端
│  ├─ watcher.py           # 官方链接监控
│  └─ trash.py             # 回收站
└─ worker.py               # 独立 worker 入口（可选 docker 命令）
```

服务层不依赖 FastAPI 请求对象；API 层通过 `Session` 调用服务，便于测试与后台任务复用。

---

## 3. 数据模型

使用 SQLAlchemy 2.0 声明式模型。所有时间统一 UTC 存储，前端按浏览器时区展示。`JSON` 字段在 SQLite 存 TEXT、在 PostgreSQL 存 JSONB。

### 3.1 实体关系

```
User 1─n ShareLink / UploadSession / OperationLog
Source 1─n FileImport? (artifact.source_id)
App 1─n Version 1─n Artifact
App 1─n AppTag ─ Tag
App 1─n AppVisibility ─ User
File 1─n Artifact（正常情况下 1:0..1）
Artifact n─1 LinkWatch?（监控下载产生的 artifact 记录来源）
Job 1─n OperationLog
```

### 3.2 表结构

#### users

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | int PK | |
| username | str unique | 登录名 |
| password_hash | str | bcrypt |
| role | str | `admin` / `user` |
| permissions | JSON | `{upload,edit,rename,organize,delete,manage_links,manage_users,manage_settings}`，admin 恒定全量 |
| is_active | bool | 禁用后不能登录、token 失效 |
| created_at / updated_at / last_login_at | datetime | |

#### settings

`key` 主键，`value` JSON，`updated_at`。用于 AI 配置、命名模板、整理模板、扫描间隔、回收站保留天数、分享默认值等。敏感值（API Key）以 Fernet 加密后存入。

#### sources

| 字段 | 说明 |
| --- | --- |
| id | PK |
| name | 显示名 |
| path | 相对 `mount_root` 的路径；`.` 表示根目录 |
| is_active | 是否启用；服务层保证最多一个活动来源 |
| auto_rename / auto_organize | 默认关闭，仅在高置信度解析后触发 |
| confidence_threshold | 默认 0.75 |
| category_filters | JSON 数组，为空表示全部类别 |
| last_scan_at / created_at / updated_at | |

#### files

| 字段 | 说明 |
| --- | --- |
| id | PK |
| path | 相对 `mount_root` 的唯一路径 |
| original_name | 首次发现时文件名 |
| ext / size / mtime | |
| sha256 | 可空；大文件延迟计算 |
| mime | |
| parse_status | `pending/parsed/failed/skipped` |
| parse_error | |
| metadata | 解析器原始结果 JSON |
| parsed_at / missing_at / created_at / updated_at | |
| duplicate_of_id | 内容重复时指向首个文件（可选） |

唯一约束：`path`；索引：`sha256`、`size`、`missing_at`。

#### apps

| 字段 | 说明 |
| --- | --- |
| id | PK |
| name | 应用名 |
| sort_name | 排序名（去冠词/小写） |
| developer | 开发商 |
| category | 应用业务分类（如“开发工具”），用于整理时可选顶层分组，可空 |
| description | |
| icon_path | 相对 `/data/icons` |
| latest_version_label | 冗余展示字段 |
| merged_into_id | 合并预留 |
| created_at / updated_at | |

索引：`name`、`developer`、`sort_name`。

#### versions

| 字段 | 说明 |
| --- | --- |
| id | PK |
| app_id | FK |
| label | `1.2.3` / `2024` / `未知` |
| sort_key | 可排序字符串（补零） |
| channel | `stable/beta/other` |
| is_latest | bool |
| release_date | 可空 |

唯一：(app_id, label)。

#### artifacts（操作单元）

| 字段 | 说明 |
| --- | --- |
| id | PK |
| app_id / version_id | FK，version 可空 |
| file_id | FK，可空（纯外链时为 null） |
| entry_type | `file` / `link` |
| category | `official_installer/official_portable/third_party_portable/cracked/plugin/skin/auxiliary/other` |
| platform | `windows/macos/linux/android/ios/universal`，可空 |
| arch | `x64/x86/arm64/armv7/universal`，可空 |
| item_name | 插件/皮肤/辅助的名称 |
| credit / origin / variant | 破解来源、发布渠道、变体标记 |
| version_label | 冗余（version 可空时展示） |
| note | 备注 |
| source_url | 外链或官方下载地址 |
| confidence | 0~1 |
| recognized_by | `auto/manual/ai` |
| status | `active/missing/trashed` |
| naming_dirty | 元数据修改后置 true |
| from_inbox | 是否来自收件箱 |
| source_id | 导入来源，可空 |
| display_name | 当前文件名或标题 |
| created_at / updated_at | |

索引：`app_id`、`category`、`platform`、`status`、`file_id`。同一 `file_id` 只允许一个活动 artifact。

#### tags / app_tags

`tags(id, name unique, color)`；`app_tags(app_id, tag_id)` 联合主键。

#### app_visibility

`(app_id, user_id)` 联合主键，`hidden bool`。默认无记录即可见；后端列表/详情统一过滤。管理员不受限制。

#### jobs

| 字段 | 说明 |
| --- | --- |
| id | PK |
| type | `scan_source/scan_inbox/reconcile_library/parse_file/rename_artifact/organize_artifact/check_link/purge_trash/ai_recognize` |
| status | `pending/running/success/failed/canceled` |
| priority | 越小越先 |
| payload / result | JSON |
| progress / total | int |
| error | text |
| attempts / max_attempts | 默认 3 |
| created_by | 可空 |
| created_at / started_at / finished_at | |

索引：`(status, priority, created_at)`。

#### operations（操作审计/回滚依据）

`id, job_id, actor_id, action, target_type, target_id, before, after, status, message, created_at`。
文件移动/重命名写 `before/after` 路径与哈希，失败时按记录逆序回滚。

#### share_links

`id, token unique, artifact_id, password_hash, expires_at, max_downloads, download_count, created_by, created_at, revoked_at`。

#### link_watches / link_watch_events

`link_watches`：`id, app_id, name, url, mode(direct|json), json_path_version, json_path_url, headers, interval_minutes, enabled, last_checked_at, last_etag, last_modified, last_version, created_at, updated_at`。

`link_watch_events`：`id, watch_id, version, download_url, file_id, status, message, created_at`。

#### upload_sessions

`id, upload_id unique, user_id, file_name, size, chunk_size, total_chunks, received_chunks JSON, status(uploading/assembling/done/failed), created_at, updated_at`。

---

## 4. 文件生命周期

### 4.1 状态流转

```
发现文件 → File(pending) → 解析 → File(parsed) ─┬→ 识别/匹配 App → Artifact(active)
                                              └→ 低置信度 → 待人工确认（Artifact 创建但 confidence 低）
Artifact → 重命名 → naming_dirty=false
Artifact → 整理 → 移动 + DB path 更新
Artifact → 删除 → 文件移动到回收站 + status=trashed
文件丢失 → 扫描对账 → status=missing
```

### 4.2 扫描流程

1. 任务 `scan_source(source_id)` 或 `scan_inbox` 入队。
2. 遍历目录（`os.scandir` 递归），跳过：
   - `.appmanager/`、隐藏目录、符号链接（默认不跟随，记录警告）；
   - 当扫描 `source_root` 且受管目录位于其内部时，跳过 `inbox/`、`Z/`；
   - 不在支持扩展名集合中的文件。
3. 以相对路径查 `files`；若 `size + mtime` 未变化且 `parse_status=parsed`，跳过。
4. 需要解析时：
   - 文件小于阈值（默认 64 MB）或来自 inbox：同步计算 SHA-256；
   - 大文件默认只做浅解析（文件名/扩展名/顶层目录），深度解析由人工或后台任务触发。
5. 解析器返回 `ParseResult`，写入 `File.metadata`。
6. 若 `sha256` 已存在且已有活动 artifact：记录 `duplicate_of_id`，跳过创建，避免 `Z/` 与 `inbox/` 重复入库。
7. 匹配 App：
   - 精确名/别名匹配；
   - 大小写、空格、版本号归一化后匹配；
   - 开发者匹配；
   - 仍失败则创建新 App（名称来自解析结果，缺失时用文件名清洗结果）。
   - 低置信度不自动创建？v1 骨架默认创建但标记低置信度，管理员可合并/改名。设计目标允许“先入库再整理”。
8. 创建 Version（若版本可识别）、Artifact。
9. 若来源开启 `auto_rename` 且置信度 ≥ 阈值、类别在过滤范围内：入队 `rename_artifact`。
10. 若来源开启 `auto_organize`：入队 `organize_artifact`（内部包含重命名）。

### 4.3 Z 目录对账

`reconcile_library` 任务只做：

- 已知 `files.path` 不存在 → 标记 `missing`；
- 在 Z 中发现未知文件 → 记录候选（不自动建 artifact），避免与已有条目重复；
- 修复 `files.path` 大小写/路径漂移（可选）。

### 4.4 去重规则

- 文件级：`sha256` 相同视为同一内容；`duplicate_of_id` 指向首个文件。
- 产物级：同一 `file_id` 只能有一个活动 artifact。
- App 级：自动匹配失败时优先提示人工合并，不在扫描中静默合并；合并预留 `merged_into_id`。

---

## 5. 解析器

### 5.1 接口

```python
@dataclass
class ParseResult:
    product_name: str | None
    company: str | None
    version: str | None
    description: str | None
    platform: str | None
    arch: str | None
    icon_bytes: bytes | None
    icon_ext: str = "ico"
    confidence: float = 0.0
    category_hint: str | None = None
    extra: dict = field(default_factory=dict)
```

注册表按扩展名选择解析器，链式回退：具体解析器 → 通用归档解析器 → 文件名解析器。任何异常不得中断扫描，只写 `parse_error`。

### 5.2 v1 解析能力

| 类型 | 方式 | 说明 |
| --- | --- | --- |
| `.exe` | pefile 读取 VERSIONINFO（ProductName/CompanyName/FileVersion）、RT_GROUP_ICON 提取图标 | 无 pefile 时回退文件名 |
| `.msi` | `msiinfo export` 读取 Property 表，提取 Icon 流 | 需要 msitools；失败回退文件名 |
| `.zip` / `.7z` | 标准库 / `7zz l` 列表；读取 PortableApps `appinfo.ini`、`readme*` | 归档内多文件时只取顶层信息 |
| `.apk` / `.apks` | androguard（可选依赖） | 未安装时回退文件名；`.apks` 视为 bundle |
| `.iso` | `7zz l` 查看卷标与顶层 setup 文件 | 默认浅解析，超大 ISO 不展开 |
| `.dmg` | `7zz l` / 卷标，`icon.icns` | 需要 7zz 支持 dmg；失败回退文件名 |
| `.pkg` | `xar`/`PackageInfo`；不可用时 7zz 列表 | 回退文件名 |
| `.rar` | 7zz 若支持则列出，v1 不保证 | 设计预留 |
| 其他 | 文件名解析 | 版本号、平台、架构、类别关键词 |

文件名解析规则：

- 版本：`v?1.2.3`、`1.2.3.4567`、`20xx`、`Build 1234`；
- 平台：`win/win32/win64/windows`、`mac/osx/dmg`、`linux`、`android/apk`、`ios`；
- 架构：`x64/x86_64/amd64`、`x86/32bit`、`arm64/aarch64`、`armv7`；
- 类别关键词：`portable/绿色`、`crack/破解/patch/keygen`、`plugin/插件/addon`、`skin/皮肤/theme`、`汉化`；
- 清理：去掉扩展名、版本号后再作为 App 候选名。

### 5.3 图标

- 提取后统一存 `/data/icons/{app_id}/{hash}.{ext}`，App 记录相对路径。
- exe 的 ico 直接保存；如需 PNG，后台用 Pillow 转换（可选依赖）。
- AI 视觉识别时读取图标并 base64 内联。

### 5.4 大文件策略

- 默认 `SYNC_HASH_LIMIT_MB=64`，超过则只计算大小/修改时间，SHA-256 由后台任务按需计算。
- ISO/大型套件默认浅解析，不展开内部目录，避免扫描阻塞。
- 所有解析在 worker 线程中执行，限制并发为 1（SQLite 单写者 + 磁盘 IO 友好）。

---

## 6. 命名与整理

### 6.1 占位符

| 占位符 | 来源 |
| --- | --- |
| `{app}` | App.name |
| `{developer}` | App.developer |
| `{app_category}` | App.category |
| `{version}` | Version.label / artifact.version_label |
| `{platform}` | artifact.platform |
| `{arch}` | artifact.arch |
| `{item}` | artifact.item_name |
| `{category}` | artifact.category |
| `{credit}` | artifact.credit |
| `{origin}` | artifact.origin |
| `{variant}` | artifact.variant |
| `{note}` | artifact.note |
| `{ext}` | 原扩展名（含点，不含点两种写法均支持） |
| `{year}` | 文件修改年份 |

规则：

- 空值占位符输出空串，连续分隔符折叠，首尾分隔符去除；
- 文件名清洗非法字符 `<>:"/\|?*` 与控制字符，去除结尾点/空格，避开 Windows 保留名（CON、PRN、AUX 等）；
- 单段长度 ≤ 120 字符，总路径 ≤ 240 字符，超长截断并追加短哈希；
- 若模板未包含 `{ext}`，自动追加原扩展名；
- 重命名后若目标已存在，追加 ` (2)`、` (3)`，或按策略失败（默认追加序号，同一 App 内）。
- 元数据修改将 `naming_dirty=true`，仅提示“建议重命名”，不自动执行，除非来源开启自动整理。

默认文件名模板（可在设置中覆盖）：

| 类别 | 模板 |
| --- | --- |
| official_installer | `{app}_{version}_{platform}_{arch}` |
| official_portable | `{app}_{version}_{platform}_Portable` |
| third_party_portable | `{app}_{version}_{platform}_{origin}_绿色版` |
| cracked | `{app}_{version}_{platform}_{credit}_{variant}` |
| plugin | `{app}_{item}_{version}` |
| skin | `{app}_{item}` |
| auxiliary | `{app}_{item}` |
| other | `{app}_{version}` |

### 6.2 目录模板

默认 App 根：`Z/{app_category?}/{app}`（`app_category` 为空则省略）。同一 App 名但开发者不同，目录追加 ` ({artifact.app_id})` 或开发者短名，禁止直接合并。

| 类别 | 子路径 |
| --- | --- |
| official_installer | `安装包/{platform}/{version}/{arch}` |
| official_portable | `官方绿色/{platform}/{version}/{arch}` |
| third_party_portable | `第三方绿色/{platform}/{version}/{arch}` |
| cracked | `破解/{platform}/{version}` |
| plugin | `插件/{item}/{version}` |
| skin | `皮肤/{item}` |
| auxiliary | `辅助/{item}` |
| other | `其他` |

空段省略。插件/皮肤/辅助天然跨版本、跨平台，因此不强制出现 `{version}`；兼容性写入 `Artifact` 元数据（`compatible_versions`、`compatible_platforms`、`compatible_arch` 存于 `metadata`），而不是制造更深目录。

第三方/破解“同版本多来源”不为每个来源建目录，而是将 `{credit}`、`{variant}` 写入文件名。

### 6.3 整理事务

`organize_artifact`：

1. 计算目标目录与文件名（先重命名规则，再目录规则）。
2. 生成 `OperationLog`（before/after、job_id、actor）。
3. 若目标目录不存在则创建。
4. 同一挂载卷：`os.replace()` 原子移动；跨卷：复制 → 校验大小/哈希 → 删除源文件。
5. 校验成功后更新 `File.path`、`Artifact.display_name`、`naming_dirty=false`。
6. 失败：按操作日志回滚已创建目录/已移动文件；任务标记 failed 并保留错误信息。
7. 目标冲突：默认追加序号；若同名同哈希则直接标记重复并清理源文件（需显式配置）。
8. 完成后清理空的 inbox 子目录（不删除 inbox 本身）。

---

## 7. 任务系统

### 7.1 队列

- 使用数据库表 `jobs`，worker 线程循环 claim。
- 生产环境（SQLite）worker 与 API 同进程，单线程执行，避免多写者锁冲突；也支持 `python -m app.worker` 独立进程（需 PostgreSQL 或单实例）。
- claim 语句：在事务内 `UPDATE jobs SET status='running', started_at=... WHERE id=(SELECT id FROM jobs WHERE status='pending' ORDER BY priority, created_at LIMIT 1) RETURNING id`。
- 失败重试：`attempts < max_attempts` 时重新入队（指数退避由 `available_at` 控制，v1 简化为立即+次数限制）。
- 任务类型注册到 handler map；未知类型直接失败。

### 7.2 调度

APScheduler（BackgroundScheduler）在应用启动时注册：

- 每 N 分钟：为活动来源与 inbox 入队扫描（默认 30 分钟，可配置）；
- 每 1 分钟：检查到期的链接监控，入队 `check_link`；
- 每天：`purge_trash`（按保留天数）。

`APP_WORKER_ENABLED=false` 可关闭 worker 与调度（用于迁移/只读实例）。

### 7.3 进度与取消

- handler 可通过 `JobContext` 更新 `progress/total`；
- 取消：API 将 `status=pending` 的任务置为 `canceled`；运行中任务协作式检查 `ctx.canceled`，在安全点退出并标记 canceled。

---

## 8. API 设计

统一前缀 `/api`，JSON，错误格式：

```json
{"detail": "错误信息", "code": "optional_code"}
```

分页参数：`page`（从 1 开始）、`page_size`（默认 50，最大 200）；响应 `{items, total, page, page_size}`。

### 8.1 认证与初始化

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/setup/status` | 是否已初始化、挂载路径、目录布局、同步范围 |
| POST | `/setup` | 创建管理员、写入初始设置；仅当用户数为 0 |
| POST | `/auth/login` | 用户名/密码，写入 HttpOnly Cookie，同时返回 token |
| POST | `/auth/logout` | 清除 Cookie |
| GET | `/auth/me` | 当前用户与权限 |
| POST | `/auth/password` | 修改自己的密码 |

### 8.2 应用与产物

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/apps` | `q, category, platform, tag, source, status, sort, page, page_size` |
| GET | `/apps/{id}` | 详情：版本、产物、标签、可见性 |
| PATCH | `/apps/{id}` | 名称/开发者/分类/描述/标签 |
| POST | `/apps/{id}/merge` | 合并到目标 App（预留） |
| GET | `/apps/{id}/visibility` | 管理员查看隐藏用户 |
| PUT | `/apps/{id}/visibility/{user_id}` | 设置隐藏 |
| GET | `/artifacts/{id}` | 产物详情 |
| PATCH | `/artifacts/{id}` | 元数据修改，置 `naming_dirty` |
| POST | `/artifacts/{id}/rename` | 按模板原地重命名（任务） |
| POST | `/artifacts/{id}/organize` | 重命名并移动到 Z（任务） |
| POST | `/artifacts/{id}/rename-preview` | 预览文件名/目标目录 |
| POST | `/artifacts/{id}/ai-recognize` | 调用 AI 补全元数据（可选图标） |
| DELETE | `/artifacts/{id}` | 移动到回收站 |
| GET | `/artifacts/{id}/download` | 文件下载，支持 Range |
| GET | `/artifacts/{id}/icon` | App 图标 |
| POST | `/apps/batch` | 批量重命名/整理/删除/打标签 |

### 8.3 上传

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/uploads` | `{file_name,size,chunk_size}` → `upload_id`、已收分片 |
| GET | `/uploads/{upload_id}` | 断点续传状态 |
| PUT | `/uploads/{upload_id}/chunks/{index}` | 原始二进制分片 |
| POST | `/uploads/{upload_id}/complete` | 合并到 `inbox/`，校验大小，入队扫描 |
| DELETE | `/uploads/{upload_id}` | 取消并清理临时分片 |

分片存 `/data/tmp/uploads/{upload_id}/`，完成后原子改名为最终文件再移动到 `inbox`；失败不污染同步目录。

### 8.4 来源、任务、设置

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/sources` | 来源列表、同步范围、最近扫描 |
| POST | `/sources` | 新增来源（相对 mount_root 的路径） |
| PATCH | `/sources/{id}` | 启用、自动改名/整理、阈值、类别过滤 |
| DELETE | `/sources/{id}` | 删除配置（不删文件） |
| GET | `/storage/status` | 挂载可读写、磁盘空间、受管目录、同步范围 |
| POST | `/scan` | `{target: source|inbox|library|source_id}` 入队 |
| GET | `/jobs` | 状态过滤、分页 |
| GET | `/jobs/{id}` | 详情、result、error |
| POST | `/jobs/{id}/cancel` | 取消 |
| GET | `/settings` | 分组返回（敏感字段掩码） |
| PUT | `/settings` | 更新；AI Key 加密 |
| POST | `/ai/test` | 测试 AI 连接 |
| GET | `/meta/options` | 枚举、模板占位符、默认模板 |

### 8.5 用户、分享、回收站、监控

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET/POST | `/users` | 管理员列表/创建 |
| PATCH/DELETE | `/users/{id}` | 修改角色/权限/密码/禁用；不能删除最后一个管理员 |
| GET/POST | `/shares` | 我的分享/创建 |
| DELETE | `/shares/{id}` | 撤销 |
| GET | `/public/shares/{token}` | 公开信息（是否需要口令、过期） |
| POST | `/public/shares/{token}/unlock` | 校验口令，返回短期下载票据 |
| GET | `/public/shares/{token}/download?ticket=` | 下载，支持 Range |
| GET | `/trash` | 回收站条目 |
| POST | `/trash/{id}/restore` | 恢复 |
| DELETE | `/trash/{id}` | 彻底删除 |
| GET/POST | `/links` | 监控列表/创建 |
| PATCH/DELETE | `/links/{id}` | 修改/删除 |
| POST | `/links/{id}/check` | 立即检查 |

### 8.6 权限与可见性

- 认证：JWT HS256，默认 7 天，Cookie `appm_session`（HttpOnly、SameSite=Lax、Secure 由环境控制）。
- 写操作同时接受 Bearer token（便于脚本）。
- 权限依赖：`require_perm("organize")`；管理员跳过。
- App 查询统一附加 `NOT EXISTS(hidden=1 AND user_id=当前用户)`；详情/下载/分享创建同样校验，防止越权。
- 管理员可看全部；隐藏仅对普通用户生效。

---

## 9. 前端设计

### 9.1 路由

```
/setup            初始化向导（无用户时）
/login            登录
/                 资源库（默认）
/apps/:id         应用详情
/jobs             任务中心
/settings         设置（标签页：存储与来源 / 命名与整理 / AI / 用户 / 系统）
/share/:token     公开分享页（无需登录）
```

未登录访问受保护路由跳转 `/login`；未初始化跳转 `/setup`。

### 9.2 视觉

- shadcn/ui 风格：CSS 变量 + Tailwind，浅色/深色，多主题预设（zinc、slate、green、violet、rose、amber）。
- 主题切换器固定在右上角，同时在左下角提供快捷入口；选择持久化到 localStorage。
- 密集列表：行高 44–52px，表头吸顶，分页；卡片视图用于大屏。
- 所有弹窗使用 shadcn Dialog（Radix），不使用 `alert/confirm/prompt`。
- 加载骨架、空状态、错误重试；避免布局抖动（固定工具栏高度、表格列宽）。
- 中文界面；时间、大小、平台、类别有统一格式化与 tooltip。

### 9.3 页面要点

**资源库**

- 顶部：搜索框、类别/平台/来源/标签筛选、排序、视图切换、批量模式。
- 列表列：图标、名称、开发者、最新版本、类别、平台、大小、修改时间、状态标记（缺失/低置信度/待整理）。
- 批量操作：重命名、整理、删除、打标签。
- 右侧详情抽屉或跳转详情页；显示“inbox/Z 是否在同步范围”提示。

**应用详情**

- 头部：图标、名称、开发者、分类、标签、可见性。
- 版本分组视图 / 平台分组视图切换。
- 产物行：类别、平台、架构、版本、来源/破解者、备注、文件大小、路径、操作（重命名、整理、下载、分享、AI 识别、删除）。
- 元数据编辑 Dialog；修改后出现“建议重命名”提示。

**设置**

- 存储与来源：挂载状态、目录布局、同步范围警告、来源选择（根目录/子目录）、自动扫描间隔、立即扫描。
- 命名与整理：文件名模板、目录模板、占位符说明、实时预览。
- AI：协议（OpenAI/Anthropic）、Base URL、模型、密钥、提示词、测试连接。
- 用户：列表、角色、细粒度权限、重置密码、禁用。
- 系统：回收站保留天数、分享默认值、任务并发、日志级别（只读展示）。

**任务中心**：类型、状态、进度、耗时、错误；可取消 pending；自动刷新。

---

## 10. AI 识别

### 10.1 配置

存 `settings["ai"]`：

```json
{
  "enabled": false,
  "protocol": "openai",
  "base_url": "https://api.openai.com/v1",
  "model": "gpt-4o-mini",
  "api_key_enc": "fernet:...",
  "timeout": 60,
  "use_icon": true,
  "prompt": "你是软件安装包识别助手……只输出 JSON"
}
```

密钥使用 Fernet（密钥由 `APP_SECRET_KEY` 派生）加密。接口返回时掩码为 `sk-***abc`。

### 10.2 请求

- OpenAI 兼容：`POST {base_url}/chat/completions`，`Authorization: Bearer`，可选 `response_format={"type":"json_object"}`；视觉消息使用 `image_url` data URI。
- Anthropic 兼容：`POST {base_url}/v1/messages`，`x-api-key`、`anthropic-version: 2023-06-01`，图像使用 `source.type=base64`。
- 输出 JSON 字段：`app_name, developer, version, platform, arch, category, item_name, credit, origin, variant, note, confidence`。
- 服务端做白名单校验与置信度裁剪，AI 只作为“建议”，不直接覆盖人工字段；应用前需用户确认或显式自动模式。

### 10.3 失败处理

超时/非 2xx/JSON 解析失败均返回可读错误，任务记录错误，不回滚已有元数据。

---

## 11. 链接监控

v1 两种模式：

1. **direct**：对已知下载直链做条件 GET（`If-None-Match`/`If-Modified-Since`）。`200` 且内容为文件时下载到 `/data/tmp`，校验后移入 `inbox/`，触发扫描，创建 Artifact（默认 `official_installer` 或 `official_portable`，可配置）。`304` 视为无更新。
2. **json**：GET JSON，按点路径提取 `version` 与 `download_url`；版本变化时下载新包。支持自定义 headers（如 GitHub API）。

限制：不解析 HTML；需要登录/验证码的站点不支持；下载大小上限可配置；同一 watch 串行检查。

每次检查写 `link_watch_events`，成功下载关联 `file_id`。原链接仍作为 Artifact 的 `source_url` 保留。

---

## 12. 上传、下载、分享、回收站

### 12.1 上传

- 前端计算 `chunk_size = 8 MiB`（可配置），并发 2–3 个分片。
- 服务端记录已收分片，支持断点续传、去重覆盖。
- 完成后合并到 `/data/tmp/uploads/{upload_id}/assembled`，校验大小后移动到 `inbox/{safe_name}`；同名冲突追加时间戳。
- 上传者需 `can_upload`；上传完成后自动入队扫描（可配置）。

### 12.2 下载

- 支持 `Range: bytes=start-end`，返回 `206`、`Content-Range`、`Accept-Ranges`。
- 文件名使用 RFC 5987 `filename*`，兼容中文。
- 路径必须解析在 `mount_root` 内，禁止 `..`、符号链接逃逸。

### 12.3 分享

- 创建：`artifact_id`、可选口令、过期时间、最大下载次数。
- 公开页只暴露必要信息；口令 bcrypt 存储。
- 解锁返回短期 JWT 票据（10 分钟），下载校验票据与次数，原子递增 `download_count`。
- 撤销立即生效。

### 12.4 回收站

- 删除 Artifact：文件移动到 `.appmanager/trash/{artifact_id}-{name}`，写日志，标记 `trashed`。
- 恢复：按日志移回原路径；冲突则恢复到 `inbox/` 并提示。
- 彻底删除：删除文件与记录。
- 保留天数默认 30，每日清理。
- UI 警告：当 `source_root == mount_root` 时，回收站位于同步范围，文件删除/恢复会同步到其他设备。

---

## 13. 安全

1. 密码 bcrypt；登录失败不区分“用户不存在/密码错误”；可选登录限速（v1 记录失败次数，预留）。
2. JWT 密钥来自 `APP_SECRET_KEY`；生产必须设置，否则启动拒绝（开发模式除外）。
3. Cookie HttpOnly + SameSite=Lax；写操作要求 JSON Content-Type 或 Bearer，降低 CSRF 面。
4. 所有文件路径通过 `storage.resolve()` 校验在 `mount_root` 内；禁止跟随符号链接逃逸。
5. 上传文件名清洗；分片索引范围校验；总大小上限可配置。
6. AI 密钥加密存储，日志中脱敏；不把密钥返回前端。
7. 分享口令 bcrypt，票据短期有效；下载次数原子校验。
8. 后端强制 App 可见性，列表、详情、下载、分享创建全部校验。
9. 操作审计保留关键字段，不记录密码/密钥。
10. 容器以非 root 运行（PUID/PGID 映射），仅暴露一个端口。

---

## 14. 部署

### 14.1 镜像

多阶段构建：

1. Node 20 构建前端 → `/app/static`；
2. Python 3.12-slim 安装运行依赖（`p7zip-full`、`msitools`、`libmagic1`、`gosu`），复制后端与静态资源；
3. 入口脚本根据 `PUID/PGID` 调整 `appuser`，`gosu` 降权启动 uvicorn。

### 14.2 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| APP_MOUNT_ROOT | `/data/mount` | 用户目录挂载点 |
| APP_DATA_DIR | `/data` | 元数据/临时/图标根 |
| APP_DATABASE_URL | `sqlite:////data/db/appmanager.db` | 可换 PostgreSQL |
| APP_SECRET_KEY | 空 | 生产必填 |
| APP_WORKER_ENABLED | `true` | worker + 调度 |
| APP_SCAN_INTERVAL_MINUTES | `30` | 自动扫描 |
| APP_TRASH_RETENTION_DAYS | `30` | 回收站 |
| APP_SYNC_HASH_LIMIT_MB | `64` | 同步哈希阈值 |
| APP_MAX_UPLOAD_MB | `20480` | 上传上限 |
| APP_COOKIE_SECURE | `false` | HTTPS 下开启 |
| APP_CORS_ORIGINS | 空 | 开发跨域 |
| PUID / PGID | `1000` | 运行用户 |
| TZ | `Asia/Shanghai` | 时区 |

### 14.3 docker-compose 示例

```yaml
services:
  app-manager:
    image: app-manager:latest
    container_name: app-manager
    ports: ["8080:8000"]
    environment:
      APP_SECRET_KEY: "change-me"
      PUID: 1026
      PGID: 100
      TZ: Asia/Shanghai
    volumes:
      - /volume1/software:/data/mount
      - ./appmanager-data:/data
    restart: unless-stopped
```

注意：`/data` 与 `/data/mount` 必须是不同挂载（或 `/data` 为容器卷），否则数据库可能落入同步目录。

---

## 15. 关键流程时序

### 15.1 首次启动

1. 容器创建 `/data/{db,tmp,icons}` 与 `/data/mount/{inbox,Z,.appmanager}`。
2. `/api/setup/status` 返回 `initialized=false` 与目录状态。
3. 前端向导：设置管理员密码、选择来源（根/子目录）、可选开启自动扫描。
4. 创建用户 → 写设置 → 记录来源 → 返回登录态。
5. 用户进入资源库，看到空状态与“立即扫描”。

### 15.2 扫描到整理

```
API /scan → job scan_inbox → worker → parser → App/Artifact
         → source.auto_organize? → job organize_artifact
         → naming → operation log → rename/move → verify → DB update
```

### 15.3 上传

```
POST /uploads → PUT chunks → POST complete → inbox/file
             → job scan_inbox → parse → artifact
```

---

## 16. 里程碑

| 阶段 | 内容 |
| --- | --- |
| M1 骨架 | 设计文档、FastAPI 骨架、模型、鉴权、目录/来源、扫描基础、前端壳、Docker |
| M2 可用 | exe/archive 解析、命名/整理、上传/下载、任务中心、设置 |
| M3 完整 | 分享、回收站、用户/ACL、AI、链接监控、批量操作 |
| M4 打磨 | 大型安装包浅解析、对账、Postgres、移动端适配、FTS、测试覆盖 |

当前仓库已完成 **M1 骨架**，并贯通扫描入库、设置、用户权限、分享、回收站、分片上传与链接监控的最小可用流程；解析器深度、对账与体验细节按后续里程碑补强。

---

## 17. 风险与决策记录

1. **同一挂载是整理能力的前提**：跨设备移动需复制+校验，慢且可能失败；文档与 UI 均提示。
2. **`source_root == mount_root` 时受管目录会被同步**：这是用户显式选择，UI 给出警告；选择子目录可规避。
3. **Z 不主动导入**：避免整理后重复入库；首次导入依赖 source/inbox。
4. **同名 App 合并风险**：自动扫描默认按标准化名称匹配，冲突时保留独立 App 并提示合并，避免误并。
5. **SQLite 单写者**：worker 单线程 + WAL；多实例/高并发切换 PostgreSQL。
6. **大文件解析成本**：默认浅解析 + 异步哈希；禁止在 API 请求内做重解析。
7. **AI 只做建议**：避免模型幻觉直接污染人工维护的元数据。
8. **删除即移动**：所有删除先进回收站；彻底删除需二次确认。
```
