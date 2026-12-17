require("dotenv").config();
const express = require("express");
const session = require("express-session");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const {
  Client,
  GatewayIntentBits,
  Partials,
  Events,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionsBitField
} = require("discord.js");

const requiredEnv = ["DISCORD_TOKEN", "DASHBOARD_PASSWORD", "SESSION_SECRET"];
for (const key of requiredEnv) {
  if (!process.env[key]) {
    console.error(`Missing required environment variable: ${key}`);
    process.exit(1);
  }
}

const PORT = Number(process.env.PORT || 8080);
const HOST = "0.0.0.0";
const DATA_DIR = path.join(__dirname, "data");
const UPLOAD_DIR = path.join(__dirname, "uploads");
const PUBLIC_DIR = path.join(__dirname, "public");
const CONFIG_FILE = path.join(DATA_DIR, "config.json");

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(PUBLIC_DIR, { recursive: true });

const defaults = {
  selectedGuildId: "",
  welcome: {
    enabled: false,
    channelId: "",
    publicMessage: "أهلاً بك {user} في سيرفرنا!",
    dmEnabled: false,
    dmMessage: "أهلاً بك في السيرفر {server}!",
    image: ""
  },
  tickets: {
    enabled: false,
    panelChannelId: "",
    panelMessage: "اضغط الزر لفتح تذكرة دعم.",
    buttonLabel: "فتح تذكرة",
    categoryId: "",
    staffRoleId: "",
    ticketMessage: "أهلاً {user}، اشرح لنا طلبك وسيأتيك أحد الإداريين.",
    claimLabel: "استلام",
    closeLabel: "إغلاق"
  },
  announcement: { channelId: "", message: "" },
  shortcuts: [
    { word: "قفل", action: "lock", roleId: "" },
    { word: "فتح", action: "unlock", roleId: "" },
    { word: "طرد", action: "kick", roleId: "" },
    { word: "حظر", action: "ban", roleId: "" }
  ]
};

function loadConfig() {
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
    return {
      ...defaults,
      ...raw,
      welcome: { ...defaults.welcome, ...(raw.welcome || {}) },
      tickets: { ...defaults.tickets, ...(raw.tickets || {}) },
      announcement: { ...defaults.announcement, ...(raw.announcement || {}) },
      shortcuts: Array.isArray(raw.shortcuts) ? raw.shortcuts : defaults.shortcuts
    };
  } catch {
    return structuredClone(defaults);
  }
}

let config = loadConfig();

function saveConfig() {
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2));
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ],
  partials: [Partials.Channel, Partials.Message, Partials.GuildMember]
});

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));
app.use(session({
  name: "vexel.sid",
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: "auto",
    maxAge: 8 * 60 * 60 * 1000
  }
}));

function findFrontendFile(filename) {
  const inPublic = path.join(PUBLIC_DIR, filename);
  if (fs.existsSync(inPublic)) return inPublic;
  const inRoot = path.join(__dirname, filename);
  if (fs.existsSync(inRoot)) return inRoot;
  return null;
}

const FALLBACK_CSS = `:root{color-scheme:dark;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#101116;color:#f5f5f7}*{box-sizing:border-box}body{margin:0;padding:22px}.wrap{max-width:850px;margin:auto}.panel{background:#1b1d25;border:1px solid #343744;border-radius:18px;padding:22px;margin:18px 0}.narrow{max-width:440px;margin:9vh auto}header{display:flex;justify-content:space-between;align-items:center;gap:12px}h1{margin:0 0 5px}h2{margin-top:0}nav{display:flex;gap:8px;flex-wrap:wrap;margin:20px 0}button{border:0;border-radius:10px;padding:12px 18px;background:#3977f6;color:white;font-weight:700;cursor:pointer;margin:5px 5px 5px 0}button.secondary,nav button{background:#303440}nav button.active{background:#3977f6}label{display:block;margin:15px 0;font-weight:600}input:not([type=checkbox]),select,textarea{display:block;width:100%;margin-top:7px;background:#11131a;border:1px solid #454957;color:#fff;border-radius:9px;padding:12px;font:inherit}input[type=checkbox]{margin-left:8px;transform:scale(1.2)}.check{display:flex;align-items:center}.muted,.hint{color:#a7adba}.hint{font-size:.9rem}.error{color:#ff8b8b}.shortcut{display:grid;grid-template-columns:1fr 1fr 1.3fr auto;gap:8px;align-items:end;border-bottom:1px solid #3a3d48;padding:10px 0}.shortcut label{margin:0}.shortcut button{background:#713b45}@media(max-width:600px){body{padding:12px}.panel{padding:16px}.shortcut{grid-template-columns:1fr 1fr}.shortcut button{grid-column:1/-1}}`;

