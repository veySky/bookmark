const state = {
  doc: { version: 1, title: "书签管理", groups: [] },
  selectedGroupKey: "all",
  searchQuery: "",
  sort: "titleAsc",
  showDeletedOnly: false,
  selectedUrls: new Set(),
};

const ui = {
  status: document.getElementById("status"),
  groupList: document.getElementById("groupList"),
  bookmarkList: document.getElementById("bookmarkList"),
  contentTitle: document.getElementById("contentTitle"),
  contentMeta: document.getElementById("contentMeta"),

  searchInput: document.getElementById("searchInput"),
  sortSelect: document.getElementById("sortSelect"),

  showDeletedToggle: document.getElementById("showDeletedToggle"),
  selectAllBtn: document.getElementById("selectAllBtn"),
  clearSelectionBtn: document.getElementById("clearSelectionBtn"),
  deleteSelectedBtn: document.getElementById("deleteSelectedBtn"),

  openConfigFile: document.getElementById("openConfigFile"),
  importHtmlFile: document.getElementById("importHtmlFile"),

  exportYamlBtn: document.getElementById("exportYamlBtn"),
  exportJsonBtn: document.getElementById("exportJsonBtn"),
  saveToDbBtn: document.getElementById("saveToDbBtn"),
  openViewLink: document.getElementById("openViewLink"),

  userInfo: document.getElementById("userInfo"),
  userAvatar: document.getElementById("userAvatar"),
  userName: document.getElementById("userName"),

  addBookmarkBtn: document.getElementById("addBookmarkBtn"),
  addBookmarkModal: document.getElementById("addBookmarkModal"),
  closeAddModal: document.getElementById("closeAddModal"),
  cancelAddBtn: document.getElementById("cancelAddBtn"),
  confirmAddBtn: document.getElementById("confirmAddBtn"),
  newBookmarkTitle: document.getElementById("newBookmarkTitle"),
  newBookmarkUrl: document.getElementById("newBookmarkUrl"),
  newBookmarkDesc: document.getElementById("newBookmarkDesc"),
  newBookmarkTags: document.getElementById("newBookmarkTags"),
  newBookmarkGroup: document.getElementById("newBookmarkGroup"),
};

function setStatus(message, kind = "info") {
  ui.status.textContent = message || "";
  ui.status.classList.remove("status--error", "status--ok");
  if (kind === "error") ui.status.classList.add("status--error");
  if (kind === "ok") ui.status.classList.add("status--ok");
}

async function checkAuthAndShowUser() {
  try {
    const res = await fetch("/api/auth/check", {
      method: "GET",
      credentials: "include",
    });
    
    if (res.ok) {
      const data = await res.json();
      if (data.ok) {
        // 显示用户信息
        const username = localStorage.getItem("admin_user") || "Admin";
        showUserInfo(username);
      }
    } else {
      // 未授权，重定向到登录
      redirectToLogin();
    }
  } catch (e) {
    console.error("检查登录态失败:", e);
    redirectToLogin();
  }
}

function showUserInfo(username) {
  if (ui.userInfo && ui.userAvatar && ui.userName) {
    ui.userInfo.style.display = "flex";
    ui.userAvatar.textContent = username.charAt(0).toUpperCase();
    ui.userName.textContent = username;
  }
}

function redirectToLogin() {
  // 如果没有鉴权，浏览器会弹出 Basic Auth 对话框
  // 这里不需要特别处理
}

function openAddModal() {
  // 填充分组选择器
  ui.newBookmarkGroup.innerHTML = "";
  state.doc.groups.forEach((g, idx) => {
    const option = document.createElement("option");
    option.value = String(idx);
    option.textContent = g.name;
    ui.newBookmarkGroup.appendChild(option);
  });
  
  // 如果当前有选中分组，默认选中
  if (state.selectedGroupKey !== "all") {
    const selectedGroup = getSelectedGroup();
    if (selectedGroup) {
      const groupIndex = state.doc.groups.findIndex(g => g.name === selectedGroup.name);
      if (groupIndex >= 0) {
        ui.newBookmarkGroup.value = String(groupIndex);
      }
    }
  }
  
  // 清空输入
  ui.newBookmarkTitle.value = "";
  ui.newBookmarkUrl.value = "";
  ui.newBookmarkDesc.value = "";
  ui.newBookmarkTags.value = "";
  
  // 显示模态框
  ui.addBookmarkModal.style.display = "flex";
}

