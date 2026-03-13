from __future__ import annotations

import json
import os
import sqlite3
import time
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.security import HTTPBasic, HTTPBasicCredentials
from fastapi.staticfiles import StaticFiles

BASE_DIR = Path(__file__).resolve().parent.parent
WEB_ROOT = Path(os.environ.get("WEB_ROOT", str(BASE_DIR / "web"))).resolve()
CONFIG_ROOT = Path(os.environ.get("CONFIG_ROOT", str(BASE_DIR / "config"))).resolve()
DB_PATH = Path(os.environ.get("BOOKMARK_DB", str(BASE_DIR / "data" / "bookmark.db")))
ADMIN_USER = os.environ.get("ADMIN_USER", "").strip()
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "")
ADMIN_PASSWORD_SHA256 = os.environ.get("ADMIN_PASSWORD_SHA256", "").strip().lower()

app = FastAPI(title="bookmark-api", version="1.0.0")
security = HTTPBasic()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def _db_connect() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def _ensure_schema() -> None:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with _db_connect() as conn:
        conn.execute("pragma foreign_keys=on")
        conn.execute("create table if not exists meta (key text primary key, value text)")
        conn.execute(
            "create table if not exists groups ("
            "id integer primary key autoincrement, "
            "name text not null unique, "
            "position integer not null"
            ")"
        )
        conn.execute("create index if not exists idx_groups_position on groups(position asc, id asc)")
        conn.execute(
            "create table if not exists bookmarks ("
            "id integer primary key autoincrement, "
            "group_id integer not null, "
            "title text, "
            "url text not null unique, "
            "tags_json text, "
            "desc text, "
            "added_at text, "
            "updated_at text, "
            "position integer not null, "
            "foreign key(group_id) references groups(id) on delete cascade"
            ")"
        )
        conn.execute("create index if not exists idx_bookmarks_group on bookmarks(group_id, position asc, id asc)")
        conn.execute(
            "create table if not exists visits ("
            "url text primary key, "
            "title text, "
            "group_name text, "
            "last_access integer, "
            "access_count integer"
            ")"
        )
        conn.execute("create index if not exists idx_visits_last_access on visits(last_access desc)")
        conn.execute("create index if not exists idx_visits_access_count on visits(access_count desc, last_access desc)")
        cols = [r["name"] for r in conn.execute("pragma table_info(bookmarks)").fetchall()]
        if "deleted" not in cols:
            conn.execute("alter table bookmarks add column deleted integer not null default 0")
        if "deleted_at" not in cols:
            conn.execute("alter table bookmarks add column deleted_at integer")
        conn.commit()


def _load_bookmark_doc(include_deleted: bool) -> dict:
    with _db_connect() as conn:
        title_row = conn.execute("select value from meta where key='title'").fetchone()
        version_row = conn.execute("select value from meta where key='version'").fetchone()
        title = (title_row["value"] if title_row else "") or "书签"
        try:
            version = int(version_row["value"]) if version_row else 1
        except Exception:
            version = 1

        group_rows = conn.execute("select id, name from groups order by position asc, id asc").fetchall()
        groups = []
        for g in group_rows:
            items = []
            if include_deleted:
                b_rows = conn.execute(
                    "select title, url, tags_json, desc, added_at, updated_at, deleted, deleted_at "
                    "from bookmarks where group_id=? order by position asc, id asc",
                    (g["id"],),
                ).fetchall()
            else:
                b_rows = conn.execute(
                    "select title, url, tags_json, desc, added_at, updated_at, deleted, deleted_at "
                    "from bookmarks where group_id=? and deleted=0 order by position asc, id asc",
                    (g["id"],),
                ).fetchall()
            for b in b_rows:
                try:
                    tags = json.loads(b["tags_json"] or "[]")
                    if not isinstance(tags, list):
                        tags = []
                except Exception:
                    tags = []
                items.append(
                    {
                        "title": b["title"] or b["url"],
                        "url": b["url"],
                        "tags": [t for t in tags if isinstance(t, str) and t.strip()],
                        "desc": b["desc"] or "",
                        "addedAt": b["added_at"] or "",
                        "updatedAt": b["updated_at"] or "",
                        "deleted": bool(b["deleted"]) if b["deleted"] is not None else False,
                        "deletedAt": int(b["deleted_at"] or 0),
                    }
                )
            groups.append({"id": str(g["id"]), "name": g["name"], "items": items})

        return {"version": version, "title": title, "groups": groups}


