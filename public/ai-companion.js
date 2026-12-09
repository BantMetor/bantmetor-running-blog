(() => {
  const root = document.querySelector("[data-ai-companion]");

  if (!root) {
    return;
  }

  const panel = root.querySelector("[data-ai-panel]");
  const dock = root.querySelector("[data-ai-dock]");
  const toggle = root.querySelector("[data-ai-toggle]");
  const mascot = root.querySelector("[data-ai-mascot]");
  const loading = root.querySelector("[data-ai-loading]");
  const insecure = root.querySelector("[data-ai-insecure]");
  const guest = root.querySelector("[data-ai-guest]");
  const setup = root.querySelector("[data-ai-setup]");
  const chat = root.querySelector("[data-ai-chat]");
  const keyForm = root.querySelector("[data-ai-key-form]");
  const keyInput = root.querySelector("#ai-api-key");
  const keyError = root.querySelector("[data-ai-key-error]");
  const chatForm = root.querySelector("[data-ai-chat-form]");
  const messageInput = root.querySelector("[data-ai-message]");
  const chatError = root.querySelector("[data-ai-chat-error]");
  const transcript = root.querySelector("[data-ai-transcript]");
  const sendButton = root.querySelector("[data-ai-send]");
  const providerLabel = root.querySelector("[data-ai-provider]");
  const modelLabel = root.querySelector("[data-ai-model]");

  const authenticated = root.dataset.authenticated === "true";
  const transportSecure = root.dataset.secure === "true";
  const transportAllowed = root.dataset.allowed === "true";
  const userId = root.dataset.userId || "";
  const csrfToken = root.dataset.csrf || "";
  const storageKey = userId ? `bantmetor-ai-chat:${userId}` : "";
  const positionKey = "bantmetor-ai-position";
  const mascotImages = [
    "claude",
    "deepseek",
    "gemini",
    "glm",
    "gpt",
    "grok",
    "kimi",
    "qwen",
  ];

  let state = "guest";
  let isOpen = false;
  let initialized = false;
  let busy = false;
  let history = loadHistory();
  let suppressToggle = false;

  function randomIndex(length) {
    if (window.crypto?.getRandomValues) {
      return window.crypto.getRandomValues(new Uint32Array(1))[0] % length;
    }

    return Math.floor(Math.random() * length);
  }

  function setRandomMascot() {
    const name = mascotImages[randomIndex(mascotImages.length)];
    mascot.src = `/ai/mascots/${name}.webp`;
    mascot.alt = "御姐 AI 分身的随机 Q 版形象";
  }

  function safeReadJson(key, fallback) {
    try {
      const value = window.sessionStorage.getItem(key);
      return value ? JSON.parse(value) : fallback;
    } catch {
      return fallback;
    }
  }

  function loadHistory() {
    if (!storageKey) {
      return [];
    }

    const stored = safeReadJson(storageKey, []);

    if (!Array.isArray(stored)) {
      return [];
    }

    return stored
      .filter(
        (item) =>
          item &&
          ["user", "assistant"].includes(item.role) &&
          typeof item.content === "string",
      )
      .slice(-30);
  }

  function saveHistory() {
    if (!storageKey) {
      return;
    }

    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify(history));
    } catch {
      // The conversation still works for the current page when storage is full.
    }
  }

  function setError(element, message = "") {
    element.textContent = message;
    element.hidden = !message;
  }

  function showView(nextState) {
    state = nextState;
    loading.hidden = true;
    guest.hidden = nextState !== "guest";
    setup.hidden = nextState !== "setup";
    chat.hidden = nextState !== "chat";
    insecure.hidden = transportSecure;
    insecure.textContent = transportSecure
      ? ""
      : transportAllowed
        ? "当前是临时 HTTP 测试模式。API Key 会以明文经过网络，仅用于本人短期测试，完成后请立即移除 Key 并关闭临时开关。"
        : "当前页面不是 HTTPS。为避免 API Key 在传输中泄露，设置和聊天已停用。";

    if (nextState === "setup") {
      window.setTimeout(() => keyInput.focus(), 0);
    }

    if (nextState === "chat") {
      renderHistory();
      window.setTimeout(() => messageInput.focus(), 0);
    }
  }

  async function api(path, options = {}) {
    const headers = {
      Accept: "application/json",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.method && options.method !== "GET"
        ? { "X-CSRF-Token": csrfToken }
        : {}),
      ...options.headers,
    };
    const response = await fetch(`/api/ai${path}`, {
      credentials: "same-origin",
      cache: "no-store",
      ...options,
      headers,
    });
    const contentType = response.headers.get("content-type") || "";
    const data = contentType.includes("application/json")
      ? await response.json()
      : null;

    if (!response.ok) {
      const error = new Error(data?.error || "请求暂时无法完成。");
      error.code = data?.code || "request-failed";
      error.status = response.status;
      throw error;
    }

    return data;
  }

  function describeError(error) {
    if (error.code === "login-required") {
      return "登录已失效，请刷新页面后重新登录。";
    }

    if (error.code === "csrf") {
      return "页面校验信息已失效，请刷新页面后再试。";
    }

    if (error.code === "https-required") {
      return "为了密钥安全，请通过 HTTPS 使用 AI 分身。";
    }

    return error.message || "请求暂时无法完成。";
  }

  function messageElement(role, content, { pending = false } = {}) {
    const article = document.createElement("article");
    article.className = `ai-message is-${role}`;

    if (pending) {
      article.classList.add("is-pending");
    }

    const label = document.createElement("strong");
    label.textContent = role === "user" ? "你" : "AI 分身";
    const body = document.createElement("span");
    body.textContent = content;
    article.append(label, body);
    return article;
  }

  function appendMessage(role, content, options) {
    const item = messageElement(role, content, options);
    transcript.append(item);
    transcript.scrollTop = transcript.scrollHeight;
    return item;
  }

  function renderHistory() {
    transcript.replaceChildren();

    if (history.length === 0) {
      appendMessage(
        "assistant",
        "我是御姐，一个公开 AI 角色。可以聊代码、学习、音游、音乐和写作；身份证号、联系方式等私人信息不会出现在这里。",
      );
      return;
    }

    for (const item of history) {
      appendMessage(item.role, item.content);
    }
  }

  async function initialize() {
    if (initialized) {
      return;
    }

    initialized = true;

    if (!authenticated) {
      showView("guest");
      return;
    }

    if (!transportAllowed) {
      showView("blocked");
      return;
    }

    loading.hidden = false;
    guest.hidden = true;
    setup.hidden = true;
    chat.hidden = true;

    try {
      const status = await api("/status");
      providerLabel.textContent = status.provider || "AI";
      modelLabel.textContent = status.model || "";

      if (status.allowed === false) {
        showView("blocked");
      } else if (status.configured) {
        showView("chat");
      } else {
        showView("setup");
      }
    } catch (error) {
      loading.hidden = true;
      showView("setup");
      setError(keyError, describeError(error));
    }
  }

  function setOpen(nextOpen) {
    isOpen = nextOpen;
    panel.hidden = !nextOpen;
    toggle.setAttribute("aria-expanded", String(nextOpen));
    toggle.setAttribute(
      "aria-label",
      nextOpen ? "关闭御姐 AI 分身" : "打开御姐 AI 分身",
    );
    dock.classList.toggle("has-opened", nextOpen);

    if (nextOpen) {
      positionPanel();
      initialize();
    } else {
      toggle.focus({ preventScroll: true });
    }
  }

  function positionPanel() {
    if (!isOpen || window.innerWidth <= 600) {
      panel.style.removeProperty("left");
      panel.style.removeProperty("top");
      return;
    }

    const dockRect = dock.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    const margin = 14;
    let left = dockRect.left - panelRect.width - margin;

    if (left < margin) {
      left = dockRect.right + margin;
    }

    left = Math.min(
      Math.max(margin, left),
      Math.max(margin, window.innerWidth - panelRect.width - margin),
    );

    let top = dockRect.bottom - panelRect.height;
    top = Math.min(
      Math.max(margin, top),
      Math.max(margin, window.innerHeight - panelRect.height - margin),
    );

    panel.style.left = `${Math.round(left)}px`;
    panel.style.top = `${Math.round(top)}px`;
  }

  function clampDockPosition(left, top) {
    const rect = dock.getBoundingClientRect();
    const margin = 8;
    return {
      left: Math.min(
        Math.max(margin, left),
        Math.max(margin, window.innerWidth - rect.width - margin),
      ),
      top: Math.min(
        Math.max(margin, top),
        Math.max(margin, window.innerHeight - rect.height - margin),
      ),
    };
  }

  function applyDockPosition(left, top, persist = false) {
    const bounded = clampDockPosition(left, top);
    dock.style.left = `${Math.round(bounded.left)}px`;
    dock.style.top = `${Math.round(bounded.top)}px`;
    dock.style.right = "auto";
    dock.style.bottom = "auto";

    if (persist) {
      try {
        window.localStorage.setItem(positionKey, JSON.stringify(bounded));
      } catch {
        // The position remains valid for the current page.
      }
    }

    positionPanel();
  }

  function restoreDockPosition() {
    let saved;

    try {
      saved = JSON.parse(window.localStorage.getItem(positionKey) || "null");
    } catch {
      saved = null;
    }

    if (
      saved &&
      Number.isFinite(saved.left) &&
      Number.isFinite(saved.top)
    ) {
      applyDockPosition(saved.left, saved.top);
    }
  }

  function handlePointerDrag(event) {
    if (event.button !== undefined && event.button !== 0) {
      return;
    }

    const startRect = dock.getBoundingClientRect();
    const startX = event.clientX;
    const startY = event.clientY;
    let moved = false;

    function onMove(moveEvent) {
      const deltaX = moveEvent.clientX - startX;
      const deltaY = moveEvent.clientY - startY;

      if (!moved && Math.hypot(deltaX, deltaY) < 5) {
        return;
      }

      moved = true;
      dock.classList.add("is-dragging");
      applyDockPosition(startRect.left + deltaX, startRect.top + deltaY);
    }

    function onEnd() {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      dock.classList.remove("is-dragging");

      if (moved) {
        const rect = dock.getBoundingClientRect();
        applyDockPosition(rect.left, rect.top, true);
        suppressToggle = true;
        window.setTimeout(() => {
          suppressToggle = false;
        }, 0);
      }
    }

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
  }

  keyForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    setError(keyError);
    const apiKey = keyInput.value.trim();

    if (!apiKey) {
      setError(keyError, "请输入 API Key。");
      return;
    }

    const button = keyForm.querySelector('button[type="submit"]');
    button.disabled = true;

    try {
      await api("/key", {
        method: "POST",
        body: JSON.stringify({ apiKey }),
      });
      keyInput.value = "";
      showView("chat");
    } catch (error) {
      setError(keyError, describeError(error));
    } finally {
      button.disabled = false;
    }
  });

  root.querySelector("[data-ai-cancel-setup]").addEventListener("click", () => {
    setOpen(false);
  });

  root.querySelector("[data-ai-settings]").addEventListener("click", () => {
    setError(keyError);
    showView("setup");
  });

  root.querySelector("[data-ai-remove-key]").addEventListener(
    "click",
    async () => {
      if (!window.confirm("移除当前 API Key？")) {
        return;
      }

      try {
        await api("/key", { method: "DELETE" });
        showView("setup");
        setError(keyError, "API Key 已从当前浏览器移除。");
      } catch (error) {
        showView("chat");
        setError(chatError, describeError(error));
      }
    },
  );

  root.querySelector("[data-ai-clear]").addEventListener("click", () => {
    if (!window.confirm("清空当前标签页里的全部聊天记录？")) {
      return;
    }

    history = [];

    try {
      window.sessionStorage.removeItem(storageKey);
    } catch {
      // Rendering the empty state is enough when storage is unavailable.
    }

    renderHistory();
  });

  chatForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (busy) {
      return;
    }

    const message = messageInput.value.trim();

    if (!message) {
      setError(chatError, "请输入要发送的内容。");
      return;
    }

    if (Array.from(message).length > 1600) {
      setError(chatError, "单条消息最多 1600 个字符。");
      return;
    }

    setError(chatError);
    busy = true;
    sendButton.disabled = true;
    messageInput.value = "";

    const previousHistory = history.slice(-12);
    history.push({ role: "user", content: message });
    saveHistory();
    renderHistory();
    const pending = appendMessage("assistant", "正在组织回答……", {
      pending: true,
    });

    try {
      const result = await api("/chat", {
        method: "POST",
        body: JSON.stringify({
          message,
          history: previousHistory,
        }),
      });
      pending.remove();
      history.push({ role: "assistant", content: result.reply });
      history = history.slice(-30);
      saveHistory();
      renderHistory();
    } catch (error) {
      pending.remove();
      setError(chatError, describeError(error));

      if (error.code === "invalid-key" || error.code === "key-required") {
        showView("setup");
        setError(keyError, describeError(error));
      }
    } finally {
      busy = false;
      sendButton.disabled = false;
      messageInput.focus();
    }
  });

  messageInput.addEventListener("keydown", (event) => {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.isComposing
    ) {
      event.preventDefault();
      chatForm.requestSubmit();
    }
  });

  toggle.addEventListener("pointerdown", handlePointerDrag);
  toggle.addEventListener("click", () => {
    if (suppressToggle) {
      return;
    }

    setOpen(!isOpen);
  });

  root.querySelector("[data-ai-close]").addEventListener("click", () => {
    setOpen(false);
  });

  panel.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    }
  });

  window.addEventListener("resize", () => {
    const rect = dock.getBoundingClientRect();

    if (dock.style.left) {
      applyDockPosition(rect.left, rect.top);
    }

    positionPanel();
  });

  setRandomMascot();
  restoreDockPosition();
})();