function closeAddModal() {
  ui.addBookmarkModal.style.display = "none";
}

async function addBookmark() {
  const title = ui.newBookmarkTitle.value.trim();
  const url = ui.newBookmarkUrl.value.trim();
  const desc = ui.newBookmarkDesc.value.trim();
  const tagsText = ui.newBookmarkTags.value.trim();
  const groupIndex = parseInt(ui.newBookmarkGroup.value, 10);
  
  if (!url) {
    setStatus("URL 不能为空", "error");
    return;
  }
  
  try {
    // 解析标签
    const tags = tagsText
      .split(",")
      .map(t => t.trim())
      .filter(Boolean);
    
    // 获取分组名称
    let groupName;
    if (groupIndex >= 0 && groupIndex < state.doc.groups.length) {
      groupName = state.doc.groups[groupIndex].name;
    } else {
      groupName = "默认分组";
    }
    
    // 构建书签对象
    const newBookmark = {
      groupName: groupName,
      title: title || url,
      url: url,
      desc: desc || "",
      tags: tags,
      addedAt: new Date().toISOString(),
    };
    
    // 调用 API 添加书签
    const res = await fetch("/api/bookmarks/add", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(newBookmark),
    });
    
    if (!res.ok) {
      let msg = `${res.status} ${res.statusText}`;
      try {
        const payload = await res.json();
        msg = payload?.detail || payload?.error || msg;
      } catch {
      }
      if (res.status === 401) msg = "需要鉴权";
      throw new Error(msg);
    }
    
    // 重新加载数据
    await loadFromApi();
    
    // 关闭模态框并刷新
    closeAddModal();
    render();
    setStatus("添加成功", "ok");
  } catch (e) {
    setStatus(e.message || "添加失败", "error");
  }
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
  const title = typeof doc.title === "string" && doc.title.trim() ? doc.title.trim() : "书签管理";
  const rawGroups = Array.isArray(doc.groups) ? doc.groups : [];

  const groups = rawGroups
    .map((g, idx) => normalizeGroup(g, idx))
    .filter((g) => g.items.length > 0 || g.name);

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
  const deleted = Boolean(b.deleted);
  const deletedAt = typeof b.deletedAt === "number" ? b.deletedAt : typeof b.deleted_at === "number" ? b.deleted_at : 0;
  return { title, url, tags, desc, addedAt, updatedAt, deleted, deletedAt };
}

function groupKey(group, index) {
  return group.id?.trim() ? `id:${group.id.trim()}` : `name:${group.name}#${index}`;
}

function getSelectedGroup() {
  if (state.selectedGroupKey === "all") return null;
  const groups = state.doc.groups;
  for (let i = 0; i < groups.length; i += 1) {
    if (groupKey(groups[i], i) === state.selectedGroupKey) return groups[i];
  }
  return null;
}

function buildFlatBookmarks(doc) {
  const list = [];
  doc.groups.forEach((g, gi) => {
    g.items.forEach((b) => {
      list.push({ ...b, _groupName: g.name, _groupIndex: gi });
    });
  });
  return list;
}

function matchesQuery(bookmark, query) {
  if (!query) return true;
  const q = query.toLowerCase();
  const hay = [
    bookmark.title,
    bookmark.url,
    bookmark.desc,
    bookmark._groupName,
    ...(bookmark.tags || []),
  ]
    .map((s) => safeText(s).toLowerCase())
    .join(" ");
  return hay.includes(q);
}

function parseDate(value) {
  if (!value) return 0;
  const t = Date.parse(value);
  return Number.isFinite(t) ? t : 0;
}