def _save_bookmark_doc(doc: dict) -> None:
    if not isinstance(doc, dict):
        raise ValueError("doc must be object")
    version = doc.get("version")
    title = doc.get("title")
    groups = doc.get("groups")

    if not isinstance(version, int):
        version = 1
    if not isinstance(title, str):
        title = "书签"
    if not isinstance(groups, list):
        groups = []

    with _db_connect() as conn:
        conn.execute("pragma foreign_keys=on")
        conn.execute("begin")
        try:
            conn.execute("delete from bookmarks")
            conn.execute("delete from groups")
            conn.execute("delete from meta")
            conn.execute("insert into meta(key, value) values('title', ?)", (title.strip() or "书签",))
            conn.execute("insert into meta(key, value) values('version', ?)", (str(version),))

            url_seen = set()
            group_insert = conn.cursor()
            bookmark_insert = conn.cursor()
            for gi, g in enumerate(groups):
                if not isinstance(g, dict):
                    continue
                name = g.get("name")
                if not isinstance(name, str) or not name.strip():
                    continue
                name = name.strip()
                group_insert.execute("insert into groups(name, position) values(?, ?)", (name, gi))
                group_id = group_insert.lastrowid

                items = g.get("items")
                if not isinstance(items, list):
                    continue
                for bi, b in enumerate(items):
                    if not isinstance(b, dict):
                        continue
                    url = b.get("url")
                    if not isinstance(url, str) or not url.strip():
                        continue
                    url = url.strip()
                    if url in url_seen:
                        continue
                    url_seen.add(url)

                    bt = b.get("title")
                    desc = b.get("desc")
                    tags = b.get("tags")
                    added_at = b.get("addedAt") or b.get("added_at") or ""
                    updated_at = b.get("updatedAt") or b.get("updated_at") or ""
                    deleted = bool(b.get("deleted"))
                    deleted_at_raw = b.get("deletedAt") if isinstance(b, dict) else 0
                    if not isinstance(deleted_at_raw, int):
                        deleted_at_raw = b.get("deleted_at") if isinstance(b.get("deleted_at"), int) else 0
                    deleted_at = int(deleted_at_raw or 0) if deleted else 0

                    title_val = (bt.strip() if isinstance(bt, str) and bt.strip() else url)
                    desc_val = desc.strip() if isinstance(desc, str) else ""
                    tag_list = [t.strip() for t in tags if isinstance(t, str) and t.strip()] if isinstance(tags, list) else []
                    tags_json = json.dumps(tag_list, ensure_ascii=False)

                    bookmark_insert.execute(
                        "insert into bookmarks(group_id, title, url, tags_json, desc, added_at, updated_at, position, deleted, deleted_at) "
                        "values(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                        (
                            group_id,
                            title_val,
                            url,
                            tags_json,
                            desc_val,
                            str(added_at or ""),
                            str(updated_at or ""),
                            bi,
                            1 if deleted else 0,
                            deleted_at if deleted_at else None,
                        ),
                    )

            conn.commit()
        except Exception:
            conn.rollback()
            raise


def _check_basic(credentials: HTTPBasicCredentials = Depends(security)) -> None:
    if not ADMIN_USER:
        return
    if not credentials:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, headers={"WWW-Authenticate": "Basic"})
    user = credentials.username or ""
    password = credentials.password or ""
    if user != ADMIN_USER:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, headers={"WWW-Authenticate": "Basic"})
    if ADMIN_PASSWORD_SHA256:
        import hashlib

        digest = hashlib.sha256(password.encode("utf-8")).hexdigest().lower()
        if digest != ADMIN_PASSWORD_SHA256:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, headers={"WWW-Authenticate": "Basic"})
    else:
        if password != ADMIN_PASSWORD:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, headers={"WWW-Authenticate": "Basic"})


@app.on_event("startup")
def on_startup() -> None:
    _ensure_schema()


@app.get("/api/health")
def health() -> dict:
    return {"ok": True, "db": str(DB_PATH)}

@app.get("/api/auth/check")
def auth_check(_: None = Depends(_check_basic)) -> dict:
    return {"ok": True}


@app.get("/api/bookmarks")
def get_bookmarks(includeDeleted: bool = False) -> dict:
    return _load_bookmark_doc(bool(includeDeleted))


