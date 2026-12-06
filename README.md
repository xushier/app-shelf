# App Shelf

自托管的 NAS 软件库管理与下载站。扫描同步目录中的安装包，解析名称、版本、平台与图标，归档到统一目录，并通过响应式 Web 界面浏览、搜索、上传、分享与下载。

镜像地址：`ghcr.io/xushier/app-shelf`（支持 `linux/amd64` / `linux/arm64`）

## 功能

- **扫描与识别**：扫描来源目录与收件箱，解析 exe / msi / zip / 7z / apk / iso / dmg / pkg 等格式的名称、版本、平台与图标。
- **下载站式浏览**：主分类导航、卡片/列表切换、搜索与平台/状态筛选。
- **软件详情页**：图标、名称、开发商、平台、版本、简介、截图、安装教程，以及按类别（官方安装包、绿色版、插件、皮肤等）分组的下载列表。
- **上传与链接导入**：资源库右上角分片上传安装包（落盘后自动扫描）；也可粘贴链接一次性下载导入。监控项可绑定应用，定期检查并下载新版本。每个安装包标注来源（NAS 目录 / 网页上传 / 链接下载）。
- **分享**：单文件分享（口令、有效期、下载次数），或将整个软件页面公开分享给未登录用户。
- **软件页管理**：可用任意安装包重新识别名称、图标等信息；下载区清空后可删除整个软件页，仅删除资源时名称与图标仍保留。
- **整理与维护**：按模板重命名、整理到 `Z/`、回收站、官方链接版本监控；任务记录支持手动清理与定时自动清理。
- **权限与 AI**：管理员/普通用户细粒度权限；兼容 OpenAI / Anthropic 协议。内置识别图标、名称、版本与发行商，AI 在同样时机补全类别、平台等信息，也支持对单个文件手动重新检测。
- **移动端适配**：桌面侧栏可折叠为图标栏，手机端使用抽屉导航；表格页在手机端切换为卡片布局。

## 快速开始

```bash
cp .env.example .env
```

编辑 `.env`，至少设置：

- `APPS_DIR`：主机上存放软件的目录，例如 `/volume1/software`
- `APP_SECRET_KEY`：随机长字符串
  ```bash
  python -c "import secrets; print(secrets.token_urlsafe(48))"
  ```

启动：

```bash
docker compose pull
docker compose up -d
```

浏览器访问 `http://<NAS_IP>:8080`，首次打开会进入初始化页面创建管理员账号。

### 镜像标签

| 标签 | 说明 |
| --- | --- |
| `latest` | 最新构建，随 main 分支更新 |
| `0.5.0` 等版本号 | 固定版本，生产环境建议使用 |

在 `.env` 中通过 `APP_SHELF_TAG` 选择标签：

```env
APP_SHELF_TAG=0.5.0
```

### 配置项

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `APPS_DIR` | 无（必填） | 软件目录在主机上的绝对路径，挂载到容器 `/mnt/apps` |
| `WEB_PORT` | `8080` | Web 访问端口 |
| `APP_SHELF_TAG` | `latest` | 镜像标签 |
| `PUID` / `PGID` | `1000` / `1000` | 运行容器的用户与用户组 |
| `APP_SECRET_KEY` | 无（必填） | 会话签名密钥 |
| `APP_COOKIE_SECURE` | `false` | 使用 HTTPS 反向代理时设为 `true` |
| `APP_DATABASE_URL` | 空 | 留空使用 SQLite；可填 PostgreSQL 连接串 |
| `APP_SCAN_INTERVAL_MINUTES` | `30` | 自动扫描周期，下次启动生效 |
| `APP_TRASH_RETENTION_DAYS` | `30` | 回收站保留天数 |
| `APP_JOB_RETENTION_DAYS` | `7` | 已结束任务记录自动清理天数，`0` 表示不清理 |
| `TZ` | `Asia/Shanghai` | 容器时区 |

挂载目录下的受管结构：

- `inbox/`：上传与监控下载的收件箱，参与扫描
- `Z/`：整理后的软件库
- `.appmanager/`：回收站与内部文件

## 本地开发

后端（Python 3.12）：

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```

前端（Node.js 20）：

```bash
cd frontend
yarn install
yarn dev
```

## 发布流程

1. 更新功能代码。
2. 更新 `CHANGELOG.md`，为当前版本新增 `## [版本号]` 条目。
3. 更新 `VERSION`（同时同步 `frontend/package.json` 中的版本号）。
4. 推送 `main`，GitHub Actions 自动执行：
   - 校验 `VERSION` 格式，并确认 `CHANGELOG.md` 存在对应版本条目；
   - 在 amd64 与 arm64 原生 runner 上并行构建镜像（不使用 QEMU 模拟）；
   - 合并为同一个多架构 manifest，同时打上 `latest` 与版本号标签。
5. 服务器更新：
   ```bash
   docker compose pull
   docker compose up -d
   ```

## 隐私与提交约定

- 不要提交 `.env`、`data/`、`测试软件/`、`.screenshots/`、数据库文件与日志，以上均已在 `.gitignore` 中排除。
- `.env.example` 仅包含占位值，可安全提交。
- 容器构建上下文同样通过 `.dockerignore` 排除本地数据与测试文件。

## 更多文档

详细设计见 [docs/design.md](docs/design.md)。