function sortBookmarks(list, mode) {
  const copy = [...list];
  if (mode === "titleAsc") {
    copy.sort((a, b) => a.title.localeCompare(b.title, "zh-Hans-CN"));
  } else if (mode === "titleDesc") {
    copy.sort((a, b) => b.title.localeCompare(a.title, "zh-Hans-CN"));
  } else if (mode === "addedAsc") {
    copy.sort((a, b) => parseDate(a.addedAt) - parseDate(b.addedAt));
  } else if (mode === "addedDesc") {
    copy.sort((a, b) => parseDate(b.addedAt) - parseDate(a.addedAt));
  }
  return copy;
}

function render() {
  renderGroups();
  renderBookmarks();
}

function renderGroups() {
  const allCount = buildFlatBookmarks(state.doc).filter(isVisibleBookmark).length;
  const items = [{ key: "all", label: "全部", count: allCount }];
  state.doc.groups.forEach((g, idx) => {
    items.push({ key: groupKey(g, idx), label: g.name, count: g.items.filter(isVisibleBookmark).length });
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

function renderBookmarks() {
  const selected = getSelectedGroup();
  const baseList = selected
    ? selected.items.map((b) => ({ ...b, _groupName: selected.name }))
    : buildFlatBookmarks(state.doc);

  const filtered = baseList.filter((b) => isVisibleBookmark(b) && matchesQuery(b, state.searchQuery));
  const sorted = sortBookmarks(filtered, state.sort);

  const title = selected ? selected.name : "全部书签";
  ui.contentTitle.textContent = title;
  const metaParts = [];
  if (state.searchQuery) metaParts.push(`搜索：${state.searchQuery}`);
  metaParts.push(`共 ${sorted.length} 条`);
  const selectedCount = countSelectedInList(sorted);
  if (selectedCount) metaParts.push(`已选 ${selectedCount} 条`);
  ui.contentMeta.textContent = metaParts.join(" · ");

  ui.bookmarkList.innerHTML = "";
  if (sorted.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = state.searchQuery ? "没有匹配的结果" : state.showDeletedOnly ? "暂无已删除书签" : "当前没有书签，可导入或打开配置文件";
    ui.bookmarkList.append(empty);
    syncSelectionButtons([]);
    return;
  }

  for (const b of sorted) {
    ui.bookmarkList.append(renderBookmarkCard(b));
  }
  syncSelectionButtons(sorted);
}

function renderBookmarkCard(b) {
  const wrap = document.createElement("div");
  wrap.className = "bookmark";
  if (b.deleted) wrap.style.opacity = "0.6";

  const row1 = document.createElement("div");
  row1.className = "bookmark__row";

  const titleWrap = document.createElement("div");
  titleWrap.className = "bookmark__title";

  const left = document.createElement("div");
  left.style.display = "flex";
  left.style.gap = "10px";
  left.style.alignItems = "baseline";
  left.style.flexWrap = "wrap";

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = state.selectedUrls.has(b.url);
  checkbox.addEventListener("change", () => {
    if (checkbox.checked) state.selectedUrls.add(b.url);
    else state.selectedUrls.delete(b.url);
    renderBookmarks();
  });

  const a = document.createElement("a");
  a.href = b.url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.textContent = b.title || b.url;

  left.append(checkbox, a);
  titleWrap.append(left);
  if (b._groupName) {
    const groupTag = document.createElement("span");
    groupTag.className = "tag";
    groupTag.textContent = b._groupName;
    titleWrap.append(groupTag);
  }
  if (b.deleted) {
    const delTag = document.createElement("span");
    delTag.className = "tag";
    delTag.textContent = "已删除";
    titleWrap.append(delTag);
  }

  row1.append(titleWrap);
  if (!state.showDeletedOnly && !b.deleted) {
    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.textContent = "删除";
    delBtn.addEventListener("click", () => {
      deleteBookmarks([b.url]).catch((e) => setStatus(e.message || "删除失败", "error"));
    });
    row1.append(delBtn);
  }
  wrap.append(row1);

  const url = document.createElement("div");
  url.className = "bookmark__url";
  url.textContent = b.url;
  wrap.append(url);

  if (b.desc) {
    const desc = document.createElement("div");
    desc.className = "bookmark__desc";
    desc.textContent = b.desc;
    wrap.append(desc);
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
    wrap.append(tags);
  }

  return wrap;
}

function isVisibleBookmark(b) {
  const deleted = Boolean(b.deleted);
  return state.showDeletedOnly ? deleted : !deleted;
}

function countSelectedInList(list) {
  let n = 0;
  for (const b of list) if (state.selectedUrls.has(b.url)) n += 1;
  return n;
}

function syncSelectionButtons(currentList) {
  const n = countSelectedInList(currentList);
  if (ui.deleteSelectedBtn) ui.deleteSelectedBtn.disabled = state.showDeletedOnly || n === 0;
}

function detectFormatFromSource(source) {
  const s = (source || "").toLowerCase();
  if (s.endsWith(".json")) return "json";
  if (s.endsWith(".yml") || s.endsWith(".yaml")) return "yaml";
  return "";
}

function parseConfigText(text, formatHint = "") {
  const trimmed = (text || "").trim();
  if (!trimmed) throw new Error("配置内容为空");

  const hint = formatHint || "";
  const maybeJson = hint === "json" || trimmed.startsWith("{") || trimmed.startsWith("[");
  if (maybeJson) {
    const parsed = JSON.parse(trimmed);
    return { doc: normalizeDoc(parsed), format: "json" };
  }

  if (typeof window.jsyaml?.load !== "function") {
    throw new Error("YAML 解析库未加载");
  }

  const parsed = window.jsyaml.load(trimmed);
  return { doc: normalizeDoc(parsed), format: "yaml" };
}

function serializeDoc(doc, format) {
  if (format === "json") return JSON.stringify(doc, null, 2);
  if (typeof window.jsyaml?.dump !== "function") throw new Error("YAML 序列化库未加载");
  return window.jsyaml.dump(doc, { lineWidth: 120, noRefs: true, quotingType: '"' });
}

async function fetchText(url) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`加载失败：${res.status} ${res.statusText}`);
  return await res.text();
}

async function loadFromApi() {
  setStatus("正在加载…");
  const res = await fetch("/api/bookmarks?includeDeleted=1", { cache: "no-store" });
  if (!res.ok) throw new Error(`加载失败：${res.status} ${res.statusText}`);
  const payload = await res.json();
  state.doc = normalizeDoc(payload);
  setStatus("已加载", "ok");
  state.selectedUrls.clear();
  render();
}

function downloadTextFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 0);
}