@app.post("/api/bookmarks/delete")
def delete_bookmarks(body: dict, _: None = Depends(_check_basic)) -> dict:
    urls = body.get("urls")
    if not isinstance(urls, list) or not urls:
        raise HTTPException(status_code=400, detail="urls required")
    cleaned = []
    for u in urls:
        if isinstance(u, str) and u.strip():
            cleaned.append(u.strip())
    if not cleaned:
        raise HTTPException(status_code=400, detail="urls required")

    now_ms = int(time.time() * 1000)
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(now_ms / 1000))
    updated = 0
    with _db_connect() as conn:
        conn.execute("begin")
        try:
            chunk = 400
            for i in range(0, len(cleaned), chunk):
                part = cleaned[i : i + chunk]
                placeholders = ",".join(["?"] * len(part))
                cur = conn.execute(
                    f"update bookmarks set deleted=1, deleted_at=?, updated_at=? where url in ({placeholders})",
                    (now_ms, now_iso, *part),
                )
                updated += cur.rowcount or 0
            conn.commit()
        except Exception:
            conn.rollback()
            raise
    return {"ok": True, "updated": updated}


@app.post("/api/bookmarks/add")
def add_bookmark(body: dict, _: None = Depends(_check_basic)) -> dict:
    """添加单个书签"""
    group_name = body.get("groupName", "").strip()
    title = body.get("title", "").strip()
    url = body.get("url", "").strip()
    desc = body.get("desc", "").strip()
    tags = body.get("tags", [])
    added_at = body.get("addedAt", "") or ""
    
    if not url:
        raise HTTPException(status_code=400, detail="url required")
    if not group_name:
        group_name = "默认分组"
    
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime())
    tag_list = [t.strip() for t in tags if isinstance(t, str) and t.strip()] if isinstance(tags, list) else []
    tags_json = json.dumps(tag_list, ensure_ascii=False)
    title_val = title or url
    
    with _db_connect() as conn:
        conn.execute("pragma foreign_keys=on")
        conn.execute("begin")
        try:
            # 查找或创建分组
            group_row = conn.execute("select id from groups where name = ?", (group_name,)).fetchone()
            if not group_row:
                max_pos = conn.execute("select coalesce(max(position), -1) from groups").fetchone()[0]
                conn.execute("insert into groups(name, position) values(?, ?)", (group_name, max_pos + 1))
                group_id = conn.execute("select last_insert_rowid()").fetchone()[0]
            else:
                group_id = group_row["id"]
            
            # 检查 URL 是否已存在
            existing = conn.execute("select id from bookmarks where url = ?", (url,)).fetchone()
            if existing:
                # 更新现有书签
                conn.execute(
                    "update bookmarks set title=?, desc=?, tags_json=?, updated_at=? where url=?",
                    (title_val, desc, tags_json, now_iso, url)
                )
                conn.commit()
                return {"ok": True, "action": "updated"}
            
            # 获取最大 position
            max_pos = conn.execute("select coalesce(max(position), -1) from bookmarks where group_id=?", (group_id,)).fetchone()[0]
            
            # 插入新书签
            conn.execute(
                "insert into bookmarks(group_id, title, url, tags_json, desc, added_at, updated_at, position, deleted, deleted_at) "
                "values(?, ?, ?, ?, ?, ?, ?, ?, 0, NULL)",
                (group_id, title_val, url, tags_json, desc, added_at or now_iso, now_iso, max_pos + 1)
            )
            conn.commit()
            return {"ok": True, "action": "added"}
        except Exception as e:
            conn.rollback()
            raise HTTPException(status_code=400, detail=str(e))


