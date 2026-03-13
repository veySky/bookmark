import base64
import json
import os
import sqlite3
import time
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse


BASE_DIR = Path(__file__).resolve().parent.parent
WEB_ROOT = Path(os.environ.get("WEB_ROOT", str(BASE_DIR / "web"))).resolve()
CONFIG_ROOT = Path(os.environ.get("CONFIG_ROOT", str(BASE_DIR / "config"))).resolve()
DB_PATH = os.environ.get("BOOKMARK_DB", str(BASE_DIR / "data" / "bookmark.db"))
ADMIN_USER = os.environ.get("ADMIN_USER", "").strip()
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "")
ADMIN_PASSWORD_SHA256 = os.environ.get("ADMIN_PASSWORD_SHA256", "").strip().lower()


def _json_response(handler: BaseHTTPRequestHandler, status: int, payload):
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Content-Length", str(len(body)))
    handler.end_headers()
    handler.wfile.write(body)


def _no_content(handler: BaseHTTPRequestHandler, status: int = 204):
    handler.send_response(status)
    handler.send_header("Content-Length", "0")
    handler.end_headers()


def _read_json(handler: BaseHTTPRequestHandler):
    length = int(handler.headers.get("Content-Length") or "0")
    raw = handler.rfile.read(length) if length > 0 else b""
    if not raw:
        return None
    return json.loads(raw.decode("utf-8"))


def _db_connect():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def _ensure_schema():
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
        conn.commit()


def _load_bookmark_doc():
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
            b_rows = conn.execute(
                "select title, url, tags_json, desc, added_at, updated_at "
                "from bookmarks where group_id=? order by position asc, id asc",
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
                    }
                )
            groups.append({"id": str(g["id"]), "name": g["name"], "items": items})

        return {"version": version, "title": title, "groups": groups}


def _save_bookmark_doc(doc):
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

                    title_val = (bt.strip() if isinstance(bt, str) and bt.strip() else url)
                    desc_val = desc.strip() if isinstance(desc, str) else ""
                    tag_list = [t.strip() for t in tags if isinstance(t, str) and t.strip()] if isinstance(tags, list) else []
                    tags_json = json.dumps(tag_list, ensure_ascii=False)

                    bookmark_insert.execute(
                        "insert into bookmarks(group_id, title, url, tags_json, desc, added_at, updated_at, position) "
                        "values(?, ?, ?, ?, ?, ?, ?, ?)",
                        (group_id, title_val, url, tags_json, desc_val, str(added_at or ""), str(updated_at or ""), bi),
                    )

            conn.commit()
        except Exception:
            conn.rollback()
            raise



def _mime_of(path: Path) -> str:
    ext = path.suffix.lower()
    if ext == ".html":
        return "text/html; charset=utf-8"
    if ext == ".css":
        return "text/css; charset=utf-8"
    if ext == ".js":
        return "application/javascript; charset=utf-8"
    if ext in (".yml", ".yaml"):
        return "text/yaml; charset=utf-8"
    if ext == ".json":
        return "application/json; charset=utf-8"
    if ext == ".svg":
        return "image/svg+xml"
    if ext == ".png":
        return "image/png"
    if ext in (".jpg", ".jpeg"):
        return "image/jpeg"
    if ext == ".ico":
        return "image/x-icon"
    return "application/octet-stream"


def _is_admin_protected_path(path: str) -> bool:
    if path in ("/", "/index.html", "/app.js"):
        return True
    return False


def _basic_auth_ok(handler: BaseHTTPRequestHandler) -> bool:
    if not ADMIN_USER:
        return True

    auth = handler.headers.get("Authorization") or ""
    if not auth.startswith("Basic "):
        return False

    try:
        token = auth.split(" ", 1)[1].strip()
        user_pass = base64.b64decode(token).decode("utf-8")
        user, pwd = user_pass.split(":", 1)
    except Exception:
        return False

    if user != ADMIN_USER:
        return False

    if ADMIN_PASSWORD_SHA256:
        import hashlib

        digest = hashlib.sha256(pwd.encode("utf-8")).hexdigest().lower()
        return digest == ADMIN_PASSWORD_SHA256

    return pwd == ADMIN_PASSWORD


def _request_auth(handler: BaseHTTPRequestHandler):
    handler.send_response(401)
    handler.send_header("WWW-Authenticate", 'Basic realm="Bookmark Admin", charset="UTF-8"')
    handler.send_header("Content-Length", "0")
    handler.end_headers()