function exportYaml() {
  const content = serializeDoc(state.doc, "yaml");
  const filename = "bookmarks.yml";
  downloadTextFile(filename, content, "text/yaml;charset=utf-8");
  setStatus(`已导出：${filename}`, "ok");
}

function exportJson() {
  const content = serializeDoc(state.doc, "json");
  const filename = "bookmarks.json";
  downloadTextFile(filename, content, "application/json;charset=utf-8");
  setStatus(`已导出：${filename}`, "ok");
}

async function readFileAsText(file) {
  return await file.text();
}

async function openConfigFromFile(file) {
  const text = await readFileAsText(file);
  const formatHint = detectFormatFromSource(file.name);
  const { doc, format } = parseConfigText(text, formatHint);
  state.doc = doc;
  setStatus(`已打开：${file.name}（${format.toUpperCase()}）`, "ok");
  state.selectedUrls.clear();
  render();
}

function nextSiblingElementSkippingP(el) {
  let cur = el.nextElementSibling;
  while (cur && cur.tagName === "P") cur = cur.nextElementSibling;
  return cur;
}

function nextSiblingOfTypeSkippingP(el, tagName) {
  const next = nextSiblingElementSkippingP(el);
  if (!next) return null;
  return next.tagName === tagName ? next : null;
}