@app.post("/api/bookmarks/batch-add")
def batch_add_bookmarks(body: dict, _: None = Depends(_check_basic)) -> dict:
    """批量添加书签"""
    bookmarks = body.get("bookmarks", [])
    if not isinstance(bookmarks, list) or not bookmarks:
        raise HTTPException(status_code=400, detail="bookmarks required")
    
    added_count = 0
    updated_count = 0
    
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime())
    
    with _db_connect() as conn:
        conn.execute("pragma foreign_keys=on")
        conn.execute("begin")
        try:
            for bm in bookmarks:
                if not isinstance(bm, dict):
                    continue
                
                group_name = bm.get("groupName", "默认分组").strip()
                title = bm.get("title", "").strip()
                url = bm.get("url", "").strip()
                desc = bm.get("desc", "").strip()
                tags = bm.get("tags", [])
                added_at = bm.get("addedAt", "") or ""
                
                if not url:
                    continue
                
                if not group_name:
                    group_name = "默认分组"
                
                tag_list = [t.strip() for t in tags if isinstance(t, str) and t.strip()] if isinstance(tags, list) else []
                tags_json = json.dumps(tag_list, ensure_ascii=False)
                title_val = title or url
                
                # 查找或创建分组
                group_row = conn.execute("select id from groups where name = ?", (group_name,)).fetchone()
                if not group_row:
                    max_pos = conn.execute("select coalesce(max(position), -1) from groups").fetchone()[0]
                    conn.execute("insert into groups(name, position) values(?, ?)", (group_name, max_pos + 1))
                    group_id = conn.execute("select last_insert_rowid()").fetchone()[0]
                else:
                    group_id = group_row["id"]
                
                # 检查 URL 是否已存在
                existing = conn.execute("select id from bookmarks where url = ?", (url,)).fetchone()
                if existing:
                    # 更新现有书签
                    conn.execute(
                        "update bookmarks set title=?, desc=?, tags_json=?, updated_at=? where url=?",
                        (title_val, desc, tags_json, now_iso, url)
                    )
                    updated_count += 1
                else:
                    # 获取最大 position
                    max_pos = conn.execute("select coalesce(max(position), -1) from bookmarks where group_id=?", (group_id,)).fetchone()[0]
                    
                    # 插入新书签
                    conn.execute(
                        "insert into bookmarks(group_id, title, url, tags_json, desc, added_at, updated_at, position, deleted, deleted_at) "
                        "values(?, ?, ?, ?, ?, ?, ?, ?, 0, NULL)",
                        (group_id, title_val, url, tags_json, desc, added_at or now_iso, now_iso, max_pos + 1)
                    )
                    added_count += 1
            
            conn.commit()
            return {"ok": True, "added": added_count, "updated": updated_count}
        except Exception as e:
            conn.rollback()
            raise HTTPException(status_code=400, detail=str(e))


@app.post("/api/bookmarks")
def save_bookmarks(doc: dict, _: None = Depends(_check_basic)) -> dict:
    try:
        _save_bookmark_doc(doc)
        return {"ok": True}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.post("/api/visit", status_code=204, response_class=Response)
def visit(body: dict) -> Response:
    url = str(body.get("url") or "").strip()
    title = str(body.get("title") or url).strip()
    group_name = str(body.get("groupName") or "").strip()
    if not url:
        raise HTTPException(status_code=400, detail="url required")
    now_ms = int(time.time() * 1000)
    with _db_connect() as conn:
        conn.execute(
            "insert into visits(url, title, group_name, last_access, access_count) "
            "values(?, ?, ?, ?, 1) "
            "on conflict(url) do update set "
            "title=excluded.title, "
            "group_name=excluded.group_name, "
            "last_access=excluded.last_access, "
            "access_count=visits.access_count+1",
            (url, title or url, group_name, now_ms),
        )
        conn.commit()
    return Response(status_code=204)


@app.get("/api/stats/recent")
def recent(limit: int = 10):
    limit = max(1, min(int(limit), 50))
    with _db_connect() as conn:
        rows = conn.execute(
            "select url, title, group_name as groupName, last_access as lastAccess, access_count as accessCount "
            "from visits order by last_access desc limit ?",
            (limit,),
        ).fetchall()
    return [dict(r) for r in rows]


@app.get("/api/stats/top")
def top(limit: int = 10):
    limit = max(1, min(int(limit), 50))
    with _db_connect() as conn:
        rows = conn.execute(
            "select url, title, group_name as groupName, last_access as lastAccess, access_count as accessCount "
            "from visits order by access_count desc, last_access desc limit ?",
            (limit,),
        ).fetchall()
    return [dict(r) for r in rows]


@app.get("/admin.html")
def admin_html(_: None = Depends(_check_basic)):
    file_path = WEB_ROOT / "admin.html"
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="admin.html not found")
    return FileResponse(str(file_path), media_type="text/html; charset=utf-8")


@app.get("/app.js")
def admin_app_js(_: None = Depends(_check_basic)):
    file_path = WEB_ROOT / "app.js"
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="app.js not found")
    return FileResponse(str(file_path), media_type="application/javascript; charset=utf-8")


# Static files for local development (Nginx will serve them in production)
if WEB_ROOT.exists():
    app.mount("/", StaticFiles(directory=str(WEB_ROOT), html=True), name="static")



