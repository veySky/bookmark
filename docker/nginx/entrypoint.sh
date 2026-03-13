#!/bin/sh
set -eu

root="/usr/share/nginx/html"
config_root="/etc/bookmark-config"
htpasswd_file="/etc/nginx/.htpasswd"
conf_file="/etc/nginx/conf.d/default.conf"

api_upstream="${API_UPSTREAM:-api:4175}"

basic_user="${BASIC_AUTH_USER:-}"
basic_pass="${BASIC_AUTH_PASSWORD:-}"
auth_directives=""
auth_directives_deep=""
bookmarks_limit_except=""

if [ -n "$basic_user" ] && [ -n "$basic_pass" ]; then
  htpasswd -bc "$htpasswd_file" "$basic_user" "$basic_pass" >/dev/null 2>&1
  auth_directives="auth_basic \"Bookmark Admin\";\n    auth_basic_user_file ${htpasswd_file};"
  auth_directives_deep="auth_basic \"Bookmark Admin\";\n      auth_basic_user_file ${htpasswd_file};"
  bookmarks_limit_except="limit_except GET {\n    ${auth_directives_deep}\n  }"
fi

cat >"$conf_file" <<EOF
server {
  listen 80;
  server_name _;

  root ${root};
  charset utf-8;
  add_header Cache-Control "no-store";

  location /api/ {
    proxy_pass http://${api_upstream};
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
  }

  location = /api/bookmarks {
    ${bookmarks_limit_except}
    proxy_pass http://${api_upstream};
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
  }

  location = /bookmarks.yml { alias ${config_root}/bookmarks.yml; }
  location = /bookmarks.yaml { alias ${config_root}/bookmarks.yaml; }
  location = /bookmarks.json { alias ${config_root}/bookmarks.json; }

  location = /admin.html {
    ${auth_directives}
    try_files /admin.html =404;
  }

  location = /app.js {
    ${auth_directives}
    try_files /app.js =404;
  }

  location / {
    try_files \$uri \$uri/ =404;
  }
}
EOF

exec nginx -g "daemon off;"
