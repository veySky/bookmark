const API_BASE = "/api";

const state = {
  doc: { version: 1, title: "书签", groups: [] },
  searchQuery: "",
  selectedGroupKey: "all",
  recentLimit: 10,
  topLimit: 10,
};

const ui = {
  brand: document.getElementById("brand"),
  status: document.getElementById("status"),
  sections: document.getElementById("sections"),
  groupList: document.getElementById("groupList"),
  recentList: document.getElementById("recentList"),
  topList: document.getElementById("topList"),
  recentMeta: document.getElementById("recentMeta"),
  topMeta: document.getElementById("topMeta"),

  searchInput: document.getElementById("searchInput"),
};

function setStatus(message, kind = "info") {
  ui.status.textContent = message || "";
  ui.status.classList.remove("status--error", "status--ok");
  if (kind === "error") ui.status.classList.add("status--error");
  if (kind === "ok") ui.status.classList.add("status--ok");
}

function safeText(value) {
  if (value === null || value === undefined) return "";
  return String(value);
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asStringArray(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v) => typeof v === "string")
    .map((v) => v.trim())
    .filter(Boolean);
}

function normalizeDoc(input) {
  const doc = isRecord(input) ? input : {};
  const version = typeof doc.version === "number" ? doc.version : 1;
  const title = typeof doc.title === "string" && doc.title.trim() ? doc.title.trim() : "书签";
  const rawGroups = Array.isArray(doc.groups) ? doc.groups : [];

  const groups = rawGroups.map((g, idx) => normalizeGroup(g, idx)).filter((g) => g.items.length > 0 || g.name);
  return { version, title, groups };
}

function normalizeGroup(raw, index) {
  const group = isRecord(raw) ? raw : {};
  const name =
    typeof group.name === "string" && group.name.trim() ? group.name.trim() : `分组 ${index + 1}`;
  const id = typeof group.id === "string" && group.id.trim() ? group.id.trim() : "";
  const items = Array.isArray(group.items) ? group.items : [];
  return {
    id,
    name,
    items: items.map((b, idx) => normalizeBookmark(b, `${name}-${idx}`)).filter((b) => b.url),
  };
}

function normalizeBookmark(raw, fallbackKey) {
  const b = isRecord(raw) ? raw : {};
  const title =
    typeof b.title === "string" && b.title.trim()
      ? b.title.trim()
      : typeof b.url === "string"
        ? b.url
        : fallbackKey;
  const url = typeof b.url === "string" ? b.url.trim() : "";
  const tags = asStringArray(b.tags);
  const desc = typeof b.desc === "string" ? b.desc.trim() : "";
  const addedAt = typeof b.addedAt === "string" ? b.addedAt : "";
  const updatedAt = typeof b.updatedAt === "string" ? b.updatedAt : "";
  return { title, url, tags, desc, addedAt, updatedAt };
}

async function loadDefault() {
  setStatus("正在加载…");
  const res = await fetch(`${API_BASE}/bookmarks`, { cache: "no-store" });
  if (!res.ok) {
    setStatus("加载失败", "error");
    state.doc = normalizeDoc({ version: 1, title: "书签", groups: [] });
    await afterDocLoaded();
    return;
  }
  const payload = await res.json();
  state.doc = normalizeDoc(payload);
  setStatus("已加载", "ok");
  await afterDocLoaded();
}

function groupKey(group, index) {
  return group.id?.trim() ? `id:${group.id.trim()}` : `name:${group.name}#${index}`;
}

function matchesQuery(bookmark, groupName, query) {
  if (!query) return true;
  const q = query.toLowerCase();
  const hay = [bookmark.title, bookmark.url, bookmark.desc, groupName, ...(bookmark.tags || [])]
    .map((s) => safeText(s).toLowerCase())
    .join(" ");
  return hay.includes(q);
}

function hostOfUrl(url) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function avatarTextForTitle(title) {
  const t = (title || "").trim();
  if (!t) return "?";
  const ch = Array.from(t)[0];
  return ch.toUpperCase();
}

function render() {
  document.title = state.doc.title || "书签";
  ui.brand.textContent = state.doc.title || "书签";
  renderGroups();
  renderSections();
  renderStats();
}

function renderGroups() {
  const allCount = state.doc.groups.reduce((acc, g) => acc + (g.items?.length || 0), 0);
  const items = [{ key: "all", label: "全部", count: allCount }];
  state.doc.groups.forEach((g, idx) => {
    items.push({ key: groupKey(g, idx), label: g.name, count: g.items.length });
  });

  ui.groupList.innerHTML = "";
  for (const item of items) {
    const li = document.createElement("li");
    li.className = "groupList__item";
    if (item.key === state.selectedGroupKey) li.classList.add("groupList__item--active");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.addEventListener("click", () => {
      state.selectedGroupKey = item.key;
      render();
    });
    const label = document.createElement("span");
    label.textContent = item.label;
    const badge = document.createElement("span");
    badge.className = "badge";
    badge.textContent = String(item.count);
    btn.append(label, badge);
    li.append(btn);
    ui.groupList.append(li);
  }
}

function selectedGroups() {
  if (state.selectedGroupKey === "all") return state.doc.groups.map((g) => g);
  for (let i = 0; i < state.doc.groups.length; i += 1) {
    const g = state.doc.groups[i];
    if (groupKey(g, i) === state.selectedGroupKey) return [g];
  }
  return [];
}

