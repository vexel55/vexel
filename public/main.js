const $ = id => document.getElementById(id);
let state = null;

async function api(url, options = {}) {
  const r = await fetch(url, {
    ...options,
    headers: {
      ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(options.headers || {})
    }
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || "حدث خطأ");
  return data;
}

function status(msg, bad = false) {
  $("status").textContent = msg;
  $("status").style.color = bad ? "#ff8b8b" : "#91e2ae";
}

function fillSelect(id, items, includeCategories = false, selected = "") {
  const el = $(id);
  el.innerHTML = '<option value="">— اختر —</option>';
  items
    .filter(x => includeCategories || x.type !== 4)
    .forEach(x => {
      const o = document.createElement("option");
      o.value = x.id;
      o.textContent = x.name;
      el.append(o);
    });
  el.value = selected || "";
}

function showTab(name) {
  document.querySelectorAll(".tab").forEach(x => {
    x.hidden = x.id !== name;
  });
  document.querySelectorAll("nav button").forEach(x => {
    x.classList.toggle("active", x.dataset.tab === name);
  });
}

function makeField(title, el) {
  const l = document.createElement("label");
  l.textContent = title;
  l.append(el);
  return l;
}

function addShortcutRow(s = { word: "", action: "lock", roleId: "" }) {
  const row = document.createElement("div");
  row.className = "shortcut";

  const word = document.createElement("input");
  word.placeholder = "الكلمة بالعربي";
  word.value = s.word || "";

  const action = document.createElement("select");
  [
    ["lock", "قفل الروم"],
    ["unlock", "فتح الروم"],
    ["kick", "طرد عضو"],
    ["ban", "حظر عضو"]
  ].forEach(([v, t]) => {
    const o = document.createElement("option");
    o.value = v;
    o.textContent = t;
    action.append(o);
  });
  action.value = s.action || "lock";

  const role = document.createElement("select");
  role.innerHTML = '<option value="">اختر رتبة السماح</option>';
  (state?.guild?.roles || []).forEach(r => {
    const o = document.createElement("option");
    o.value = r.id;
    o.textContent = r.name;
    role.append(o);
  });
  role.value = s.roleId || "";

  const del = document.createElement("button");
  del.textContent = "حذف";
  del.type = "button";
  del.onclick = () => row.remove();

  row.append(makeField("الكلمة", word), makeField("الإجراء", action), makeField("الرتبة", role), del);
  $("shortcutRows").append(row);
}

async function load() {
  state = await api("/api/state");
  $("login").hidden = true;
  $("dashboard").hidden = false;
  $("serverName").textContent = "السيرفر المتصل: " + state.guild.name;

  const c = state.config;
  fillSelect("wChannel", state.guild.channels, false, c.welcome.channelId);
  fillSelect("tChannel", state.guild.channels, false, c.tickets.panelChannelId);
  fillSelect("tCategory", state.guild.channels, true, c.tickets.categoryId);
  fillSelect("aChannel", state.guild.channels, false, c.announcement.channelId);

  const roles = [{ id: "", name: "— اختر رتبة —" }, ...state.guild.roles];
  fillSelect("tRole", roles, false, c.tickets.staffRoleId);

  $("wEnabled").checked = c.welcome.enabled;
  $("wMessage").value = c.welcome.publicMessage;
  $("dmEnabled").checked = c.welcome.dmEnabled;
  $("dmMessage").value = c.welcome.dmMessage;
  $("welcomeImage").value = c.welcome.image || "";

  $("tEnabled").checked = c.tickets.enabled;
  $("tPanelMessage").value = c.tickets.panelMessage;
  $("tButtonLabel").value = c.tickets.buttonLabel;
  $("tTicketMessage").value = c.tickets.ticketMessage;
  $("tClaimLabel").value = c.tickets.claimLabel;
  $("tCloseLabel").value = c.tickets.closeLabel;

  $("aMessage").value = c.announcement.message || "";
  $("shortcutRows").innerHTML = "";
  (c.shortcuts || []).forEach(addShortcutRow);
}

function configPayload() {
  return {
    welcome: {
      enabled: $("wEnabled").checked,
      channelId: $("wChannel").value,
      publicMessage: $("wMessage").value,
      dmEnabled: $("dmEnabled").checked,
      dmMessage: $("dmMessage").value,
      image: $("welcomeImage").value
    },
    tickets: {
      enabled: $("tEnabled").checked,
      panelChannelId: $("tChannel").value,
      panelMessage: $("tPanelMessage").value,
      buttonLabel: $("tButtonLabel").value,
      categoryId: $("tCategory").value,
      staffRoleId: $("tRole").value,
      ticketMessage: $("tTicketMessage").value,
      claimLabel: $("tClaimLabel").value,
      closeLabel: $("tCloseLabel").value
    },
    announcement: {
      channelId: $("aChannel").value,
      message: $("aMessage").value
    },
    shortcuts: [...$("shortcutRows").children].map(row => ({
      word: row.querySelector("input").value,
      action: row.querySelectorAll("select")[0].value,
      roleId: row.querySelectorAll("select")[1].value
    }))
  };
}

async function save() {
  await api("/api/config", { method: "PUT", body: JSON.stringify(configPayload()) });
  status("تم حفظ الإعدادات.");
}

$("loginBtn").onclick = async () => {
  try {
    await api("/api/login", { method: "POST", body: JSON.stringify({ password: $("password").value }) });
    await load();
  } catch (e) {
    $("loginError").textContent = e.message;
  }
};

$("password").addEventListener("keydown", e => {
  if (e.key === "Enter") $("loginBtn").click();
});

$("logoutBtn").onclick = async () => {
  await api("/api/logout", { method: "POST" });
  location.reload();
};

document.querySelectorAll("nav button").forEach(b => {
  b.onclick = () => showTab(b.dataset.tab);
});

$("saveWelcome").onclick = async () => {
  try { await save(); } catch (e) { status(e.message, true); }
};

$("saveTickets").onclick = async () => {
  try { await save(); } catch (e) { status(e.message, true); }
};

$("sendAnnouncement").onclick = async () => {
  try {
    await save();
    await api("/api/announcement", { method: "POST", body: JSON.stringify({ message: $("aMessage").value }) });
    status("تم إرسال الرسالة.");
  } catch (e) {
    status(e.message, true);
  }
};

$("publishPanel").onclick = async () => {
  try {
    await save();
    await api("/api/ticket-panel", { method: "POST", body: "{}" });
    status("تم نشر لوحة التذاكر.");
  } catch (e) {
    status(e.message, true);
  }
};

$("uploadBtn").onclick = async () => {
  try {
    const f = $("welcomeFile").files[0];
    if (!f) throw new Error("اختر صورة أولاً");
    const fd = new FormData();
    fd.append("image", f);
    const d = await api("/api/upload", { method: "POST", body: fd });
    $("welcomeImage").value = d.url;
    $("uploadStatus").textContent = "تم رفع الملف.";
  } catch (e) {
    $("uploadStatus").textContent = e.message;
  }
};

$("addShortcut").onclick = () => addShortcutRow();
$("saveShortcuts").onclick = async () => {
  try { await save(); } catch (e) { status(e.message, true); }
};

load().catch(() => {});