class Handler(BaseHTTPRequestHandler):
    server_version = "bookmark-server/1.0"

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "content-type, authorization")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path

        if path.startswith("/api/"):
            self._handle_api_get(parsed)
            return

        if _is_admin_protected_path(path) and not _basic_auth_ok(self):
            _request_auth(self)
            return

        self._serve_static(path)

    def do_POST(self):
        parsed = urlparse(self.path)
        path = parsed.path
        if path.startswith("/api/"):
            self._handle_api_post(parsed)
            return

        self.send_error(HTTPStatus.NOT_FOUND, "Not Found")

    def _handle_api_get(self, parsed):
        path = parsed.path
        qs = parse_qs(parsed.query or "")

        if path == "/api/bookmarks":
            _json_response(self, 200, _load_bookmark_doc())
            return

        if path == "/api/stats/recent":
            limit = int((qs.get("limit") or ["10"])[0] or "10")
            limit = max(1, min(limit, 50))
            with _db_connect() as conn:
                rows = conn.execute(
                    "select url, title, group_name as groupName, last_access as lastAccess, access_count as accessCount "
                    "from visits order by last_access desc limit ?",
                    (limit,),
                ).fetchall()
            _json_response(self, 200, [dict(r) for r in rows])
            return

        if path == "/api/stats/top":
            limit = int((qs.get("limit") or ["10"])[0] or "10")
            limit = max(1, min(limit, 50))
            with _db_connect() as conn:
                rows = conn.execute(
                    "select url, title, group_name as groupName, last_access as lastAccess, access_count as accessCount "
                    "from visits order by access_count desc, last_access desc limit ?",
                    (limit,),
                ).fetchall()
            _json_response(self, 200, [dict(r) for r in rows])
            return

        if path == "/api/health":
            _json_response(self, 200, {"ok": True, "db": DB_PATH})
            return

        self.send_error(HTTPStatus.NOT_FOUND, "Not Found")

    def _handle_api_post(self, parsed):
        path = parsed.path
        if path == "/api/bookmarks":
            if not _basic_auth_ok(self):
                _request_auth(self)
                return
            try:
                body = _read_json(self) or {}
                _save_bookmark_doc(body)
                _json_response(self, 200, {"ok": True})
                return
            except Exception as e:
                _json_response(self, 400, {"error": str(e)})
                return

        if path == "/api/visit":
            try:
                body = _read_json(self) or {}
                url = str(body.get("url") or "").strip()
                title = str(body.get("title") or url).strip()
                group_name = str(body.get("groupName") or "").strip()
                if not url:
                    _json_response(self, 400, {"error": "url required"})
                    return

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
                _no_content(self, 204)
                return
            except Exception as e:
                _json_response(self, 500, {"error": str(e)})
                return

        self.send_error(HTTPStatus.NOT_FOUND, "Not Found")

    def _serve_static(self, path: str):
        if path == "/":
            path = "/index.html"

        safe_path = unquote(path).lstrip("/")

        if safe_path in ("bookmarks.yml", "bookmarks.yaml", "bookmarks.json"):
            file_path = (CONFIG_ROOT / safe_path).resolve()
            if not str(file_path).startswith(str(CONFIG_ROOT)):
                self.send_error(HTTPStatus.FORBIDDEN, "Forbidden")
                return
            if not file_path.exists() or not file_path.is_file():
                file_path = (WEB_ROOT / safe_path).resolve()
        else:
            file_path = (WEB_ROOT / safe_path).resolve()

        if not str(file_path).startswith(str(WEB_ROOT)) and not str(file_path).startswith(str(CONFIG_ROOT)):
            self.send_error(HTTPStatus.FORBIDDEN, "Forbidden")
            return

        if not file_path.exists() or not file_path.is_file():
            self.send_error(HTTPStatus.NOT_FOUND, "Not Found")
            return

        content = file_path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", _mime_of(file_path))
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(content)

    def log_message(self, fmt, *args):
        return


def main():
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "4175"))
    Path(DB_PATH).parent.mkdir(parents=True, exist_ok=True)
    _ensure_schema()
    server = ThreadingHTTPServer((host, port), Handler)
    print(f"Serving on http://{host}:{port} (web={WEB_ROOT}, config={CONFIG_ROOT}, db={DB_PATH})")
    if ADMIN_USER:
        print("Admin BasicAuth enabled for /index.html and /app.js")
    server.serve_forever()


if __name__ == "__main__":
    main()
