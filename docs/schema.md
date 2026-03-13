# 数据库表结构（SQLite）

数据库路径由环境变量 `BOOKMARK_DB` 指定，默认 `data/bookmark.db`。

## meta
用于存储全局元信息。

| 字段 | 类型 | 说明 |
|---|---|---|
| key | text PK | 键（如 `title`、`version`） |
| value | text | 值 |

## groups
分组（文件夹）表，按 `position` 排序。

| 字段 | 类型 | 说明 |
|---|---|---|
| id | integer PK | 自增主键 |
| name | text UNIQUE | 分组名 |
| position | integer | 排序位置（越小越靠前） |

索引：
- `idx_groups_position(position asc, id asc)`

## bookmarks
书签条目表，按分组与 `position` 排序。

| 字段 | 类型 | 说明 |
|---|---|---|
| id | integer PK | 自增主键 |
| group_id | integer FK | 外键指向 `groups(id)` |
| title | text | 标题 |
| url | text UNIQUE | URL（全库唯一） |
| tags_json | text | 标签 JSON 数组（例如 `["a","b"]`） |
| desc | text | 描述 |
| added_at | text | ISO 时间字符串（可为空） |
| updated_at | text | ISO 时间字符串（可为空） |
| position | integer | 分组内排序位置 |

外键：
- `foreign key(group_id) references groups(id) on delete cascade`

索引：
- `idx_bookmarks_group(group_id, position asc, id asc)`

## visits
访问统计表，用于最近访问与 Top 访问。

| 字段 | 类型 | 说明 |
|---|---|---|
| url | text PK | URL |
| title | text | 标题 |
| group_name | text | 分组名（冗余字段，便于展示） |
| last_access | integer | 最近访问时间戳（毫秒） |
| access_count | integer | 访问次数 |

索引：
- `idx_visits_last_access(last_access desc)`
- `idx_visits_access_count(access_count desc, last_access desc)`

## 数据写入策略
- `POST /api/bookmarks` 为整量覆盖写入：先清空 `meta/groups/bookmarks`，再按传入数据重建，URL 去重（重复 URL 只保留首次出现）。
- `POST /api/visit` 为幂等累加：按 URL upsert，累加 `access_count` 并更新 `last_access`。
