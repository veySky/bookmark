# 书签管理服务（静态前端 + FastAPI + SQLite）

## 功能概览
- 展示页：分组列表、搜索、最近访问、Top 访问
- 管理页：
  - 登录态检查，显示当前登录用户信息
  - 书签管理：导入/导出/搜索/批量操作
  - **新增书签**：支持单条添加，选择分组、标签等
  - **批量删除**：支持全选/清空/删除选中
  - **逻辑删除**：删除的书签可恢复，可查看已删除书签
  - 保存到 SQLite
- 数据存储：书签数据与访问统计均存储在 SQLite
- 权限控制：管理页保存操作支持账号密码（HTTP Basic）

## API 接口
- `GET /api/bookmarks` - 获取书签列表（支持包含已删除）
- `POST /api/bookmarks/add` - 添加单个书签
- `POST /api/bookmarks/batch-add` - 批量添加书签
- `POST /api/bookmarks/delete` - 批量删除书签（逻辑删除）
- `POST /api/bookmarks` - 保存整个书签文档
- `GET /api/auth/check` - 检查登录态

## 目录结构
- web/：静态前端
- api/：后端（FastAPI）
- data/：SQLite 数据库文件（默认 `data/bookmark.db`）
- config/：可选的外部配置文件（YAML/JSON），用于导入/临时加载
- docker/：镜像构建脚本

## 本地运行
1) 安装依赖并启动后端

```bash
python -m pip install fastapi uvicorn[standard]
python -m uvicorn api.main:app --host 127.0.0.1 --port 4177
```

2) 打开页面
- 展示页：http://127.0.0.1:4177/
- 管理页：http://127.0.0.1:4177/admin.html
- OpenAPI：http://127.0.0.1:4177/docs

## 环境变量
- `BOOKMARK_DB`：SQLite 路径，默认 `data/bookmark.db`
- `WEB_ROOT`：静态目录，默认 `web/`
- `CONFIG_ROOT`：外部配置目录，默认 `config/`
- `ADMIN_USER`：开启管理端鉴权的用户名（为空则不鉴权）
- `ADMIN_PASSWORD`：管理端明文密码
- `ADMIN_PASSWORD_SHA256`：管理端密码 sha256（十六进制小写），与明文二选一

## Docker 部署
启动（对外端口 8080）：

```bash
docker compose up -d --build
```

访问：
- 展示页：http://localhost:8080/
- 管理页：http://localhost:8080/admin.html

启用管理页鉴权（Nginx BasicAuth，可选）：
- 通过 `BASIC_AUTH_USER` / `BASIC_AUTH_PASSWORD` 环境变量启用
- 同时会保护 `/admin.html`、`/app.js` 与 `POST /api/bookmarks`

更多接口与表结构说明见：
- [API 文档](./docs/api.md)
- [数据库表结构](./docs/schema.md)