function renderSections() {
  ui.sections.innerHTML = "";

  const groups = selectedGroups();
  const q = state.searchQuery;

  let total = 0;
  for (const g of groups) {
    for (const b of g.items) {
      if (matchesQuery(b, g.name, q)) total += 1;
    }
  }

  if (total === 0) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = q ? "没有匹配的结果" : "暂无书签";
    ui.sections.append(empty);
    return;
  }

  for (const g of groups) {
    const visibleItems = g.items
      .filter((b) => matchesQuery(b, g.name, q))
      .slice()
      .sort((a, b) => a.title.localeCompare(b.title, "zh-Hans-CN"));

    if (visibleItems.length === 0) continue;

    const panel = document.createElement("section");
    panel.className = "panel";

    const header = document.createElement("div");
    header.className = "panel__header";

    const title = document.createElement("div");
    title.className = "panel__title";
    title.textContent = g.name;

    const meta = document.createElement("div");
    meta.className = "panel__meta";
    meta.textContent = `共 ${visibleItems.length} 条`;

    header.append(title, meta);
    panel.append(header);

    const grid = document.createElement("div");
    grid.className = "grid";

    for (const b of visibleItems) grid.append(renderCard(b, g.name));
    panel.append(grid);

    ui.sections.append(panel);
  }
}

function renderCard(b, groupName) {
  const card = document.createElement("div");
  card.className = "card";

  const top = document.createElement("div");
  top.className = "card__top";

  const avatar = document.createElement("div");
  avatar.className = "avatar";
  avatar.textContent = avatarTextForTitle(b.title);

  const titleWrap = document.createElement("div");
  titleWrap.className = "card__text";

  const title = document.createElement("div");
  title.className = "card__title";

  const a = document.createElement("a");
  a.href = b.url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.textContent = b.title || b.url;
  a.addEventListener("click", () => {
    recordVisit({ url: b.url, title: b.title || b.url, groupName: groupName || "" });
  });
  title.append(a);

  const host = document.createElement("div");
  host.className = "card__host";
  host.textContent = hostOfUrl(b.url);

  titleWrap.append(title, host);
  top.append(avatar, titleWrap);
  card.append(top);

  if (b.desc) {
    const desc = document.createElement("div");
    desc.className = "card__desc";
    desc.textContent = b.desc;
    card.append(desc);
  }

  if (b.tags?.length) {
    const tags = document.createElement("div");
    tags.className = "tags";
    for (const t of b.tags) {
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = t;
      tags.append(tag);
    }
    card.append(tags);
  }

  return card;
}

async function recordVisit({ url, title, groupName }) {
  try {
    await fetch(`${API_BASE}/visit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url, title: title || url, groupName: groupName || "" }),
      keepalive: true,
    });
    renderStats();
  } catch {
  }
}

async function renderStats() {
  if (!ui.recentList || !ui.topList) return;
  try {
    const [recentRes, topRes] = await Promise.all([
      fetch(`${API_BASE}/stats/recent?limit=${encodeURIComponent(state.recentLimit)}`, { cache: "no-store" }),
      fetch(`${API_BASE}/stats/top?limit=${encodeURIComponent(state.topLimit)}`, { cache: "no-store" }),
    ]);
    if (!recentRes.ok || !topRes.ok) throw new Error("统计接口不可用");
    const recent = await recentRes.json();
    const top = await topRes.json();

    ui.recentMeta.textContent = recent?.length ? `${recent.length} 条` : "";
    ui.topMeta.textContent = top?.length ? `${top.length} 条` : "";

    ui.recentList.innerHTML = "";
    for (const r of recent || []) ui.recentList.append(renderStatsItem(r, "recent"));

    ui.topList.innerHTML = "";
    for (const r of top || []) ui.topList.append(renderStatsItem(r, "top"));
  } catch {
    ui.recentList.innerHTML = "";
    ui.topList.innerHTML = "";
    ui.recentMeta.textContent = "";
    ui.topMeta.textContent = "";
  }
}

function renderStatsItem(row, kind) {
  const li = document.createElement("li");
  li.className = "statsItem";

  const row1 = document.createElement("div");
  row1.className = "statsItem__row";

  const title = document.createElement("div");
  title.className = "statsItem__title";

  const a = document.createElement("a");
  a.href = row.url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.textContent = row.title || row.url;
  a.addEventListener("click", () => {
    recordVisit({ url: row.url, title: row.title || row.url, groupName: row.groupName || row.group_name || "" });
  });
  title.append(a);

  const meta = document.createElement("div");
  meta.className = "statsItem__meta";
  if (kind === "top") meta.textContent = `×${row.accessCount ?? row.access_count ?? 0}`;
  else meta.textContent = formatTime(row.lastAccess ?? row.last_access);

  row1.append(title, meta);
  li.append(row1);

  const row2 = document.createElement("div");
  row2.className = "statsItem__meta";
  const groupName = row.groupName ?? row.group_name;
  row2.textContent = groupName ? `${groupName}` : hostOfUrl(row.url);
  li.append(row2);

  return li;
}

function formatTime(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return "";
  return new Date(n).toLocaleString();
}

function initEvents() {
  ui.searchInput.addEventListener("input", (e) => {
    state.searchQuery = e.target.value.trim();
    renderSections();
  });
}

async function afterDocLoaded() {
  render();
  renderStats();
}

function bootstrap() {
  initEvents();
  render();
  loadDefault().catch((e) => setStatus(e.message || "加载失败", "error"));
}

bootstrap();
