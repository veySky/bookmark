# 接口文档

## 基础信息
- Base URL：`/`
- JSON 编码：UTF-8

## 鉴权
以下接口需要 HTTP Basic（由后端 `ADMIN_USER` 控制是否启用）：
- `GET /api/auth/check`
- `POST /api/bookmarks`

## 健康检查
### GET /api/health
返回服务与数据库路径信息。

响应示例：
```json
{"ok": true, "db": "data/bookmark.db"}
```

## 鉴权检查
### GET /api/auth/check
需要 BasicAuth，用于管理页验证账号密码。

响应示例：
```json
{"ok": true}
```

## 书签数据
### GET /api/bookmarks
返回整份书签数据（来源：SQLite）。

响应示例：
```json
{
  "version": 1,
  "title": "我的书签",
  "groups": [
    {
      "id": "1",
      "name": "开发",
      "items": [
        {
          "title": "MDN",
          "url": "https://developer.mozilla.org/",
          "tags": ["docs"],
          "desc": "",
          "addedAt": "",
          "updatedAt": ""
        }
      ]
    }
  ]
}
```

### POST /api/bookmarks
需要 BasicAuth。保存整份书签数据到 SQLite，采用“整量覆盖”策略。

请求体：同 `GET /api/bookmarks` 响应结构（允许不带 `id`）。

响应示例：
```json
{"ok": true}
```

错误响应示例：
```json
{"detail": "doc must be object"}
```

## 访问记录与统计
### POST /api/visit
记录一次访问，用于“最近访问 / Top 访问”。

请求体：
```json
{
  "url": "https://example.com",
  "title": "Example",
  "groupName": "开发"
}
```

响应：`204 No Content`

### GET /api/stats/recent?limit=10
最近访问（按 `lastAccess` 倒序）。

响应示例：
```json
[
  {
    "url": "https://example.com",
    "title": "Example",
    "groupName": "开发",
    "lastAccess": 1740000000000,
    "accessCount": 12
  }
]
```

### GET /api/stats/top?limit=10
Top 访问（按 `accessCount` 倒序，其次 `lastAccess` 倒序）。