const FALLBACK_JS = `const $=id=>document.getElementById(id);let state=null;async function api(url,options={}){const r=await fetch(url,{...options,headers:{...(options.body instanceof FormData?{}:{"Content-Type":"application/json"}),...(options.headers||{})}});const data=await r.json().catch(()=>({}));if(!r.ok)throw new Error(data.error||"حدث خطأ");return data;}function status(msg,bad=false){$("status").textContent=msg;$("status").style.color=bad?"#ff8b8b":"#91e2ae";}function fillSelect(id,items,includeCategories=false,selected=""){const el=$(id);el.innerHTML='<option value="">— اختر —</option>';items.filter(x=>includeCategories||x.type!==4).forEach(x=>{const o=document.createElement("option");o.value=x.id;o.textContent=x.name;el.append(o)});el.value=selected||"";}function showTab(name){document.querySelectorAll(".tab").forEach(x=>x.hidden=x.id!==name);document.querySelectorAll("nav button").forEach(x=>x.classList.toggle("active",x.dataset.tab===name))}function makeField(title,el){const l=document.createElement("label");l.textContent=title;l.append(el);return l}function addShortcutRow(s={word:"",action:"lock",roleId:""}){const row=document.createElement("div");row.className="shortcut";const word=document.createElement("input");word.placeholder="الكلمة بالعربي";word.value=s.word||"";const action=document.createElement("select");[["lock","قفل الروم"],["unlock","فتح الروم"],["kick","طرد عضو"],["ban","حظر عضو"]].forEach(([v,t])=>{const o=document.createElement("option");o.value=v;o.textContent=t;action.append(o)});action.value=s.action||"lock";const role=document.createElement("select");role.innerHTML='<option value="">اختر رتبة السماح</option>';(state?.guild?.roles||[]).forEach(r=>{const o=document.createElement("option");o.value=r.id;o.textContent=r.name;role.append(o)});role.value=s.roleId||"";const del=document.createElement("button");del.textContent="حذف";del.type="button";del.onclick=()=>row.remove();row.append(makeField("الكلمة",word),makeField("الإجراء",action),makeField("الرتبة",role),del);$("shortcutRows").append(row);}async function load(){state=await api("/api/state");$("login").hidden=true;$("dashboard").hidden=false;$("serverName").textContent="السيرفر المتصل: "+state.guild.name;const c=state.config;fillSelect("wChannel",state.guild.channels,false,c.welcome.channelId);fillSelect("tChannel",state.guild.channels,false,c.tickets.panelChannelId);fillSelect("tCategory",state.guild.channels,true,c.tickets.categoryId);fillSelect("aChannel",state.guild.channels,false,c.announcement.channelId);const roles=[{id:"",name:"— اختر رتبة —"},...state.guild.roles];fillSelect("tRole",roles,false,c.tickets.staffRoleId);$("wEnabled").checked=c.welcome.enabled;$("wMessage").value=c.welcome.publicMessage;$("dmEnabled").checked=c.welcome.dmEnabled;$("dmMessage").value=c.welcome.dmMessage;$("welcomeImage").value=c.welcome.image||"";$("tEnabled").checked=c.tickets.enabled;$("tPanelMessage").value=c.tickets.panelMessage;$("tButtonLabel").value=c.tickets.buttonLabel;$("tTicketMessage").value=c.tickets.ticketMessage;$("tClaimLabel").value=c.tickets.claimLabel;$("tCloseLabel").value=c.tickets.closeLabel;$("aMessage").value=c.announcement.message||"";$("shortcutRows").innerHTML="";(c.shortcuts||[]).forEach(addShortcutRow);}function configPayload(){return{welcome:{enabled:$("wEnabled").checked,channelId:$("wChannel").value,publicMessage:$("wMessage").value,dmEnabled:$("dmEnabled").checked,dmMessage:$("dmMessage").value,image:$("welcomeImage").value},tickets:{enabled:$("tEnabled").checked,panelChannelId:$("tChannel").value,panelMessage:$("tPanelMessage").value,buttonLabel:$("tButtonLabel").value,categoryId:$("tCategory").value,staffRoleId:$("tRole").value,ticketMessage:$("tTicketMessage").value,claimLabel:$("tClaimLabel").value,closeLabel:$("tCloseLabel").value},announcement:{channelId:$("aChannel").value,message:$("aMessage").value},shortcuts:[...$("shortcutRows").children].map(row=>({word:row.querySelector("input").value,action:row.querySelectorAll("select")[0].value,roleId:row.querySelectorAll("select")[1].value}))};}async function save(){await api("/api/config",{method:"PUT",body:JSON.stringify(configPayload())});status("تم حفظ الإعدادات.");}$("loginBtn").onclick=async()=>{try{await api("/api/login",{method:"POST",body:JSON.stringify({password:$("password").value})});await load()}catch(e){$("loginError").textContent=e.message}};$("password").addEventListener("keydown",e=>{if(e.key==="Enter")$("loginBtn").click()});$("logoutBtn").onclick=async()=>{await api("/api/logout",{method:"POST"});location.reload()};document.querySelectorAll("nav button").forEach(b=>b.onclick=()=>showTab(b.dataset.tab));$("saveWelcome").onclick=async()=>{try{await save()}catch(e){status(e.message,true)}};$("saveTickets").onclick=async()=>{try{await save()}catch(e){status(e.message,true)}};$("sendAnnouncement").onclick=async()=>{try{await save();await api("/api/announcement",{method:"POST",body:JSON.stringify({message:$("aMessage").value})});status("تم إرسال الرسالة.")}catch(e){status(e.message,true)}};$("publishPanel").onclick=async()=>{try{await save();await api("/api/ticket-panel",{method:"POST",body:"{}"});status("تم نشر لوحة التذاكر.")}catch(e){status(e.message,true)}};$("uploadBtn").onclick=async()=>{try{const f=$("welcomeFile").files[0];if(!f)throw new Error("اختر صورة أولاً");const fd=new FormData();fd.append("image",f);const d=await api("/api/upload",{method:"POST",body:fd});$("welcomeImage").value=d.url;$("uploadStatus").textContent="تم رفع الملف."}catch(e){$("uploadStatus").textContent=e.message}};$("addShortcut").onclick=()=>addShortcutRow();$("saveShortcuts").onclick=async()=>{try{await save()}catch(e){status(e.message,true)}};load().catch(()=>{});`;

