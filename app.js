const ENDPOINT = "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions";
const MODEL = "qwen3.6-plus";

const apiKeyInput = document.getElementById("apiKeyInput");
const toggleKeyBtn = document.getElementById("toggleKeyBtn");
const clearBtn = document.getElementById("clearBtn");
const downloadBtn = document.getElementById("downloadBtn");
const chatList = document.getElementById("chatList");
const userInput = document.getElementById("userInput");
const sendBtn = document.getElementById("sendBtn");
const loadingPill = document.getElementById("loadingPill");
const errorPill = document.getElementById("errorPill");

let messages = [{ role: "system", content: "你是一个有帮助的中文助手。" }];
let loading = false;
let pendingAssistantId = null;

function setLoading(next) {
  loading = next;
  sendBtn.disabled = loading;
  clearBtn.disabled = loading;
  downloadBtn.disabled = loading;
  apiKeyInput.disabled = loading;
  toggleKeyBtn.disabled = loading;
  loadingPill.hidden = !loading;
}

function setError(text) {
  const t = (text || "").trim();
  if (!t) {
    errorPill.hidden = true;
    errorPill.textContent = "";
    return;
  }
  errorPill.hidden = false;
  errorPill.textContent = t;
}

function scrollChatToBottom() {
  chatList.scrollTop = chatList.scrollHeight;
}

function formatTime(d) {
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function renderMarkdownish(container, text) {
  const raw = String(text ?? "");
  const parts = raw.split("```");
  const frag = document.createDocumentFragment();

  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    const isCode = i % 2 === 1;
    if (!part) continue;

    if (isCode) {
      const lines = part.replace(/^\n+|\n+$/g, "").split("\n");
      const maybeLang = lines[0] && /^[a-z0-9_+-]{1,24}$/i.test(lines[0]) ? lines.shift() : null;
      const pre = document.createElement("pre");
      pre.setAttribute("data-lang", maybeLang || "");
      pre.textContent = lines.join("\n");
      frag.appendChild(pre);
    } else {
      const div = document.createElement("div");
      div.textContent = part;
      frag.appendChild(div);
    }
  }

  container.replaceChildren(frag);
}

function createTypingNode() {
  const wrap = document.createElement("div");
  wrap.className = "typing";

  const dots = document.createElement("span");
  dots.className = "typing__dots";

  for (let i = 0; i < 3; i += 1) {
    const dot = document.createElement("span");
    dot.className = "typing__dot";
    dots.appendChild(dot);
  }

  const label = document.createElement("span");
  label.textContent = "等待输出…";

  wrap.appendChild(dots);
  wrap.appendChild(label);
  return wrap;
}

function createMessageNode({ role, content, ts, pending }) {
  const wrap = document.createElement("div");
  wrap.className = `msg msg--${role === "user" ? "user" : "assistant"}`;

  const meta = document.createElement("div");
  meta.className = "msg__meta";

  const badge = document.createElement("span");
  badge.className = "badge";
  badge.textContent = role === "user" ? "YOU" : "QWEN";

  const time = document.createElement("span");
  time.textContent = ts ? formatTime(ts) : "";

  meta.appendChild(badge);
  meta.appendChild(time);

  const bubble = document.createElement("div");
  bubble.className = "msg__bubble";

  const body = document.createElement("div");
  body.className = "msg__text";
  if (pending) {
    body.replaceChildren(createTypingNode());
  } else {
    renderMarkdownish(body, content);
  }

  bubble.appendChild(body);
  wrap.appendChild(meta);
  wrap.appendChild(bubble);
  return wrap;
}

function renderChat() {
  const frag = document.createDocumentFragment();
  for (const m of messages) {
    if (m.role === "system") continue;
    frag.appendChild(createMessageNode(m));
  }
  chatList.replaceChildren(frag);
  scrollChatToBottom();
}

async function callModel(apiKey, payloadMessages) {
  const resp = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: MODEL,
      messages: payloadMessages.map((m) => ({ role: m.role, content: m.content })),
      temperature: 0.7,
      stream: false,
    }),
  });

  const text = await resp.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (!resp.ok) {
    const detail =
      (data && (data.message || data.error?.message || data.error?.code || data.code)) ||
      `${resp.status} ${resp.statusText}`.trim();
    throw new Error(detail || "请求失败");
  }

  const content = data?.choices?.[0]?.message?.content;
  if (!content || typeof content !== "string") throw new Error("模型未返回有效内容");
  return content;
}