function walkBookmarkDl(dl, groups, currentGroupName) {
  const dts = Array.from(dl.querySelectorAll(":scope > dt, :scope > p > dt"));
  for (const dt of dts) {
    const a = dt.querySelector(":scope > a");
    if (a) {
      const title = safeText(a.textContent).trim();
      const url = safeText(a.getAttribute("href")).trim();
      if (!url) continue;

      const addDate = a.getAttribute("add_date");
      const addedAt = addDate && /^\d+$/.test(addDate) ? new Date(Number(addDate) * 1000).toISOString() : "";
      const tags = asStringArray(
        safeText(a.getAttribute("tags"))
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      );
      const descEl = nextSiblingOfTypeSkippingP(dt, "DD");
      const desc = descEl ? safeText(descEl.textContent).trim() : "";

      groups.push({
        groupName: currentGroupName,
        bookmark: normalizeBookmark({ title, url, tags, desc, addedAt }, title),
      });
      continue;
    }

    const h3 = dt.querySelector(":scope > h3");
    const nestedDl = nextSiblingOfTypeSkippingP(dt, "DL") || dt.querySelector(":scope > dl");
    if (h3 && nestedDl) {
      const folder = safeText(h3.textContent).trim() || currentGroupName;
      walkBookmarkDl(nestedDl, groups, folder);
    }
  }
}

function parseBookmarksHtmlToGroups(htmlText) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(htmlText, "text/html");
  const dl = doc.querySelector("dl");
  if (!dl) throw new Error("未识别到书签 HTML 结构");

  const entries = [];
  walkBookmarkDl(dl, entries, "未分组");

  const map = new Map();
  for (const e of entries) {
    const name = e.groupName || "未分组";
    if (!map.has(name)) map.set(name, []);
    map.get(name).push(e.bookmark);
  }

  return Array.from(map.entries()).map(([name, items]) => ({ name, items }));
}

function mergeImportedGroupsIntoDoc(doc, importedGroups) {
  const urlIndex = new Map();
  doc.groups.forEach((g, gi) => {
    g.items.forEach((b, bi) => {
      urlIndex.set(b.url, { gi, bi });
    });
  });

  const next = normalizeDoc(JSON.parse(JSON.stringify(doc)));
  let added = 0;
  let updated = 0;

  for (const imported of importedGroups) {
    const groupName = imported.name || "未分组";
    let targetGroup = next.groups.find((g) => g.name === groupName);
    if (!targetGroup) {
      targetGroup = { id: "", name: groupName, items: [] };
      next.groups.push(targetGroup);
    }

    for (const b of imported.items || []) {
      if (!b.url) continue;
      const hit = urlIndex.get(b.url);
      if (hit) {
        const existing = next.groups[hit.gi]?.items?.[hit.bi];
        if (existing) {
          existing.title = existing.title || b.title;
          existing.desc = existing.desc || b.desc;
          existing.tags = Array.from(new Set([...(existing.tags || []), ...(b.tags || [])])).filter(Boolean);
          existing.updatedAt = new Date().toISOString();
          updated += 1;
        }
      } else {
        targetGroup.items.push(b);
        urlIndex.set(b.url, { gi: next.groups.indexOf(targetGroup), bi: targetGroup.items.length - 1 });
        added += 1;
      }
    }
  }

  next.groups = next.groups.map((g, idx) => normalizeGroup(g, idx));
  return { doc: next, added, updated };
}

async function importBookmarksHtml(file) {
  const text = await readFileAsText(file);
  const importedGroups = parseBookmarksHtmlToGroups(text);
  const merged = mergeImportedGroupsIntoDoc(state.doc, importedGroups);
  state.doc = merged.doc;
  setStatus(`导入完成：新增 ${merged.added}，更新 ${merged.updated}`, "ok");
  state.selectedUrls.clear();
  render();
}

