(async () => {
  const ROOT_ID = "prompt-sidebar-extension-root";
  const STORAGE_KEY = "promptSidebarState";
  const EXTENSION_VERSION = "0.2.1";
  const MOUNTING_ATTR = "data-prompt-sidebar-mounting";
  const CATEGORIES = [
    { id: "image", label: "图片" },
    { id: "video", label: "视频" }
  ];
  const extensionApi = globalThis.chrome;
  const stylesheetUrl = extensionApi?.runtime?.getURL
    ? extensionApi.runtime.getURL("src/sidebar.css")
    : "src/sidebar.css";

  const existingRoots = Array.from(document.querySelectorAll(`#${ROOT_ID}`));
  const currentRoot = existingRoots.find((root) => root.dataset.version === EXTENSION_VERSION);
  if (currentRoot) {
    existingRoots
      .filter((root) => root !== currentRoot)
      .forEach((root) => root.remove());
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
    collapsedCategories: {},
    prompts: [
      {
        id: "image-1",
        category: "image",
        title: "图片描述优化",
        content: "请帮我优化这段图片生成提示词，保留主体和构图，增强画面细节、光影、材质和风格一致性：",
        copyCount: 0
      },
      {
        id: "image-2",
        category: "image",
        title: "参考图复刻",
        content: "请根据参考图生成提示词，准确描述主体、背景、镜头、色彩、光线和画面氛围，并避免出现文字、水印、畸形结构：",
        copyCount: 0
      },
      {
        id: "video-1",
        category: "video",
        title: "视频运镜",
        content: "请把下面的画面描述改写成视频生成提示词，补充镜头运动、节奏、主体动作、场景变化和连续性要求：",
        copyCount: 0
      },
      {
        id: "video-2",
        category: "video",
        title: "动作转移",
        content: "请生成动作转移视频提示词，让参考视频的动作节奏迁移到目标主体上，并保持身份、服装、产品位置和背景一致：",
        copyCount: 0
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
  let editingId = null;
  let closeTimer = 0;
  let dragState = null;
  let promptDragState = null;
  let positionFrame = 0;

  const shadow = host.attachShadow({ mode: "open" });

  shadow.innerHTML = `
    <link rel="stylesheet" href="${stylesheetUrl}">
    <div class="shell" data-side="${state.side}">
      <button class="rail" type="button" title="拖动调整位置，悬停展开">
        <span class="rail-text">提示词</span>
      </button>
      <template class="panel-template">
        <section class="panel" aria-label="提示词侧边条">
          <header class="header">
            <div>
              <h2>提示词</h2>
              <p>常用模板</p>
            </div>
            <div class="header-actions">
              <button class="text-button export-button" type="button" title="导出提示词备份">导出</button>
              <button class="text-button import-button" type="button" title="导入提示词备份">导入</button>
              <button class="icon-button theme-button" type="button" title="切换亮暗色">☾</button>
              <button class="icon-button add-button" type="button" title="添加提示词">+</button>
              <input class="import-input" type="file" accept="application/json,.json" hidden>
            </div>
          </header>

          <form class="editor" hidden>
            <label>
              <span>分类</span>
              <select class="category-input">
                <option value="image">图片</option>
                <option value="video">视频</option>
              </select>
            </label>
            <label>
              <span>标题</span>
              <input class="title-input" type="text" maxlength="40" placeholder="例如：周报总结">
            </label>
            <label>
              <span>提示词内容</span>
              <textarea class="content-input" rows="6" placeholder="写下要保存的提示词模板"></textarea>
            </label>
            <div class="editor-actions">
              <button class="secondary-button cancel-button" type="button">取消</button>
              <button class="primary-button" type="submit">保存</button>
            </div>
          </form>

          <div class="prompt-list"></div>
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
  let themeButton = null;
  let exportButton = null;
  let importButton = null;
  let importInput = null;
  let editor = null;
  let categoryInput = null;
  let titleInput = null;
  let contentInput = null;
  let cancelButton = null;

  applyPosition();
  revealWhenStylesReady();

  shell.addEventListener("pointerleave", scheduleClose);

  rail.addEventListener("pointerdown", startDrag);
  rail.addEventListener("pointermove", openPanelFromRailMove);
  rail.addEventListener("pointermove", moveDrag);
  rail.addEventListener("pointerup", endDrag);
  rail.addEventListener("pointercancel", endDrag);
  window.addEventListener("resize", () => {
    state.top = clampTop(state.top);
    applyPosition();
    saveState();
  });

  function normalizeState(value) {
    const saved = value && typeof value === "object" ? value : {};
    const prompts = Array.isArray(saved.prompts) && saved.prompts.length
      ? saved.prompts
      : defaultState.prompts;
    const normalizedPrompts = prompts
      .filter((item) => item && typeof item.content === "string")
      .map((item) => ({
        id: String(item.id || createId()),
        category: normalizeCategory(item.category, item),
        title: String(item.title || "未命名提示词"),
        content: item.content,
        copyCount: Math.max(0, Number.isFinite(item.copyCount) ? item.copyCount : 0)
      }));

    return {
      side: saved.side === "left" ? "left" : "right",
      top: clampTop(Number.isFinite(saved.top) ? saved.top : defaultState.top),
      theme: saved.theme === "dark" ? "dark" : "light",
      collapsedCategories: normalizeCollapsedCategories(saved.collapsedCategories),
      prompts: sortPromptsByFrequency(normalizedPrompts)
    };
  }

  function normalizeCategory(category, prompt = null) {
    if (CATEGORIES.some((item) => item.id === category)) {
      return category;
    }

    const text = `${prompt?.title || ""} ${prompt?.content || ""}`;
    return /视频|运镜|镜头|动作|帧|video/i.test(text) ? "video" : "image";
  }

  function normalizeCollapsedCategories(value) {
    const saved = value && typeof value === "object" ? value : {};
    return CATEGORIES.reduce((result, category) => {
      result[category.id] = saved[category.id] === true;
      return result;
    }, {});
  }

  function sortPromptsByFrequency(prompts) {
    return CATEGORIES.flatMap((category) =>
      prompts
        .filter((prompt) => prompt.category === category.id)
        .map((prompt, index) => ({ prompt, index }))
        .sort((a, b) => {
          const countDiff = (b.prompt.copyCount || 0) - (a.prompt.copyCount || 0);
          return countDiff || a.index - b.index;
        })
        .map((item) => item.prompt)
    );
  }

  async function loadState() {
    try {
      if (extensionApi?.storage?.local) {
        const result = await extensionApi.storage.local.get(STORAGE_KEY);
        return result[STORAGE_KEY];
      }
    } catch {
      return null;
    }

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

  function applyPosition() {
    state.top = clampTop(state.top);
    host.style.setProperty("--prompt-sidebar-top", `${state.top}px`);
    shell.dataset.side = state.side;
    applyTheme();
    queuePanelPositionUpdate();
  }

  function applyTheme() {
    host.dataset.theme = state.theme;
    if (themeButton) {
      themeButton.textContent = state.theme === "dark" ? "☀" : "☾";
      themeButton.title = state.theme === "dark" ? "切换亮色" : "切换暗色";
    }
  }

  function ensurePanel() {
    if (panel) {
      return;
    }

    shell.appendChild(panelTemplate.content.cloneNode(true));
    panel = shadow.querySelector(".panel");
    list = shadow.querySelector(".prompt-list");
    addButton = shadow.querySelector(".add-button");
    themeButton = shadow.querySelector(".theme-button");
    exportButton = shadow.querySelector(".export-button");
    importButton = shadow.querySelector(".import-button");
    importInput = shadow.querySelector(".import-input");
    editor = shadow.querySelector(".editor");
    categoryInput = shadow.querySelector(".category-input");
    titleInput = shadow.querySelector(".title-input");
    contentInput = shadow.querySelector(".content-input");
    cancelButton = shadow.querySelector(".cancel-button");
    panel.addEventListener("pointerenter", openPanel);
    panel.addEventListener("focusin", openPanel);
    addButton.addEventListener("click", () => openEditor());
    themeButton.addEventListener("click", toggleTheme);
    exportButton.addEventListener("click", exportState);
    importButton.addEventListener("click", () => importInput.click());
    importInput.addEventListener("change", importState);
    cancelButton.addEventListener("click", closeEditor);
    editor.addEventListener("submit", savePrompt);
    editor.addEventListener("paste", handleEditorPaste, true);
    window.addEventListener("paste", handleEditorPaste, true);
    list.addEventListener("click", handlePromptAction);
    list.addEventListener("dragstart", handlePromptDragStart);
    list.addEventListener("dragover", handlePromptDragOver);
    list.addEventListener("drop", handlePromptDrop);
    list.addEventListener("dragend", handlePromptDragEnd);

    applyTheme();
    renderPrompts();
    queuePanelPositionUpdate();
  }

  function revealWhenStylesReady() {
    let revealed = false;
    const reveal = () => {
      if (revealed) {
        return;
      }

      revealed = true;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          host.style.visibility = "";
          queuePanelPositionUpdate();
        });
      });
    };

    if (!stylesheetLink) {
      reveal();
      return;
    }

    stylesheetLink.addEventListener("load", reveal, { once: true });
    stylesheetLink.addEventListener("error", reveal, { once: true });
    window.setTimeout(reveal, 3000);
  }

  function queuePanelPositionUpdate() {
    cancelAnimationFrame(positionFrame);
    positionFrame = requestAnimationFrame(updatePanelPosition);
  }

  function updatePanelPosition() {
    if (!panel) {
      return;
    }

    const margin = 16;
    const panelHeight = Math.min(panel.offsetHeight || 0, window.innerHeight - margin * 2);
    const maxPanelTop = Math.max(margin, window.innerHeight - panelHeight - margin);
    const panelTop = Math.min(Math.max(state.top, margin), maxPanelTop);
    host.style.setProperty("--prompt-sidebar-panel-offset", `${panelTop - state.top}px`);
  }

  function renderPrompts() {
    if (!list) {
      return;
    }

    list.innerHTML = "";

    if (!state.prompts.length) {
      const empty = document.createElement("div");
      empty.className = "empty";
      empty.textContent = "还没有提示词";
      list.appendChild(empty);
      queuePanelPositionUpdate();
      return;
    }

    const fragment = document.createDocumentFragment();

    for (const category of CATEGORIES) {
      const categoryPrompts = getPromptsByCategory(category.id);
      const section = document.createElement("section");
      section.className = "category-section";
      section.dataset.category = category.id;

      const expanded = state.collapsedCategories[category.id] !== true;
      section.innerHTML = `
        <button class="category-header" type="button" data-action="toggle-category" data-category="${category.id}" aria-expanded="${expanded}">
          <span class="category-title"></span>
          <span class="category-meta"></span>
        </button>
        <div class="category-body"></div>
      `;
      section.querySelector(".category-title").textContent = category.label;
      section.querySelector(".category-meta").textContent = `${categoryPrompts.length} 条`;

      const body = section.querySelector(".category-body");
      body.hidden = !expanded;
      if (expanded) {
        for (const prompt of categoryPrompts) {
          body.appendChild(createPromptCard(prompt));
        }

        if (!categoryPrompts.length) {
          const empty = document.createElement("div");
          empty.className = "category-empty";
          empty.textContent = "这个分类还没有提示词";
          body.appendChild(empty);
        }
      }

      fragment.appendChild(section);
    }

    list.appendChild(fragment);
    queuePanelPositionUpdate();
  }

  function createPromptCard(prompt) {
    const card = document.createElement("article");
    card.className = "prompt-card";
    card.dataset.id = prompt.id;
    card.dataset.category = prompt.category;
    card.draggable = true;
    card.innerHTML = `
      <div class="card-head">
        <div class="card-title-row">
          <span class="drag-handle" title="拖动排序">⋮⋮</span>
          <h3></h3>
        </div>
        <div class="card-actions">
          <button type="button" data-action="copy" title="复制">复制</button>
          <button type="button" data-action="edit" title="编辑">编辑</button>
          <button type="button" data-action="delete" title="删除">删除</button>
        </div>
      </div>
      <p></p>
    `;
    card.querySelector("h3").textContent = prompt.title;
    card.querySelector("p").textContent = prompt.content;
    return card;
  }

  function getPromptsByCategory(category) {
    return state.prompts.filter((prompt) => prompt.category === category);
  }

  async function handlePromptAction(event) {
    const toggleButton = event.target.closest("button[data-action='toggle-category']");
    if (toggleButton) {
      toggleCategory(toggleButton.dataset.category);
      return;
    }

    const button = event.target.closest("button[data-action]");
    if (!button) {
      return;
    }

    const card = button.closest(".prompt-card");
    const prompt = state.prompts.find((item) => item.id === card?.dataset.id);
    if (!prompt) {
      return;
    }

    const action = button.dataset.action;
    if (action === "copy") {
      await copyText(prompt.content);
      prompt.copyCount = (prompt.copyCount || 0) + 1;
      await saveState();
    }

    if (action === "edit") {
      openEditor(prompt);
    }

    if (action === "delete" && confirm(`删除“${prompt.title}”？`)) {
      state.prompts = state.prompts.filter((item) => item.id !== prompt.id);
      await saveState();
      renderPrompts();
    }
  }

  function openEditor(prompt = null) {
    ensurePanel();
    editingId = prompt?.id || null;
    categoryInput.value = prompt?.category || CATEGORIES[0].id;
    titleInput.value = prompt?.title || "";
    contentInput.value = prompt?.content || "";
    editor.hidden = false;
    openPanel();
    queuePanelPositionUpdate();
    titleInput.focus();
  }

  function closeEditor() {
    if (!editor) {
      return;
    }

    editingId = null;
    editor.hidden = true;
    editor.reset();
    queuePanelPositionUpdate();
  }

  async function savePrompt(event) {
    event.preventDefault();

    const title = titleInput.value.trim() || "未命名提示词";
    const category = normalizeCategory(categoryInput.value);
    const content = contentInput.value.trim();
    if (!content) {
      contentInput.focus();
      return;
    }

    if (editingId) {
      state.prompts = state.prompts.map((item) =>
        item.id === editingId ? { ...item, category, title, content } : item
      );
    } else {
      state.prompts.unshift({ id: createId(), category, title, content, copyCount: 0 });
    }

    await saveState();
    closeEditor();
    renderPrompts();
  }

  function handleEditorPaste(event) {
    const target = getEditorTextField(event);
    if (!target) {
      return;
    }

    const text = event.clipboardData?.getData("text/plain");
    if (!text) {
      return;
    }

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

  async function toggleCategory(category) {
    if (!CATEGORIES.some((item) => item.id === category)) {
      return;
    }

    state.collapsedCategories[category] = state.collapsedCategories[category] !== true;
    await saveState();
    renderPrompts();
  }

  async function toggleTheme() {
    state.theme = state.theme === "dark" ? "light" : "dark";
    applyTheme();
    await saveState();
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
  }

  async function importState(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }

    try {
      const imported = JSON.parse(await file.text());
      state = normalizeState(imported);
      await saveState();
      applyPosition();
      closeEditor();
      renderPrompts();
      openPanel();
    } catch {
      alert("导入失败，请选择有效的提示词备份 JSON 文件。");
    }
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return;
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

  function openPanel() {
    if (host.style.visibility === "hidden") {
      return;
    }

    ensurePanel();
    clearTimeout(closeTimer);
    shell.classList.add("is-open");
    queuePanelPositionUpdate();
  }

  function scheduleClose() {
    clearTimeout(closeTimer);
    if (promptDragState) {
      return;
    }

    closeTimer = window.setTimeout(() => {
      if (promptDragState) {
        return;
      }

      if (editor && !editor.hidden && shadow.activeElement && panel?.contains(shadow.activeElement)) {
        return;
      }

      shell.classList.remove("is-open");
    }, 260);
  }

  function openPanelFromRailMove(event) {
    if (dragState || event.buttons !== 0 || !event.isTrusted || !hasPointerMotion(event) || shell.classList.contains("is-open")) {
      return;
    }

    openPanel();
  }

  function handlePromptDragStart(event) {
    const card = event.target.closest(".prompt-card");
    if (!card || event.target.closest("button")) {
      event.preventDefault();
      return;
    }

    promptDragState = {
      id: card.dataset.id,
      category: card.dataset.category
    };
    clearTimeout(closeTimer);
    shell.classList.add("is-open", "is-sorting-prompts");
    card.classList.add("is-dragging");
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", card.dataset.id);
    }
  }

  function handlePromptDragOver(event) {
    const card = event.target.closest(".prompt-card");
    const section = event.target.closest(".category-section");
    if (!promptDragState || section?.dataset.category !== promptDragState.category) {
      return;
    }

    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = "move";
    }
    list?.querySelectorAll(".prompt-card.is-drop-before, .prompt-card.is-drop-after").forEach((item) => {
      item.classList.remove("is-drop-before", "is-drop-after");
    });
    if (card && card.dataset.category === promptDragState.category && card.dataset.id !== promptDragState.id) {
      const rect = card.getBoundingClientRect();
      card.classList.add(event.clientY > rect.top + rect.height / 2 ? "is-drop-after" : "is-drop-before");
    }
  }

  async function handlePromptDrop(event) {
    const card = event.target.closest(".prompt-card");
    const section = event.target.closest(".category-section");
    if (!promptDragState || section?.dataset.category !== promptDragState.category) {
      return;
    }

    event.preventDefault();
    if (card && card.dataset.category === promptDragState.category) {
      const rect = card.getBoundingClientRect();
      const placeAfter = event.clientY > rect.top + rect.height / 2;
      reorderPrompt(promptDragState.id, card.dataset.id, promptDragState.category, placeAfter);
    } else {
      movePromptToCategoryEnd(promptDragState.id, promptDragState.category);
    }
    await saveState();
    renderPrompts();
    shell.classList.add("is-open");
  }

  function handlePromptDragEnd() {
    promptDragState = null;
    shell.classList.remove("is-sorting-prompts");
    list?.querySelectorAll(".prompt-card.is-dragging").forEach((card) => {
      card.classList.remove("is-dragging");
    });
    list?.querySelectorAll(".prompt-card.is-drop-before, .prompt-card.is-drop-after").forEach((card) => {
      card.classList.remove("is-drop-before", "is-drop-after");
    });
  }

  function reorderPrompt(draggedId, targetId, category, placeAfter) {
    if (draggedId === targetId) {
      return;
    }

    const categoryPrompts = getPromptsByCategory(category);
    const dragged = categoryPrompts.find((prompt) => prompt.id === draggedId);
    if (!dragged) {
      return;
    }

    const nextCategoryPrompts = categoryPrompts.filter((prompt) => prompt.id !== draggedId);
    const targetIndex = nextCategoryPrompts.findIndex((prompt) => prompt.id === targetId);
    if (targetIndex === -1) {
      return;
    }

    nextCategoryPrompts.splice(targetIndex + (placeAfter ? 1 : 0), 0, dragged);
    state.prompts = CATEGORIES.flatMap((item) =>
      item.id === category ? nextCategoryPrompts : getPromptsByCategory(item.id)
    );
  }

  function movePromptToCategoryEnd(draggedId, category) {
    const categoryPrompts = getPromptsByCategory(category);
    const dragged = categoryPrompts.find((prompt) => prompt.id === draggedId);
    if (!dragged) {
      return;
    }

    const nextCategoryPrompts = categoryPrompts.filter((prompt) => prompt.id !== draggedId);
    nextCategoryPrompts.push(dragged);
    state.prompts = CATEGORIES.flatMap((item) =>
      item.id === category ? nextCategoryPrompts : getPromptsByCategory(item.id)
    );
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
    if (!dragState || dragState.pointerId !== event.pointerId) {
      return;
    }

    const deltaX = event.clientX - dragState.startX;
    const deltaY = event.clientY - dragState.startY;
    if (Math.abs(deltaX) + Math.abs(deltaY) > 4) {
      dragState.moved = true;
    }

    if (!dragState.moved) {
      return;
    }

    const dragLeft = clampDragLeft(event.clientX - dragState.offsetX, dragState.railWidth);
    state.top = clampTop(event.clientY - dragState.offsetY);
    dragState.currentLeft = dragLeft;
    dragState.currentTop = state.top;
    host.style.setProperty("--prompt-sidebar-top", `${state.top}px`);
    host.style.setProperty("--prompt-sidebar-drag-left", `${dragLeft}px`);
    shell.classList.remove("is-open");
    event.preventDefault();
  }

  async function endDrag(event) {
    if (!dragState || dragState.pointerId !== event.pointerId) {
      return;
    }

    if (rail.hasPointerCapture(event.pointerId)) {
      rail.releasePointerCapture(event.pointerId);
    }

    rail.classList.remove("is-dragging");
    shell.classList.remove("is-dragging");
    if (dragState.moved) {
      const railCenterX = dragState.currentLeft + dragState.railWidth / 2;
      state.top = clampTop(dragState.currentTop);
      state.side = railCenterX < window.innerWidth / 2 ? "left" : "right";
      await saveState();
      applyPosition();
    } else {
      openPanel();
    }

    dragState = null;
  }

  function clampTop(value) {
    const maxTop = Math.max(24, window.innerHeight - 132);
    return Math.min(Math.max(24, value), maxTop);
  }

  function clampDragLeft(value, railWidth) {
    const maxLeft = Math.max(0, window.innerWidth - railWidth);
    return Math.min(Math.max(0, value), maxLeft);
  }

  function hasPointerMotion(event) {
    return Math.abs(event.movementX || 0) + Math.abs(event.movementY || 0) > 0;
  }

  function createId() {
    if (crypto.randomUUID) {
      return crypto.randomUUID();
    }

    return `prompt-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }
})();