const FALLBACK_HTML = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>لوحة فيصل</title><link rel="stylesheet" href="/style.css"></head><body><main class="wrap"><section id="login" class="panel narrow"><h1>لوحة فيصل</h1><p class="muted">لوحة التحكم الخاصة ببوت Discord</p><label>كلمة المرور<input id="password" type="password" autocomplete="current-password"></label><button id="loginBtn">دخول</button><p id="loginError" class="error"></p></section><section id="dashboard" hidden><header><div><h1>لوحة فيصل</h1><p id="serverName" class="muted">جاري الاتصال...</p></div><button class="secondary" id="logoutBtn">تسجيل خروج</button></header><nav><button data-tab="welcome" class="active">الترحيب</button><button data-tab="tickets">التذاكر</button><button data-tab="announcement">إرسال رسالة</button><button data-tab="shortcuts">الاختصارات</button></nav><section id="welcome" class="panel tab"><h2>إعدادات الترحيب</h2><label class="check"><input type="checkbox" id="wEnabled"> تفعيل الترحيب العام</label><label>روم الترحيب<select id="wChannel"></select></label><label>رسالة الترحيب<textarea id="wMessage" rows="3"></textarea></label><p class="hint">المتغيرات: {user} لمنشن العضو، {username} لاسمه، {server} لاسم السيرفر.</p><label class="check"><input type="checkbox" id="dmEnabled"> إرسال ترحيب في الخاص</label><label>رسالة الخاص<textarea id="dmMessage" rows="3"></textarea></label><label>صورة أو GIF (اختياري)<input type="file" id="welcomeFile" accept="image/png,image/jpeg,image/gif,image/webp"></label><button id="uploadBtn" class="secondary">رفع الصورة</button><span id="uploadStatus" class="hint"></span><input id="welcomeImage" type="hidden"><button id="saveWelcome">حفظ إعدادات الترحيب</button></section><section id="tickets" class="panel tab" hidden><h2>إعدادات التذاكر</h2><label class="check"><input type="checkbox" id="tEnabled"> تفعيل نظام التذاكر</label><label>روم نشر لوحة التذاكر<select id="tChannel"></select></label><label>رسالة لوحة التذاكر<textarea id="tPanelMessage" rows="2"></textarea></label><label>اسم زر فتح التذكرة<input id="tButtonLabel"></label><label>تصنيف التذاكر (اختياري)<select id="tCategory"></select></label><label>رتبة الإدارة المسموح لها بالاستلام والإغلاق<select id="tRole"></select></label><label>الرسالة داخل التذكرة<textarea id="tTicketMessage" rows="3"></textarea></label><label>اسم زر الاستلام<input id="tClaimLabel"></label><label>اسم زر الإغلاق<input id="tCloseLabel"></label><button id="saveTickets">حفظ إعدادات التذاكر</button><button id="publishPanel" class="secondary">نشر لوحة التذاكر في الروم المختار</button></section><section id="announcement" class="panel tab" hidden><h2>إرسال رسالة إلى روم</h2><label>اختر الروم<select id="aChannel"></select></label><label>الرسالة<textarea id="aMessage" rows="5" placeholder="اكتب رسالتك هنا..."></textarea></label><button id="sendAnnouncement">إرسال الرسالة</button><p class="hint">لتجنب الإزعاج ومخالفة سياسات Discord، الإرسال الجماعي للخاص غير متاح. استخدم روم إعلانات واضحاً بدلاً منه.</p></section><section id="shortcuts" class="panel tab" hidden><h2>الاختصارات العربية</h2><p class="hint">اكتب الكلمة في بداية الرسالة، ومنشن العضو عند الطرد أو الحظر. يجب تعيين رتبة مسموح لها لكل اختصار.</p><div id="shortcutRows"></div><button id="addShortcut" class="secondary">إضافة اختصار</button><button id="saveShortcuts">حفظ الاختصارات</button></section><p id="status" role="status"></p></section></main><script src="/main.js"></script></body></html>`;

app.use("/uploads", express.static(UPLOAD_DIR));
app.use(express.static(PUBLIC_DIR));

app.get("/style.css", (_req, res) => {
  const file = findFrontendFile("style.css");
  if (file) return res.sendFile(file);
  res.type("text/css").send(FALLBACK_CSS);
});

app.get("/main.js", (_req, res) => {
  const file = findFrontendFile("main.js");
  if (file) return res.sendFile(file);
  res.type("application/javascript").send(FALLBACK_JS);
});

app.get(["/", "/index.html"], (_req, res) => {
  const indexPath = findFrontendFile("index.html");
  if (indexPath) return res.sendFile(indexPath);
  res.type("html").send(FALLBACK_HTML);
});

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    port: PORT,
    botReady: client.isReady(),
    hasIndexHtml: Boolean(findFrontendFile("index.html"))
  });
});

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
    }
  }),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (/^image\/(png|jpeg|gif|webp)$/.test(file.mimetype)) cb(null, true);
    else cb(new Error("Only PNG, JPG, GIF and WEBP images are allowed."));
  }
});

function auth(req, res, next) {
  if (req.session && req.session.authed) return next();
  return res.status(401).json({ error: "سجّل الدخول أولاً." });
}

function guild() {
  const id = config.selectedGuildId;
  return id ? client.guilds.cache.get(id) : null;
}

async function selectOnlyGuild() {
  const all = [...client.guilds.cache.values()];
  if (!config.selectedGuildId && all.length) {
    config.selectedGuildId = all[0].id;
    saveConfig();
    console.log(`Selected first server: ${all[0].name} (${all[0].id})`);
  }
  for (const g of all) {
    if (config.selectedGuildId && g.id !== config.selectedGuildId) {
      console.log(`Leaving extra server: ${g.name} (${g.id})`);
      await g.leave().catch(err => console.error("Could not leave extra server:", err.message));
    }
  }
}

client.on(Events.GuildCreate, async g => {
  if (!config.selectedGuildId) {
    config.selectedGuildId = g.id;
    saveConfig();
    console.log(`Selected first server: ${g.name} (${g.id})`);
  } else if (g.id !== config.selectedGuildId) {
    await g.leave().catch(err => console.error("Could not leave extra server:", err.message));
  }
});

client.on(Events.GuildDelete, g => {
  if (g.id === config.selectedGuildId) {
    console.warn("The selected server is no longer available. The bot will not silently switch to another server.");
  }
});

function isStaff(member, roleId) {
  return !!(member && roleId && member.roles && member.roles.cache.has(roleId));
}

function safeText(s, max = 1800) {
  return String(s || "").slice(0, max);
}

function fill(text, member) {
  return String(text || "")
    .replaceAll("{user}", `<@${member.id}>`)
    .replaceAll("{username}", member.user.username)
    .replaceAll("{server}", member.guild.name);
}

app.post("/api/login", async (req, res) => {
  const password = Buffer.from(String((req.body && req.body.password) || ""));
  const expected = Buffer.from(String(process.env.DASHBOARD_PASSWORD));
  const matches = password.length === expected.length && crypto.timingSafeEqual(password, expected);
  if (!matches) return res.status(401).json({ error: "كلمة المرور غير صحيحة." });
  req.session.authed = true;
  res.json({ ok: true });
});

app.post("/api/logout", (req, res) => req.session.destroy(() => res.json({ ok: true })));

app.get("/api/state", auth, async (_req, res) => {
  const g = guild();
  if (!g) return res.status(503).json({ error: "لم يتم اختيار سيرفر بعد. أضف البوت إلى سيرفرك الأول ثم أعد فتح اللوحة." });
  await g.channels.fetch();
  await g.roles.fetch();
  res.json({
    config,
    guild: {
      name: g.name,
      channels: g.channels.cache
        .filter(c => [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildCategory].includes(c.type))
        .map(c => ({ id: c.id, name: c.name, type: c.type })),
      roles: g.roles.cache
        .filter(r => r.id !== g.id && !r.managed)
        .map(r => ({ id: r.id, name: r.name }))
    }
  });
});

app.put("/api/config", auth, (req, res) => {
  const body = req.body || {};
  config = {
    welcome: { ...defaults.welcome, ...(body.welcome || {}) },
    tickets: { ...defaults.tickets, ...(body.tickets || {}) },
    announcement: { ...defaults.announcement, ...(body.announcement || {}) },
    shortcuts: Array.isArray(body.shortcuts)
      ? body.shortcuts.slice(0, 30).map(x => ({
          word: safeText(x.word, 30).trim(),
          action: ["lock", "unlock", "kick", "ban"].includes(x.action) ? x.action : "lock",
          roleId: safeText(x.roleId, 30)
        })).filter(x => x.word)
      : config.shortcuts
  };
  saveConfig();
  res.json({ ok: true });
});

app.post("/api/upload", auth, upload.single("image"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "لم يتم اختيار صورة." });
  res.json({ url: `/uploads/${req.file.filename}` });
});

app.post("/api/announcement", auth, async (req, res) => {
  try {
    const g = guild();
    const channel = g && await g.channels.fetch(config.announcement.channelId);
    if (!channel || !channel.isTextBased()) return res.status(400).json({ error: "اختر روم نصي صحيحاً." });
    const content = safeText((req.body && req.body.message) || config.announcement.message);
    if (!content.trim()) return res.status(400).json({ error: "اكتب الرسالة أولاً." });
    await channel.send({ content, allowedMentions: { parse: [] } });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post("/api/ticket-panel", auth, async (_req, res) => {
  try {
    const g = guild();
    const channel = g && await g.channels.fetch(config.tickets.panelChannelId);
    if (!channel || !channel.isTextBased()) return res.status(400).json({ error: "اختر روم لوحة التذاكر." });
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId("ticket:open")
        .setLabel(config.tickets.buttonLabel || "فتح تذكرة")
        .setStyle(ButtonStyle.Primary)
    );
    await channel.send({ content: safeText(config.tickets.panelMessage), components: [row], allowedMentions: { parse: [] } });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

client.on(Events.GuildMemberAdd, async member => {
  try {
    if (!config.selectedGuildId || member.guild.id !== config.selectedGuildId || !config.welcome.enabled) return;
    if (config.welcome.channelId) {
      const ch = await member.guild.channels.fetch(config.welcome.channelId);
      if (ch && ch.isTextBased()) {
        const payload = { content: fill(config.welcome.publicMessage, member), allowedMentions: { users: [member.id] } };
        if (config.welcome.image) {
          payload.files = [path.join(__dirname, config.welcome.image.replace(/^\//, ""))].filter(fs.existsSync);
        }
        await ch.send(payload);
      }
    }
    if (config.welcome.dmEnabled) {
      await member.send({ content: fill(config.welcome.dmMessage, member), allowedMentions: { parse: [] } }).catch(() => {});
    }
  } catch (e) {
    console.error("Welcome error:", e.message);
  }
});

client.on(Events.InteractionCreate, async interaction => {
  if (!interaction.isButton() || !config.selectedGuildId || interaction.guildId !== config.selectedGuildId) return;
  const g = interaction.guild;
  if (!g) return;
  try {
    if (interaction.customId === "ticket:open") {
      if (!config.tickets.enabled) {
        return interaction.reply({ content: "نظام التذاكر غير مفعل حالياً.", ephemeral: true });
      }
      const existing = g.channels.cache.find(c => c.topic === `ticket-owner:${interaction.user.id}`);
      if (existing) {
        return interaction.reply({ content: `لديك تذكرة مفتوحة بالفعل: ${existing}`, ephemeral: true });
      }
      const overwrites = [
        { id: g.roles.everyone.id, deny: [PermissionsBitField.Flags.ViewChannel] },
        {
          id: interaction.user.id,
          allow: [
            PermissionsBitField.Flags.ViewChannel,
            PermissionsBitField.Flags.SendMessages,
            PermissionsBitField.Flags.ReadMessageHistory
          ]
        }
      ];
      if (config.tickets.staffRoleId) {
        overwrites.push({
          id: config.tickets.staffRoleId,
          allow: [
            PermissionsBitField.Flags.ViewChannel,
            PermissionsBitField.Flags.SendMessages,
            PermissionsBitField.Flags.ReadMessageHistory
          ]
        });
      }
      const channel = await g.channels.create({
        name: `ticket-${interaction.user.username}`.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 85) || `ticket-${interaction.user.id}`,
        type: ChannelType.GuildText,
        parent: config.tickets.categoryId || null,
        topic: `ticket-owner:${interaction.user.id}`,
        permissionOverwrites: overwrites
      });
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId("ticket:claim")
          .setLabel(config.tickets.claimLabel || "استلام")
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId("ticket:close")
          .setLabel(config.tickets.closeLabel || "إغلاق")
          .setStyle(ButtonStyle.Danger)
      );
      await channel.send({
        content: `${config.tickets.staffRoleId ? `<@&${config.tickets.staffRoleId}> ` : ""}${fill(config.tickets.ticketMessage, interaction.member)}`,
        components: [row],
        allowedMentions: { roles: config.tickets.staffRoleId ? [config.tickets.staffRoleId] : [], users: [interaction.user.id] }
      });
      await interaction.reply({ content: `تم فتح تذكرتك: ${channel}`, ephemeral: true });
      return;
    }

    const channel = interaction.channel;
    const ownerId = channel && channel.topic && channel.topic.match(/^ticket-owner:(\d+)$/)?.[1];
    if (!ownerId) {
      return interaction.reply({ content: "هذا الزر ليس داخل تذكرة.", ephemeral: true });
    }
    const staff = isStaff(interaction.member, config.tickets.staffRoleId);
    if (interaction.customId === "ticket:claim") {
      if (!staff) return interaction.reply({ content: "هذه الميزة للإدارة فقط.", ephemeral: true });
      await interaction.reply({ content: `تم استلام تذكرتك بواسطة ${interaction.user}.`, allowedMentions: { users: [ownerId] } });
    } else if (interaction.customId === "ticket:close") {
      if (!staff) return interaction.reply({ content: "لا تملك صلاحية إغلاق التذكرة.", ephemeral: true });
      await interaction.reply({ content: "سيتم إغلاق التذكرة خلال 3 ثوانٍ." });
      setTimeout(() => channel.delete("Ticket closed by staff").catch(() => {}), 3000);
    }
  } catch (e) {
    console.error("Button error:", e);
    if (interaction.deferred || interaction.replied) return;
    await interaction.reply({ content: "حدث خطأ أثناء تنفيذ الطلب.", ephemeral: true }).catch(() => {});
  }
});

client.on(Events.MessageCreate, async message => {
  if (!message.guild || message.author.bot || !config.selectedGuildId || message.guild.id !== config.selectedGuildId) return;
  const content = message.content.trim();
  const shortcut = config.shortcuts.find(s => s.word === content.split(/\s+/)[0]);
  if (!shortcut) return;
  const member = message.member;
  if (!isStaff(member, shortcut.roleId)) return;
  const target = message.mentions.members && message.mentions.members.first();
  try {
    if (shortcut.action === "lock" || shortcut.action === "unlock") {
      if (!message.channel.permissionOverwrites) return;
      await message.channel.permissionOverwrites.edit(message.guild.roles.everyone, {
        SendMessages: shortcut.action === "lock" ? false : null
      });
      await message.reply(shortcut.action === "lock" ? "تم قفل الروم." : "تم فتح الروم.");
    } else {
      if (!target) return message.reply("منشن العضو المطلوب أولاً.");
      if (target.id === message.author.id || target.id === client.user.id) {
        return message.reply("لا يمكن تنفيذ الإجراء على هذا العضو.");
      }
      if (shortcut.action === "kick") {
        if (!target.kickable) return message.reply("لا أملك صلاحية طرد هذا العضو أو أن رتبته أعلى من رتبة البوت.");
        await target.kick(`Action by ${message.author.tag}`);
        await message.reply("تم طرد العضو.");
      } else if (shortcut.action === "ban") {
        if (!target.bannable) return message.reply("لا أملك صلاحية حظر هذا العضو أو أن رتبته أعلى من رتبة البوت.");
        await target.ban({ reason: `Action by ${message.author.tag}` });
        await message.reply("تم حظر العضو.");
      }
    }
  } catch (_e) {
    await message.reply("تعذر تنفيذ الأمر. تحقق من صلاحيات البوت ورتبه.");
  }
});

client.once(Events.ClientReady, async c => {
  console.log(`Logged in as ${c.user.tag}`);
  await selectOnlyGuild();
  const g = guild();
  if (!g) console.warn("No server is selected yet. Invite the bot to your intended server.");
});

client.login(process.env.DISCORD_TOKEN);

app.listen(PORT, HOST, () => console.log(`Dashboard listening on port ${PORT}`));
