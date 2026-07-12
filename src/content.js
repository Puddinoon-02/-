(async () => {
  const ROOT_ID = "prompt-sidebar-extension-root";
  const STORAGE_KEY = "promptSidebarState";
  const EXTENSION_VERSION = "0.4.11";
  const MOUNTING_ATTR = "data-prompt-sidebar-mounting";
  const CATEGORIES = [
    { id: "image", label: "图片" },
    { id: "video", label: "视频" }
  ];
  const VIEWS = [
    { id: "recent", label: "最近" },
    { id: "image", label: "图片" },
    { id: "video", label: "视频" },
    { id: "all", label: "全部" }
  ];
  const reduceMotion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
  const gsapApi = reduceMotion || typeof globalThis.gsap?.to !== "function" ? null : globalThis.gsap;
  const flipApi = reduceMotion || typeof globalThis.Flip?.getState !== "function" ? null : globalThis.Flip;
  const extensionApi = globalThis.chrome;
  const stylesheetUrl = extensionApi?.runtime?.getURL
    ? extensionApi.runtime.getURL("src/sidebar.css")
    : "src/sidebar.css";

  if (gsapApi && flipApi) {
    gsapApi.registerPlugin(flipApi);
  }

  const existingRoots = Array.from(document.querySelectorAll(`#${ROOT_ID}`));
  const currentRoot = existingRoots.find((root) => root.dataset.version === EXTENSION_VERSION);
  if (currentRoot) {
    existingRoots.filter((root) => root !== currentRoot).forEach((root) => root.remove());
    return;
  }

  if (document.documentElement.getAttribute(MOUNTING_ATTR) === EXTENSION_VERSION) {
    return;
  }

  document.documentElement.setAttribute(MOUNTING_ATTR, EXTENSION_VERSION);
  existingRoots.forEach((root) => root.remove());

  const defaultState = {
    side: "right",
    top: 160,
    theme: "light",
    pinnedOpen: false,
    prompts: [
      {
        id: "image-1",
        category: "image",
        title: "图片描述优化",
        content: "请帮我优化这段图片生成提示词，保留主体和构图，增强画面细节、光影、材质和风格一致性：",
        copyCount: 0,
        favorite: false,
        lastUsedAt: 0
      },
      {
        id: "image-2",
        category: "image",
        title: "参考图复刻",
        content: "请根据参考图生成提示词，准确描述主体、背景、镜头、色彩、光线和画面氛围，并避免出现文字、水印、畸形结构：",
        copyCount: 0,
        favorite: false,
        lastUsedAt: 0
      },
      {
        id: "video-1",
        category: "video",
        title: "视频运镜",
        content: "请把下面的画面描述改写成视频生成提示词，补充镜头运动、节奏、主体动作、场景变化和连续性要求：",
        copyCount: 0,
        favorite: false,
        lastUsedAt: 0
      },
      {
        id: "video-2",
        category: "video",
        title: "动作转移",
        content: "请生成动作转移视频提示词，让参考视频的动作节奏迁移到目标主体上，并保持身份、服装、产品位置和背景一致：",
        copyCount: 0,
        favorite: false,
        lastUsedAt: 0
      }
    ]
  };

  const host = document.createElement("div");
  host.id = ROOT_ID;
  host.dataset.version = EXTENSION_VERSION;
  host.style.visibility = "hidden";
  document.documentElement.appendChild(host);
  document.documentElement.removeAttribute(MOUNTING_ATTR);

  let state = normalizeState(await loadState());
  let activeView = "recent";
  let searchQuery = "";
  let editingId = null;
  let editorSnapshot = "";
  let discardEditorUntil = 0;
  let closeTimer = 0;
  let toastTimer = 0;
  let dragState = null;
  let promptDragState = null;
  let positionFrame = 0;
  let lastEditableTarget = null;
  let deletedPrompt = null;
  let pendingImport = null;

  const shadow = host.attachShadow({ mode: "open" });

  shadow.innerHTML = `
    <link rel="stylesheet" href="${stylesheetUrl}">
    <div class="shell" data-side="${state.side}">
      <button class="rail" type="button" title="拖动调整位置，悬停展开" aria-label="打开提示词">
        <span class="rail-mark" aria-hidden="true">✦</span>
        <span class="rail-text">提示词</span>
      </button>
      <template class="panel-template">
        <section class="panel" aria-label="提示词侧边条">
          <div class="library-view">
            <header class="header">
              <div class="brand-block">
                <h2>提示词</h2>
              </div>
              <div class="header-actions">
                <button class="icon-button add-button is-primary" type="button" title="添加提示词" aria-label="添加提示词"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12"></path></svg></button>
                <button class="icon-button more-button" type="button" title="更多" aria-label="更多设置" aria-expanded="false">•••</button>
                <div class="more-menu" hidden>
                  <button type="button" data-menu-action="toggle-pin"><span>固定展开</span><strong class="pin-status"></strong></button>
                  <button type="button" data-menu-action="toggle-theme"><span>切换主题</span><strong class="theme-status"></strong></button>
                  <button type="button" data-menu-action="switch-side"><span>移动到另一侧</span><strong class="side-status"></strong></button>
                  <div class="menu-divider"></div>
                  <button type="button" data-menu-action="export">导出备份</button>
                  <button type="button" data-menu-action="import">导入备份</button>
                </div>
                <input class="import-input" type="file" accept="application/json,.json" hidden>
              </div>
            </header>

            <div class="search-wrap">
              <span class="search-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"></circle><path d="m15.5 15.5 5 5"></path></svg></span>
              <input class="search-input" type="search" placeholder="搜索标题或内容" autocomplete="off" aria-label="搜索提示词">
            </div>

            <nav class="view-tabs" aria-label="提示词筛选"></nav>
            <div class="prompt-list"></div>
          </div>

          <form class="editor" hidden>
            <header class="editor-header">
              <button class="back-button" type="button" aria-label="返回"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m12.5 4.5-5.5 5.5 5.5 5.5"></path></svg></button>
              <h2 class="editor-title">新建提示词</h2>
            </header>
            <div class="editor-fields">
              <label>
                <span>标题</span>
                <input class="title-input" type="text" maxlength="40" placeholder="例如：周报总结">
              </label>
              <label>
                <span>分类</span>
                <div class="category-picker">
                  <button class="category-picker-button" type="button" aria-haspopup="listbox" aria-expanded="false">
                    <span class="category-picker-label">图片</span>
                    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 7.5 5 5 5-5"></path></svg>
                  </button>
                  <div class="category-picker-menu" role="listbox" hidden>
                    <button type="button" role="option" data-category-value="image">图片</button>
                    <button type="button" role="option" data-category-value="video">视频</button>
                  </div>
                  <select class="category-input" hidden tabindex="-1" aria-hidden="true">
                    <option value="image">图片</option>
                    <option value="video">视频</option>
                  </select>
                </div>
              </label>
              <label>
                <span>提示词内容</span>
                <textarea class="content-input" rows="10" placeholder="写下要保存的提示词模板"></textarea>
                <small class="character-count">0 字</small>
              </label>
            </div>
            <div class="editor-actions">
              <button class="secondary-button cancel-button" type="button">取消</button>
              <button class="primary-button" type="submit">保存</button>
            </div>
          </form>

          <div class="toast" role="status" aria-live="polite" hidden>
            <span class="toast-message"></span>
            <button class="toast-action" type="button" hidden></button>
          </div>

          <div class="dialog-backdrop" hidden>
            <section class="import-dialog" role="dialog" aria-modal="true" aria-labelledby="import-dialog-title">
              <h3 id="import-dialog-title">导入备份</h3>
              <p class="import-summary"></p>
              <div class="import-details"></div>
              <div class="dialog-actions">
                <button class="secondary-button import-cancel" type="button">取消</button>
                <button class="secondary-button import-merge" type="button">合并</button>
                <button class="primary-button import-replace" type="button">全部替换</button>
              </div>
            </section>
          </div>
        </section>
      </template>
    </div>
  `;

  const shell = shadow.querySelector(".shell");
  const stylesheetLink = shadow.querySelector("link[rel='stylesheet']");
  const panelTemplate = shadow.querySelector(".panel-template");
  const rail = shadow.querySelector(".rail");
  let panel = null;
  let list = null;
  let addButton = null;
  let moreButton = null;
  let moreMenu = null;
  let importInput = null;
  let searchInput = null;
  let viewTabs = null;
  let editor = null;
  let editorTitle = null;
  let categoryInput = null;
  let categoryPickerButton = null;
  let categoryPickerMenu = null;
  let categoryPickerLabel = null;
  let titleInput = null;
  let contentInput = null;
  let characterCount = null;
  let toast = null;
  let importBackdrop = null;

  applyPosition();
  revealWhenStylesReady();

  document.addEventListener("focusin", rememberEditableTarget, true);
  window.addEventListener("keydown", handleGlobalShortcut, true);
  extensionApi?.storage?.onChanged?.addListener(handleStorageChange);
  window.addEventListener("resize", () => {
    state.top = clampTop(state.top);
    applyPosition();
    saveState();
  });
  shell.addEventListener("pointerleave", scheduleClose);
  rail.addEventListener("pointerdown", startDrag);
  rail.addEventListener("pointermove", openPanelFromRailMove);
  rail.addEventListener("pointermove", moveDrag);
  rail.addEventListener("pointerup", endDrag);
  rail.addEventListener("pointercancel", endDrag);

  function normalizeState(value) {
    const saved = value && typeof value === "object" ? value : {};
    const prompts = Array.isArray(saved.prompts) ? saved.prompts : defaultState.prompts;
    return {
      side: saved.side === "left" ? "left" : "right",
      top: clampTop(Number.isFinite(saved.top) ? saved.top : defaultState.top),
      theme: saved.theme === "dark" ? "dark" : "light",
      pinnedOpen: saved.pinnedOpen === true,
      prompts: prompts
        .filter((item) => item && typeof item.content === "string")
        .map((item) => ({
          id: String(item.id || createId()),
          category: normalizeCategory(item.category, item),
          title: String(item.title || "未命名提示词"),
          content: item.content,
          copyCount: Math.max(0, Number.isFinite(item.copyCount) ? item.copyCount : 0),
          favorite: item.favorite === true,
          lastUsedAt: Math.max(0, Number.isFinite(item.lastUsedAt) ? item.lastUsedAt : 0)
        }))
    };
  }

  function normalizeCategory(category, prompt = null) {
    if (CATEGORIES.some((item) => item.id === category)) {
      return category;
    }
    const text = `${prompt?.title || ""} ${prompt?.content || ""}`;
    return /视频|运镜|镜头|动作|帧|video/i.test(text) ? "video" : "image";
  }

  async function loadState() {
    try {
      if (extensionApi?.storage?.local) {
        const result = await extensionApi.storage.local.get(STORAGE_KEY);
        return result[STORAGE_KEY];
      }
    } catch {}
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY));
    } catch {
      return null;
    }
  }

  async function saveState() {
    if (extensionApi?.storage?.local) {
      await extensionApi.storage.local.set({ [STORAGE_KEY]: state });
      return;
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function handleStorageChange(changes, areaName) {
    const changedState = changes?.[STORAGE_KEY]?.newValue;
    if (areaName !== "local" || !changedState) return;

    const nextState = normalizeState(changedState);
    if (JSON.stringify(nextState) === JSON.stringify(state)) return;

    const flipState = capturePromptFlipState();
    state = nextState;
    applyPosition();
    if (panel) {
      renderPrompts(flipState);
      updateMenuStatus();
      refreshUseButtons();
      showToast("提示词已从其他页面同步更新");
    }
  }

  function ensurePanel() {
    if (panel) return;
    shell.appendChild(panelTemplate.content.cloneNode(true));
    panel = shadow.querySelector(".panel");
    list = shadow.querySelector(".prompt-list");
    addButton = shadow.querySelector(".add-button");
    moreButton = shadow.querySelector(".more-button");
    moreMenu = shadow.querySelector(".more-menu");
    importInput = shadow.querySelector(".import-input");
    searchInput = shadow.querySelector(".search-input");
    viewTabs = shadow.querySelector(".view-tabs");
    editor = shadow.querySelector(".editor");
    editorTitle = shadow.querySelector(".editor-title");
    categoryInput = shadow.querySelector(".category-input");
    categoryPickerButton = shadow.querySelector(".category-picker-button");
    categoryPickerMenu = shadow.querySelector(".category-picker-menu");
    categoryPickerLabel = shadow.querySelector(".category-picker-label");
    titleInput = shadow.querySelector(".title-input");
    contentInput = shadow.querySelector(".content-input");
    characterCount = shadow.querySelector(".character-count");
    toast = shadow.querySelector(".toast");
    importBackdrop = shadow.querySelector(".dialog-backdrop");

    panel.addEventListener("pointerenter", openPanel);
    panel.addEventListener("focusin", openPanel);
    panel.addEventListener("click", handlePanelClick);
    addButton.addEventListener("click", () => openEditor());
    moreButton.addEventListener("click", toggleMoreMenu);
    importInput.addEventListener("change", prepareImport);
    searchInput.addEventListener("input", () => {
      searchQuery = searchInput.value.trim().toLocaleLowerCase();
      renderPrompts();
    });
    editor.addEventListener("submit", savePrompt);
    editor.addEventListener("input", handleEditorInput);
    editor.addEventListener("paste", handleEditorPaste, true);
    editor.addEventListener("keydown", handleEditorShortcut);
    categoryPickerButton.addEventListener("keydown", handleCategoryPickerKeydown);
    window.addEventListener("paste", handleEditorPaste, true);
    list.addEventListener("click", handlePromptAction);
    list.addEventListener("dragstart", handlePromptDragStart);
    list.addEventListener("dragover", handlePromptDragOver);
    list.addEventListener("drop", handlePromptDrop);
    list.addEventListener("dragend", handlePromptDragEnd);

    renderViewTabs();
    applyTheme();
    renderPrompts();
    updateMenuStatus();
    queuePanelPositionUpdate();
  }

  function renderViewTabs() {
    viewTabs.innerHTML = "";
    for (const view of VIEWS) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.view = view.id;
      button.textContent = view.label;
      button.className = view.id === activeView ? "is-active" : "";
      button.setAttribute("aria-pressed", String(view.id === activeView));
      viewTabs.appendChild(button);
    }
  }

  function getVisiblePrompts() {
    let prompts = [...state.prompts];
    if (activeView === "recent") prompts = prompts.filter((prompt) => prompt.lastUsedAt > 0).sort((a, b) => b.lastUsedAt - a.lastUsedAt || b.copyCount - a.copyCount);
    if (activeView === "image" || activeView === "video") prompts = prompts.filter((prompt) => prompt.category === activeView);
    if (searchQuery) {
      prompts = prompts.filter((prompt) => `${prompt.title}\n${prompt.content}`.toLocaleLowerCase().includes(searchQuery));
    }
    return prompts;
  }

  function renderPrompts(previousFlipState = null) {
    if (!list) return;
    const flipState = previousFlipState || capturePromptFlipState();
    const prompts = getVisiblePrompts();
    const canReorder = activeView !== "recent" && !searchQuery;
    list.innerHTML = "";
    if (!prompts.length) {
      const empty = document.createElement("div");
      empty.className = "empty";
      empty.dataset.flipId = "empty";
      empty.innerHTML = `<span>${searchQuery ? "没有匹配的提示词" : activeView === "recent" ? "还没有最近使用记录" : "这个分类还没有提示词"}</span>`;
      list.appendChild(empty);
    } else {
      const fragment = document.createDocumentFragment();
      for (const prompt of prompts) fragment.appendChild(createPromptCard(prompt, canReorder));
      list.appendChild(fragment);
    }
    closeCardMenus();
    queuePanelPositionUpdate();
    animatePromptListChange(flipState);
  }

  function createPromptCard(prompt, canReorder) {
    const category = CATEGORIES.find((item) => item.id === prompt.category);
    const card = document.createElement("article");
    card.className = "prompt-card";
    card.dataset.id = prompt.id;
    card.dataset.category = prompt.category;
    card.dataset.flipId = `prompt-${prompt.id}`;
    card.draggable = canReorder;
    card.innerHTML = `
      <div class="card-head">
        <div class="card-title-row">
          <span class="drag-handle" title="${canReorder ? "拖动排序" : "最近视图按时间和使用次数排序"}" aria-hidden="true">⋮⋮</span>
          <div class="card-title-block"><h3></h3><span class="category-badge">${category?.label || "图片"}</span></div>
        </div>
        <div class="card-actions">
          <button class="more-card-button" type="button" data-action="card-menu" title="更多操作" aria-label="更多操作" aria-expanded="false">•••</button>
          <div class="card-menu" hidden>
            <button type="button" data-action="edit">编辑</button>
            <button type="button" data-action="duplicate">创建副本</button>
            <button class="danger-action" type="button" data-action="delete">删除</button>
          </div>
        </div>
      </div>
      <p></p>
      <div class="card-footer">
        <button class="use-button" type="button" data-action="use"><span class="use-button-label">${getInsertTarget() ? "插入到输入框" : "复制提示词"}</span></button>
      </div>`;
    card.querySelector("h3").textContent = prompt.title;
    const preview = card.querySelector("p");
    preview.textContent = prompt.content;
    preview.title = prompt.content;
    return card;
  }

  async function handlePromptAction(event) {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const card = button.closest(".prompt-card");
    const prompt = state.prompts.find((item) => item.id === card?.dataset.id);
    if (!prompt) return;
    const action = button.dataset.action;

    if (action === "card-menu") {
      const menu = card.querySelector(".card-menu");
      const willOpen = menu.hidden;
      closeCardMenus();
      menu.hidden = !willOpen;
      button.setAttribute("aria-expanded", String(willOpen));
      return;
    }
    closeCardMenus();

    if (action === "use") {
      const inserted = insertIntoCurrentTarget(prompt.content);
      if (!inserted) await copyText(prompt.content);
      prompt.copyCount = (prompt.copyCount || 0) + 1;
      prompt.lastUsedAt = Date.now();
      await saveState();
      animateUseSuccess(button, card, inserted ? "已插入" : "已复制");
      showToast(inserted ? "已插入到当前输入框" : "已复制到剪贴板");
      return;
    }
    if (action === "edit") return openEditor(prompt);
    if (action === "duplicate") {
      const index = state.prompts.findIndex((item) => item.id === prompt.id);
      state.prompts.splice(index + 1, 0, { ...prompt, id: createId(), title: `${prompt.title} 副本`, favorite: false, lastUsedAt: 0, copyCount: 0 });
      await saveState();
      renderPrompts();
      showToast("已创建副本");
      return;
    }
    if (action === "delete") await deletePrompt(prompt, card);
  }

  async function deletePrompt(prompt, card) {
    const index = state.prompts.findIndex((item) => item.id === prompt.id);
    if (index < 0) return;
    const flipState = capturePromptFlipState();
    await animatePromptCardExit(card);
    deletedPrompt = { prompt: { ...prompt }, index };
    state.prompts.splice(index, 1);
    await saveState();
    renderPrompts(flipState);
    showToast(`已删除“${prompt.title}”`, "撤销", undoDelete, 5000);
  }

  async function undoDelete() {
    if (!deletedPrompt) return;
    const { prompt, index } = deletedPrompt;
    deletedPrompt = null;
    state.prompts.splice(Math.min(index, state.prompts.length), 0, prompt);
    await saveState();
    renderPrompts();
    showToast("已恢复提示词");
  }

  function openEditor(prompt = null) {
    ensurePanel();
    closeMoreMenu();
    editingId = prompt?.id || null;
    discardEditorUntil = 0;
    editorTitle.textContent = prompt ? "编辑提示词" : "新建提示词";
    categoryInput.value = prompt?.category || CATEGORIES[0].id;
    syncCategoryPicker();
    titleInput.value = prompt?.title || "";
    contentInput.value = prompt?.content || "";
    editorSnapshot = getEditorSnapshot();
    editor.hidden = false;
    panel.classList.add("is-editing");
    updateCharacterCount();
    openPanel();
    queuePanelPositionUpdate();
    titleInput.focus();
  }

  function closeEditor(force = false) {
    if (!editor || editor.hidden) return true;
    if (!force && getEditorSnapshot() !== editorSnapshot && Date.now() > discardEditorUntil) {
      discardEditorUntil = Date.now() + 2600;
      showToast("修改尚未保存，再次点击返回可放弃", "", null, 2600);
      return false;
    }
    editingId = null;
    discardEditorUntil = 0;
    editor.hidden = true;
    editor.reset();
    panel.classList.remove("is-editing");
    queuePanelPositionUpdate();
    return true;
  }

  function getEditorSnapshot() {
    return JSON.stringify([titleInput?.value || "", categoryInput?.value || "", contentInput?.value || ""]);
  }

  async function savePrompt(event) {
    event.preventDefault();
    const wasEditing = Boolean(editingId);
    const title = titleInput.value.trim() || "未命名提示词";
    const category = normalizeCategory(categoryInput.value);
    const content = contentInput.value.trim();
    if (!content) {
      contentInput.focus();
      showToast("请填写提示词内容");
      return;
    }
    if (editingId) {
      state.prompts = state.prompts.map((item) => item.id === editingId ? { ...item, category, title, content } : item);
    } else {
      state.prompts.unshift({ id: createId(), category, title, content, copyCount: 0, favorite: false, lastUsedAt: 0 });
    }
    await saveState();
    closeEditor(true);
    renderPrompts();
    showToast(wasEditing ? "修改已保存" : "提示词已添加");
  }

  function updateCharacterCount() {
    if (characterCount) characterCount.textContent = `${contentInput.value.length} 字`;
  }

  function handleEditorInput() {
    discardEditorUntil = 0;
    updateCharacterCount();
  }

  function handleEditorShortcut(event) {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      editor.requestSubmit();
    }
    if (event.key === "Escape") {
      event.preventDefault();
      if (categoryPickerMenu && !categoryPickerMenu.hidden) {
        closeCategoryPicker();
        categoryPickerButton.focus();
        return;
      }
      closeEditor();
    }
  }

  function handleCategoryPickerKeydown(event) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      openCategoryPicker();
      categoryPickerMenu.querySelector("button[role='option']")?.focus();
    }
  }

  function openCategoryPicker() {
    categoryPickerMenu.hidden = false;
    categoryPickerButton.setAttribute("aria-expanded", "true");
  }

  function closeCategoryPicker() {
    if (!categoryPickerMenu) return;
    categoryPickerMenu.hidden = true;
    categoryPickerButton?.setAttribute("aria-expanded", "false");
  }

  function toggleCategoryPicker() {
    if (categoryPickerMenu.hidden) openCategoryPicker();
    else closeCategoryPicker();
  }

  function selectCategory(value) {
    discardEditorUntil = 0;
    categoryInput.value = normalizeCategory(value);
    categoryInput.dispatchEvent(new Event("change", { bubbles: true }));
    syncCategoryPicker();
    closeCategoryPicker();
    categoryPickerButton.focus();
  }

  function syncCategoryPicker() {
    if (!categoryPickerLabel) return;
    const category = CATEGORIES.find((item) => item.id === categoryInput.value) || CATEGORIES[0];
    categoryPickerLabel.textContent = category.label;
    categoryPickerMenu?.querySelectorAll("button[data-category-value]").forEach((button) => {
      const selected = button.dataset.categoryValue === category.id;
      button.classList.toggle("is-selected", selected);
      button.setAttribute("aria-selected", String(selected));
    });
  }

  function handleEditorPaste(event) {
    const target = getEditorTextField(event);
    if (!target) return;
    const text = event.clipboardData?.getData("text/plain");
    if (!text) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    insertTextAtSelection(target, text);
  }

  function getEditorTextField(event) {
    const path = typeof event.composedPath === "function" ? event.composedPath() : [];
    return path.find((item) => item === titleInput || item === contentInput) || null;
  }

  function insertTextAtSelection(field, text) {
    const start = field.selectionStart ?? field.value.length;
    const end = field.selectionEnd ?? field.value.length;
    field.setRangeText(text, start, end, "end");
    field.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertFromPaste", data: text }));
  }

  function rememberEditableTarget(event) {
    if (isEditableTarget(event.target)) lastEditableTarget = event.target;
  }

  function isEditableTarget(target) {
    if (!target || target === host || !target.isConnected || target.disabled || target.readOnly) return false;
    return target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && /^(text|search|url|tel|email|password)$/i.test(target.type)) || target.isContentEditable;
  }

  function getInsertTarget() {
    const active = document.activeElement;
    if (isEditableTarget(active)) lastEditableTarget = active;
    return isEditableTarget(lastEditableTarget) ? lastEditableTarget : null;
  }

  function insertIntoCurrentTarget(text) {
    const target = getInsertTarget();
    if (!target) return false;
    target.focus();
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      const start = target.selectionStart ?? target.value.length;
      const end = target.selectionEnd ?? target.value.length;
      target.setRangeText(text, start, end, "end");
      target.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
      target.dispatchEvent(new Event("change", { bubbles: true }));
      flashInsertTarget(target);
      return true;
    }
    if (target.isContentEditable) {
      const selection = document.getSelection();
      if (!selection?.rangeCount || !target.contains(selection.anchorNode)) {
        const range = document.createRange();
        range.selectNodeContents(target);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      document.execCommand("insertText", false, text);
      target.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
      flashInsertTarget(target);
      return true;
    }
    return false;
  }

  function flashInsertTarget(target) {
    const previous = target.style.boxShadow;
    target.style.boxShadow = "0 0 0 3px rgba(34, 184, 214, .3)";
    window.setTimeout(() => { if (target.isConnected) target.style.boxShadow = previous; }, 850);
  }

  function handlePanelClick(event) {
    if (!event.target.closest(".category-picker")) closeCategoryPicker();
    if (event.target.closest(".category-picker-button")) {
      toggleCategoryPicker();
      return;
    }
    const categoryOption = event.target.closest("button[data-category-value]");
    if (categoryOption) {
      selectCategory(categoryOption.dataset.categoryValue);
      return;
    }
    const viewButton = event.target.closest("button[data-view]");
    if (viewButton) {
      activeView = viewButton.dataset.view;
      renderViewTabs();
      renderPrompts();
      return;
    }
    const menuAction = event.target.closest("button[data-menu-action]")?.dataset.menuAction;
    if (menuAction) handleMenuAction(menuAction);
    if (event.target.closest(".back-button, .cancel-button")) closeEditor();
    if (event.target === importBackdrop) closeImportDialog();
    if (event.target.closest(".import-cancel")) closeImportDialog();
    if (event.target.closest(".import-merge")) applyImport("merge");
    if (event.target.closest(".import-replace")) applyImport("replace");
    if (!event.target.closest(".more-button, .more-menu")) closeMoreMenu();
  }

  function toggleMoreMenu(event) {
    event.stopPropagation();
    const willOpen = moreMenu.hidden;
    closeCardMenus();
    moreMenu.hidden = !willOpen;
    moreButton.setAttribute("aria-expanded", String(willOpen));
    updateMenuStatus();
  }

  function closeMoreMenu() {
    if (!moreMenu) return;
    moreMenu.hidden = true;
    moreButton?.setAttribute("aria-expanded", "false");
  }

  function closeCardMenus() {
    list?.querySelectorAll(".card-menu:not([hidden])").forEach((menu) => { menu.hidden = true; });
    list?.querySelectorAll(".more-card-button[aria-expanded='true']").forEach((button) => button.setAttribute("aria-expanded", "false"));
  }

  async function handleMenuAction(action) {
    if (action === "toggle-pin") {
      state.pinnedOpen = !state.pinnedOpen;
      shell.classList.toggle("is-pinned", state.pinnedOpen);
      await saveState();
      showToast(state.pinnedOpen ? "面板已固定展开" : "已取消固定展开");
    }
    if (action === "toggle-theme") {
      state.theme = state.theme === "dark" ? "light" : "dark";
      applyTheme();
      await saveState();
    }
    if (action === "switch-side") {
      state.side = state.side === "left" ? "right" : "left";
      applyPosition();
      await saveState();
    }
    if (action === "export") exportState();
    if (action === "import") importInput.click();
    updateMenuStatus();
    closeMoreMenu();
  }

  function updateMenuStatus() {
    if (!panel) return;
    shadow.querySelector(".pin-status").textContent = state.pinnedOpen ? "开" : "关";
    shadow.querySelector(".theme-status").textContent = state.theme === "dark" ? "深色" : "浅色";
    shadow.querySelector(".side-status").textContent = state.side === "left" ? "当前左侧" : "当前右侧";
  }

  function applyTheme() {
    host.dataset.theme = state.theme;
  }

  function applyPosition() {
    state.top = clampTop(state.top);
    host.style.setProperty("--prompt-sidebar-top", `${state.top}px`);
    shell.dataset.side = state.side;
    shell.classList.toggle("is-pinned", state.pinnedOpen);
    applyTheme();
    updateMenuStatus();
    queuePanelPositionUpdate();
  }

  function exportState() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `prompt-sidebar-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
    showToast("备份已导出");
  }

  async function prepareImport(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const raw = JSON.parse(await file.text());
      const imported = normalizeState(raw);
      const currentIds = new Set(state.prompts.map((prompt) => prompt.id));
      const overwriteCount = imported.prompts.filter((prompt) => currentIds.has(prompt.id)).length;
      pendingImport = { state: imported, newCount: imported.prompts.length - overwriteCount, overwriteCount };
      shadow.querySelector(".import-summary").textContent = `备份中包含 ${imported.prompts.length} 条提示词。`;
      shadow.querySelector(".import-details").innerHTML = `<span>新增 <strong>${pendingImport.newCount}</strong> 条</span><span>同 ID 更新 <strong>${overwriteCount}</strong> 条</span><span>当前已有 <strong>${state.prompts.length}</strong> 条</span>`;
      openPanel();
      importBackdrop.hidden = false;
      closeMoreMenu();
    } catch {
      showToast("导入失败：请选择有效的备份文件");
    }
  }

  async function applyImport(mode) {
    if (!pendingImport) return;
    if (mode === "replace") {
      state = pendingImport.state;
    } else {
      const importedById = new Map(pendingImport.state.prompts.map((prompt) => [prompt.id, prompt]));
      const merged = state.prompts.map((prompt) => importedById.get(prompt.id) || prompt);
      const currentIds = new Set(state.prompts.map((prompt) => prompt.id));
      merged.push(...pendingImport.state.prompts.filter((prompt) => !currentIds.has(prompt.id)));
      state.prompts = merged;
    }
    pendingImport = null;
    await saveState();
    applyPosition();
    closeEditor(true);
    closeImportDialog();
    renderPrompts();
    showToast(mode === "replace" ? "备份已全部替换" : "备份已合并");
  }

  function closeImportDialog() {
    if (importBackdrop) importBackdrop.hidden = true;
    pendingImport = null;
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.left = "-9999px";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      textarea.remove();
    }
  }

  function showToast(message, actionLabel = "", action = null, duration = 1800) {
    if (!toast) return;
    clearTimeout(toastTimer);
    const actionButton = toast.querySelector(".toast-action");
    toast.querySelector(".toast-message").textContent = message;
    actionButton.hidden = !actionLabel;
    actionButton.textContent = actionLabel;
    actionButton.onclick = action ? async () => { await action(); } : null;
    toast.hidden = false;
    toastTimer = window.setTimeout(() => { toast.hidden = true; }, duration);
  }

  function canAnimate() { return Boolean(gsapApi); }
  function canFlip() { return Boolean(gsapApi && flipApi); }

  function capturePromptFlipState() {
    if (!canFlip() || !list) return null;
    const targets = list.querySelectorAll("[data-flip-id]");
    if (!targets.length) return null;
    try { return flipApi.getState(targets); } catch { return null; }
  }

  function animatePromptListChange(flipState) {
    if (!list) return;
    if (canFlip() && flipState) {
      try {
        flipApi.from(flipState, {
          absolute: true,
          duration: 0.22,
          ease: "power2.out",
          nested: true,
          prune: true,
          onEnter: (elements) => gsapApi.fromTo(elements, { opacity: 0, y: 7 }, { opacity: 1, y: 0, duration: 0.16, ease: "power2.out" }),
          onLeave: (elements) => gsapApi.to(elements, { opacity: 0, x: -8, duration: 0.12, ease: "power2.in" })
        });
        return;
      } catch {}
    }
    if (canAnimate()) {
      gsapApi.fromTo(list.querySelectorAll(".prompt-card, .empty"), { opacity: 0, y: 6 }, { opacity: 1, y: 0, duration: 0.18, stagger: 0.012, ease: "power2.out", overwrite: true });
    }
  }

  function animatePromptCardExit(card) {
    if (!canAnimate() || !card) return Promise.resolve();
    return new Promise((resolve) => gsapApi.to(card, { opacity: 0, x: -14, height: 0, marginBottom: 0, duration: 0.18, ease: "power2.in", overwrite: true, onComplete: resolve }));
  }

  function animateUseSuccess(button, card, label) {
    const buttonLabel = button.querySelector(".use-button-label");
    const original = buttonLabel?.textContent || button.textContent;
    if (buttonLabel) buttonLabel.textContent = label;
    button.classList.add("is-success");
    window.setTimeout(() => {
      button.classList.remove("is-success");
      if (buttonLabel?.textContent === label) buttonLabel.textContent = original;
    }, 850);
    if (canAnimate() && card) gsapApi.fromTo(card, { scale: 1 }, { scale: 1.008, duration: 0.1, yoyo: true, repeat: 1, ease: "power2.out" });
  }

  function openPanel() {
    if (host.style.visibility === "hidden") return;
    ensurePanel();
    clearTimeout(closeTimer);
    const wasOpen = shell.classList.contains("is-open");
    shell.classList.add("is-open");
    refreshUseButtons();
    if (!wasOpen) animatePanelOpen();
    queuePanelPositionUpdate();
  }

  function closePanel() {
    if (!shell.classList.contains("is-open") || state.pinnedOpen || !editor?.hidden || !importBackdrop?.hidden) return;
    closeMoreMenu();
    closeCardMenus();
    if (!canAnimate() || !panel) {
      shell.classList.remove("is-open");
      return;
    }
    const x = state.side === "left" ? -10 : 10;
    gsapApi.killTweensOf(panel);
    gsapApi.to(panel, { opacity: 0, x, duration: 0.14, ease: "power2.in", overwrite: true, onComplete: () => {
      shell.classList.remove("is-open");
      gsapApi.set(panel, { clearProps: "opacity,transform" });
    }});
  }

  function animatePanelOpen() {
    if (!canAnimate() || !panel) return;
    const x = state.side === "left" ? -10 : 10;
    gsapApi.killTweensOf(panel);
    gsapApi.fromTo(panel, { opacity: 0, x }, { opacity: 1, x: 0, duration: 0.17, ease: "power3.out", overwrite: true, onComplete: () => gsapApi.set(panel, { clearProps: "opacity,transform" }) });
  }

  function scheduleClose() {
    clearTimeout(closeTimer);
    if (promptDragState || state.pinnedOpen) return;
    closeTimer = window.setTimeout(closePanel, 320);
  }

  function openPanelFromRailMove(event) {
    if (dragState || event.buttons !== 0 || !event.isTrusted || !hasPointerMotion(event) || shell.classList.contains("is-open")) return;
    openPanel();
  }

  function refreshUseButtons() {
    const label = getInsertTarget() ? "插入到输入框" : "复制提示词";
    list?.querySelectorAll(".use-button").forEach((button) => {
      const buttonLabel = button.querySelector(".use-button-label");
      if (!button.classList.contains("is-success") && buttonLabel) buttonLabel.textContent = label;
    });
  }

  function handleGlobalShortcut(event) {
    if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLocaleLowerCase() === "p") {
      event.preventDefault();
      openPanel();
      searchInput?.focus();
      return;
    }
    if (event.key === "Escape" && shell.classList.contains("is-open")) {
      if (!importBackdrop?.hidden) return closeImportDialog();
      if (!editor?.hidden) return closeEditor();
      if (!moreMenu?.hidden) return closeMoreMenu();
      if (state.pinnedOpen) return;
      closePanel();
    }
  }

  function handlePromptDragStart(event) {
    const card = event.target.closest(".prompt-card");
    if (!card?.draggable || event.target.closest("button")) {
      event.preventDefault();
      return;
    }
    promptDragState = { id: card.dataset.id };
    clearTimeout(closeTimer);
    shell.classList.add("is-open", "is-sorting-prompts");
    card.classList.add("is-dragging");
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", card.dataset.id);
    }
  }

  function handlePromptDragOver(event) {
    if (!promptDragState) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    list.querySelectorAll(".is-drop-before, .is-drop-after").forEach((item) => item.classList.remove("is-drop-before", "is-drop-after"));
    const card = event.target.closest(".prompt-card");
    if (card && card.dataset.id !== promptDragState.id) {
      const rect = card.getBoundingClientRect();
      card.classList.add(event.clientY > rect.top + rect.height / 2 ? "is-drop-after" : "is-drop-before");
    }
    const rect = list.getBoundingClientRect();
    if (event.clientY < rect.top + 36) list.scrollTop -= 10;
    if (event.clientY > rect.bottom - 36) list.scrollTop += 10;
  }

  async function handlePromptDrop(event) {
    if (!promptDragState) return;
    event.preventDefault();
    const card = event.target.closest(".prompt-card");
    const draggedIndex = state.prompts.findIndex((prompt) => prompt.id === promptDragState.id);
    if (draggedIndex < 0) return;
    const [dragged] = state.prompts.splice(draggedIndex, 1);
    if (card?.dataset.id === dragged.id) {
      state.prompts.splice(draggedIndex, 0, dragged);
    } else if (card) {
      const targetIndex = state.prompts.findIndex((prompt) => prompt.id === card.dataset.id);
      const rect = card.getBoundingClientRect();
      state.prompts.splice(Math.max(0, targetIndex) + (event.clientY > rect.top + rect.height / 2 ? 1 : 0), 0, dragged);
    } else {
      state.prompts.push(dragged);
    }
    await saveState();
    renderPrompts();
    showToast("顺序已更新");
  }

  function handlePromptDragEnd() {
    promptDragState = null;
    shell.classList.remove("is-sorting-prompts");
    list?.querySelectorAll(".is-dragging, .is-drop-before, .is-drop-after").forEach((card) => card.classList.remove("is-dragging", "is-drop-before", "is-drop-after"));
  }

  function startDrag(event) {
    const railRect = rail.getBoundingClientRect();
    dragState = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      offsetX: event.clientX - railRect.left,
      offsetY: event.clientY - railRect.top,
      railWidth: railRect.width,
      currentLeft: railRect.left,
      currentTop: state.top,
      moved: false
    };
    host.style.setProperty("--prompt-sidebar-drag-left", `${railRect.left}px`);
    rail.setPointerCapture(event.pointerId);
    rail.classList.add("is-dragging");
    shell.classList.add("is-dragging");
    event.preventDefault();
  }

  function moveDrag(event) {
    if (!dragState || dragState.pointerId !== event.pointerId) return;
    if (Math.abs(event.clientX - dragState.startX) + Math.abs(event.clientY - dragState.startY) > 4) dragState.moved = true;
    if (!dragState.moved) return;
    const dragLeft = clampDragLeft(event.clientX - dragState.offsetX, dragState.railWidth);
    state.top = clampTop(event.clientY - dragState.offsetY);
    dragState.currentLeft = dragLeft;
    dragState.currentTop = state.top;
    host.style.setProperty("--prompt-sidebar-top", `${state.top}px`);
    host.style.setProperty("--prompt-sidebar-drag-left", `${dragLeft}px`);
    shell.classList.remove("is-open");
    shell.classList.toggle("will-snap-left", dragLeft + dragState.railWidth / 2 < window.innerWidth / 2);
    shell.classList.toggle("will-snap-right", dragLeft + dragState.railWidth / 2 >= window.innerWidth / 2);
    event.preventDefault();
  }

  async function endDrag(event) {
    if (!dragState || dragState.pointerId !== event.pointerId) return;
    if (rail.hasPointerCapture(event.pointerId)) rail.releasePointerCapture(event.pointerId);
    rail.classList.remove("is-dragging");
    shell.classList.remove("is-dragging", "will-snap-left", "will-snap-right");
    if (dragState.moved) {
      state.top = clampTop(dragState.currentTop);
      state.side = dragState.currentLeft + dragState.railWidth / 2 < window.innerWidth / 2 ? "left" : "right";
      await saveState();
      applyPosition();
      rail.classList.add("is-snapped");
      window.setTimeout(() => rail.classList.remove("is-snapped"), 360);
    } else {
      openPanel();
    }
    dragState = null;
  }

  function revealWhenStylesReady() {
    let revealed = false;
    const reveal = () => {
      if (revealed) return;
      revealed = true;
      requestAnimationFrame(() => requestAnimationFrame(() => {
        host.style.visibility = "";
        queuePanelPositionUpdate();
      }));
    };
    if (!stylesheetLink) return reveal();
    stylesheetLink.addEventListener("load", reveal, { once: true });
    stylesheetLink.addEventListener("error", reveal, { once: true });
    window.setTimeout(reveal, 3000);
  }

  function queuePanelPositionUpdate() {
    cancelAnimationFrame(positionFrame);
    positionFrame = requestAnimationFrame(updatePanelPosition);
  }

  function updatePanelPosition() {
    if (!panel) return;
    const margin = 16;
    const panelHeight = Math.min(panel.offsetHeight || 0, window.innerHeight - margin * 2);
    const maxPanelTop = Math.max(margin, window.innerHeight - panelHeight - margin);
    const panelTop = Math.min(Math.max(state.top, margin), maxPanelTop);
    host.style.setProperty("--prompt-sidebar-panel-offset", `${panelTop - state.top}px`);
  }

  function clampTop(value) {
    const maxTop = Math.max(24, window.innerHeight - 104);
    return Math.min(Math.max(24, value), maxTop);
  }

  function clampDragLeft(value, railWidth) {
    return Math.min(Math.max(0, value), Math.max(0, window.innerWidth - railWidth));
  }

  function hasPointerMotion(event) {
    return Math.abs(event.movementX || 0) + Math.abs(event.movementY || 0) > 0;
  }

  function createId() {
    return crypto.randomUUID ? crypto.randomUUID() : `prompt-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }
})();