async function send() {
  if (loading) return;
  setError("");

  const apiKey = apiKeyInput.value.trim();
  if (!apiKey) {
    setError("请先输入 API Key。");
    apiKeyInput.focus();
    return;
  }

  const text = userInput.value.replace(/\r\n/g, "\n").trim();
  if (!text) {
    setError("请输入要发送的内容。");
    userInput.focus();
    return;
  }

  const userMsg = { role: "user", content: text, ts: new Date() };
  const pendingId = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  pendingAssistantId = pendingId;
  const pendingMsg = { role: "assistant", content: "", ts: new Date(), pending: true, id: pendingId };
  messages = [...messages, userMsg, pendingMsg];
  userInput.value = "";
  autoResizeUserInput();
  renderChat();
  setLoading(true);
  const startedAt = performance.now();

  try {
    const reply = await callModel(apiKey, messages);
    const elapsed = performance.now() - startedAt;
    if (elapsed < 350) await new Promise((r) => setTimeout(r, 350 - elapsed));
    const assistantMsg = { role: "assistant", content: reply, ts: new Date() };
    messages = messages.map((m) => (m.id && m.id === pendingAssistantId ? assistantMsg : m));
    pendingAssistantId = null;
    renderChat();
  } catch (e) {
    const elapsed = performance.now() - startedAt;
    if (elapsed < 350) await new Promise((r) => setTimeout(r, 350 - elapsed));
    const msg = e && typeof e.message === "string" ? e.message : "发生未知错误";
    if (pendingAssistantId) {
      const assistantMsg = { role: "assistant", content: `生成失败：${msg}`, ts: new Date() };
      messages = messages.map((m) => (m.id && m.id === pendingAssistantId ? assistantMsg : m));
      pendingAssistantId = null;
      renderChat();
    }
    setError(msg);
  } finally {
    setLoading(false);
    userInput.focus();
  }
}

function clearChat() {
  if (loading) return;
  setError("");
  pendingAssistantId = null;
  messages = [{ role: "system", content: "你是一个有帮助的中文助手。" }];
  renderChat();
  userInput.focus();
}

function autoResizeUserInput() {
  userInput.style.height = "auto";
  if (!userInput.value) {
    userInput.style.height = "56px";
    return;
  }
  const next = Math.min(userInput.scrollHeight, 220);
  userInput.style.height = `${Math.max(next, 56)}px`;
}

function downloadConversation() {
  const rows = [];
  for (const m of messages) {
    if (m.role === "system") continue;
    if (m.pending) continue;
    const role = m.role === "user" ? "用户" : "助手";
    rows.push(`### ${role}\n${m.content}\n`);
  }

  const md = rows.length ? rows.join("\n") : "（无对话记录）\n";
  const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
  const a = document.createElement("a");
  const ts = new Date();
  const yyyy = ts.getFullYear();
  const mm = String(ts.getMonth() + 1).padStart(2, "0");
  const dd = String(ts.getDate()).padStart(2, "0");
  const hh = String(ts.getHours()).padStart(2, "0");
  const mi = String(ts.getMinutes()).padStart(2, "0");
  a.href = URL.createObjectURL(blob);
  a.download = `qwen_chat_${yyyy}${mm}${dd}_${hh}${mi}.md`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

toggleKeyBtn.addEventListener("click", () => {
  const isPassword = apiKeyInput.type === "password";
  apiKeyInput.type = isPassword ? "text" : "password";
  toggleKeyBtn.textContent = isPassword ? "隐藏" : "显示";
  apiKeyInput.focus();
});

sendBtn.addEventListener("click", () => {
  send();
});

clearBtn.addEventListener("click", () => {
  clearChat();
});

userInput.addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  if (e.shiftKey) return;
  e.preventDefault();
  send();
});

userInput.addEventListener("input", () => {
  autoResizeUserInput();
});

downloadBtn.addEventListener("click", () => {
  downloadConversation();
});

renderChat();
autoResizeUserInput();
userInput.focus();