function initEvents() {
  ui.searchInput.addEventListener("input", (e) => {
    state.searchQuery = e.target.value.trim();
    renderBookmarks();
  });

  ui.sortSelect.addEventListener("change", (e) => {
    state.sort = e.target.value;
    renderBookmarks();
  });

  ui.openConfigFile.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    openConfigFromFile(file).catch((err) => setStatus(err.message || "打开失败", "error"));
  });

  ui.importHtmlFile.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    importBookmarksHtml(file).catch((err) => setStatus(err.message || "导入失败", "error"));
  });

  ui.exportYamlBtn.addEventListener("click", () => exportYaml());
  ui.exportJsonBtn.addEventListener("click", () => exportJson());
  if (ui.saveToDbBtn) {
    ui.saveToDbBtn.addEventListener("click", () => {
      saveToDb().catch((e) => setStatus(e.message || "保存失败", "error"));
    });
  }

  if (ui.showDeletedToggle) {
    ui.showDeletedToggle.addEventListener("change", (e) => {
      state.showDeletedOnly = Boolean(e.target.checked);
      state.selectedUrls.clear();
      render();
    });
  }
  if (ui.selectAllBtn) {
    ui.selectAllBtn.addEventListener("click", () => {
      selectAllVisible();
      renderBookmarks();
    });
  }
  if (ui.clearSelectionBtn) {
    ui.clearSelectionBtn.addEventListener("click", () => {
      state.selectedUrls.clear();
      renderBookmarks();
    });
  }
  if (ui.deleteSelectedBtn) {
    ui.deleteSelectedBtn.addEventListener("click", () => {
      deleteSelected().catch((e) => setStatus(e.message || "删除失败", "error"));
    });
  }
  
  // 添加书签相关事件
  if (ui.addBookmarkBtn) {
    ui.addBookmarkBtn.addEventListener("click", () => {
      openAddModal();
    });
  }
  
  if (ui.closeAddModal) {
    ui.closeAddModal.addEventListener("click", closeAddModal);
  }
  
  if (ui.cancelAddBtn) {
    ui.cancelAddBtn.addEventListener("click", closeAddModal);
  }
  
  if (ui.confirmAddBtn) {
    ui.confirmAddBtn.addEventListener("click", () => {
      addBookmark();
    });
  }
}

async function saveToDb() {
  const res = await fetch("/api/bookmarks", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(state.doc),
  });
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try {
      const payload = await res.json();
      msg = payload?.detail || payload?.error || msg;
    } catch {
    }
    if (res.status === 401) msg = "需要鉴权：请重新打开 /admin.html 并在弹窗输入账号密码";
    throw new Error(msg);
  }
  setStatus("已保存到数据库", "ok");
}

function bootstrap() {
  ui.sortSelect.value = state.sort;
  if (ui.openViewLink) ui.openViewLink.setAttribute("href", "./index.html");
  initEvents();
  render();
  // 先检查登录态，再加载数据
  checkAuthAndShowUser().finally(() => {
    loadFromApi().catch((e) => setStatus(e.message || "加载失败", "error"));
  });
}

bootstrap();

function selectAllVisible() {
  const selected = getSelectedGroup();
  const baseList = selected
    ? selected.items.map((b) => ({ ...b, _groupName: selected.name }))
    : buildFlatBookmarks(state.doc);
  const filtered = baseList.filter((b) => isVisibleBookmark(b) && matchesQuery(b, state.searchQuery));
  const sorted = sortBookmarks(filtered, state.sort);
  for (const b of sorted) state.selectedUrls.add(b.url);
}

async function deleteSelected() {
  if (state.showDeletedOnly) return;
  const selected = getSelectedGroup();
  const baseList = selected
    ? selected.items.map((b) => ({ ...b, _groupName: selected.name }))
    : buildFlatBookmarks(state.doc);
  const filtered = baseList.filter((b) => isVisibleBookmark(b) && matchesQuery(b, state.searchQuery));
  const sorted = sortBookmarks(filtered, state.sort);
  const urls = sorted.filter((b) => state.selectedUrls.has(b.url)).map((b) => b.url);
  if (urls.length === 0) return;
  await deleteBookmarks(urls);
}

async function deleteBookmarks(urls) {
  const res = await fetch("/api/bookmarks/delete", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ urls }),
  });
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try {
      const payload = await res.json();
      msg = payload?.detail || payload?.error || msg;
    } catch {
    }
    if (res.status === 401) msg = "需要鉴权：请重新打开 /admin.html 并在弹窗输入账号密码";
    throw new Error(msg);
  }
  await loadFromApi();
  setStatus(`已删除 ${urls.length} 条`, "ok");
}
