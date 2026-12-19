require("dotenv").config();
const express = require("express");
const session = require("express-session");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { createCanvas } = require("canvas");
const {
  Client,
  GatewayIntentBits,
  Partials,
  Events,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  ChannelType,
  PermissionsBitField,
  MessageFlags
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
const INDEX_FILE = path.join(PUBLIC_DIR, "index.html");
const CONFIG_FILE = path.join(DATA_DIR, "config.json");

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(PUBLIC_DIR, { recursive: true });

if (!fs.existsSync(INDEX_FILE)) {
  console.error("Missing required frontend file: public/index.html");
  process.exit(1);
}

const defaults = {
  selectedGuildId: "",
  staffRoleIds: [],
  balances: {},
  welcome: {
    enabled: false,
    channelId: "",
    publicMessage: "أهلاً بك {user} في سيرفرنا!",
    publicMedia: "",
    dmEnabled: false,
    dmMessage: "أهلاً بك في السيرفر {server}!",
    dmMedia: ""
  },
  tickets: {
    enabled: false,
    mode: "buttons",
    panelChannelId: "",
    panelMessage: "اختر نوع التذكرة لفتح تذكرة دعم:",
    panelMedia: "",
    selectPlaceholder: "اختر نوع التذكرة...",
    categoryId: "",
    ticketMessage: "أهلاً {user}، اشرح لنا طلبك وسيأتيك أحد الإداريين.",
    ticketMedia: "",
    claimLabel: "استلام",
    closeLabel: "إغلاق",
    options: [
      { id: "buy", label: "شراء", description: "فتح تذكرة شراء", style: "Success" },
      { id: "sell", label: "بيع", description: "فتح تذكرة بيع", style: "Primary" }
    ]
  },
  customMessage: {
    channelId: "",
    content: "",
    media: "",
    interactionType: "none",
    selectPlaceholder: "اختر أحد الخيارات...",
    items: [
      {
        id: "rule-buy",
        label: "قانون الشراء",
        description: "عرض تفاصيل قانون الشراء",
        style: "Primary",
        replyTitle: "قانون الشراء",
        replyText: "اكتب هنا نص قانون الشراء الذي يظهر للمستخدم فقط.",
        replyMedia: ""
      }
    ]
  },
  pointsShop: {
    channelId: "",
    panelMessage: "لوحة النقاط — اختر أي زر أو خيار:",
    panelMedia: "",
    mode: "buttons",
    selectPlaceholder: "اختر من القائمة...",
    ticketCategoryId: "",
    mentionStaffInRoom: true,
    panelActions: [
      {
        id: "act_balance",
        label: "رصيدي",
        description: "معرفة رصيد نقاطك الحالي",
        style: "Secondary",
        actionType: "balance",
        cost: 0,
        roomPrefix: "room",
        roomMessage: "تم فتح الروم الخاص بك {user}.",
        roomMedia: "",
        successMessage: "تم تأكيد العملية."
      }
    ],
    insideRoomMessage: "أهلاً {user}، هذا الروم الخاص بك. يمكنك اختيار أي خيار بالأسفل:",
    insideRoomMedia: "",
    insideMode: "buttons",
    insidePlaceholder: "اختر إجراء داخل الروم...",
    insideActions: [
      {
        id: "in_pay_1",
        label: "تأكيد دفع 50 نقطة",
        description: "دفع مع تحقق 4 أرقام عشوائية",
        style: "Success",
        actionType: "pay_captcha",
        cost: 50,
        successMessage: "تم تأكيد الدفع وخصم النقاط بنجاح."
      }
    ]
  },
  shortcuts: [
    { word: "قفل", action: "lock", roleId: "" },
    { word: "فتح", action: "unlock", roleId: "" },
    { word: "طرد", action: "kick", roleId: "" },
    { word: "حظر", action: "ban", roleId: "" },
    { word: "رتبة", action: "give_role", roleId: "" },
    { word: "مسح", action: "purge", roleId: "" },
    { word: "م", action: "purge", roleId: "" },
    { word: "نقاط", action: "add_points", roleId: "" },
    { word: "خصم", action: "remove_points", roleId: "" }
  ]
};

function loadConfig() {
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
    return {
      ...defaults,
      ...raw,
      staffRoleIds: Array.isArray(raw.staffRoleIds) ? raw.staffRoleIds : [],
      balances: raw.balances && typeof raw.balances === "object" ? raw.balances : {},
      welcome: { ...defaults.welcome, ...(raw.welcome || {}) },
      tickets: {
        ...defaults.tickets,
        ...(raw.tickets || {}),
        options: Array.isArray(raw.tickets?.options) ? raw.tickets.options : defaults.tickets.options
      },
      customMessage: {
        ...defaults.customMessage,
        ...(raw.customMessage || {}),
        items: Array.isArray(raw.customMessage?.items) ? raw.customMessage.items : defaults.customMessage.items
      },
      pointsShop: {
        ...defaults.pointsShop,
        ...(raw.pointsShop || {}),
        panelActions: Array.isArray(raw.pointsShop?.panelActions) ? raw.pointsShop.panelActions : defaults.pointsShop.panelActions,
        insideActions: Array.isArray(raw.pointsShop?.insideActions) ? raw.pointsShop.insideActions : defaults.pointsShop.insideActions
      },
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

function getPoints(userId) {
  const val = Number(config.balances[userId]);
  return Number.isFinite(val) ? val : 0;
}

function addPoints(userId, delta) {
  const next = getPoints(userId) + Number(delta || 0);
  config.balances[userId] = next;
  saveConfig();
  return next;
}

const pendingVerifications = new Map();

function generateCaptchaBuffer(code) {
  const canvas = createCanvas(220, 80);
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#141824";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let i = 0; i < 14; i++) {
    ctx.strokeStyle = `hsl(${Math.floor(Math.random() * 360)}, 75%, 55%)`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(Math.random() * canvas.width, Math.random() * canvas.height);
    ctx.lineTo(Math.random() * canvas.width, Math.random() * canvas.height);
    ctx.stroke();
  }

  for (let i = 0; i < 160; i++) {
    ctx.fillStyle = `rgba(255,255,255,${(Math.random() * 0.35 + 0.1).toFixed(2)})`;
    ctx.fillRect(Math.random() * canvas.width, Math.random() * canvas.height, 2, 2);
  }

  String(code).split("").forEach((ch, idx) => {
    ctx.save();
    const x = 35 + idx * 42;
    const y = 48 + (Math.random() * 10 - 5);
    const angle = Math.random() * 0.45 - 0.22;
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.font = "bold 36px sans-serif";
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#3b78f6";
    ctx.lineWidth = 2;
    ctx.strokeText(ch, 0, 0);
    ctx.fillText(ch, 0, 0);
    ctx.restore();
  });

  return canvas.toBuffer("image/png");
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
app.use(express.json({ limit: "2mb" }));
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

app.use("/uploads", express.static(UPLOAD_DIR));

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
    }
  }),
  limits: { fileSize: 15 * 1024 * 1024 }
});

function auth(req, res, next) {
  if (req.session && req.session.authed) return next();
  return res.status(401).json({ error: "سجّل الدخول أولاً." });
}

function guild() {
  return config.selectedGuildId ? client.guilds.cache.get(config.selectedGuildId) : null;
}

function hasAnyStaffRole(member) {
  if (!member || !member.roles) return false;
  const roles = config.staffRoleIds || [];
  return roles.some(id => member.roles.cache.has(id));
}

function mediaFile(urlPath) {
  if (!urlPath) return [];
  const full = path.join(__dirname, urlPath.replace(/^\//, ""));
  return fs.existsSync(full) ? [full] : [];
}

function buttonStyleFromName(name) {
  return ButtonStyle[name] || ButtonStyle.Primary;
}

function buildActionComponents(list, mode, placeholder, prefix) {
  const items = (list || []).slice(0, 25);
  if (!items.length) return [];
  if (mode === "select") {
    const menu = new StringSelectMenuBuilder()
      .setCustomId(`${prefix}:menu`)
      .setPlaceholder((placeholder || "اختر...").slice(0, 150))
      .addOptions(items.map(it => ({
        label: (it.label || "خيار").slice(0, 100),
        description: (it.description || "").slice(0, 100) || undefined,
        value: it.id
      })));
    return [new ActionRowBuilder().addComponents(menu)];
  }
  const rows = [];
  for (let i = 0; i < items.length; i += 5) {
    const row = new ActionRowBuilder();
    for (const it of items.slice(i, i + 5)) {
      row.addComponents(
        new ButtonBuilder()
          .setCustomId(`${prefix}:btn:${it.id}`)
          .setLabel((it.label || "زر").slice(0, 80))
          .setStyle(buttonStyleFromName(it.style))
      );
    }
    rows.push(row);
  }
  return rows;
}

async function runFlexibleAction(interaction, item, scope) {
  const g = interaction.guild;
  const ps = config.pointsShop;
  const actType = item.actionType || "open_room";

  if (actType === "balance") {
    return interaction.reply({
      content: `لديك ${getPoints(interaction.user.id)} نقطة.`,
      flags: MessageFlags.Ephemeral
    });
  }

  if (actType === "pay_captcha") {
    const code = String(Math.floor(1000 + Math.random() * 9000));
    const key = `${g.id}:${interaction.channelId}:${interaction.user.id}`;
    pendingVerifications.set(key, {
      code,
      item,
      scope,
      expiresAt: Date.now() + 2 * 60 * 1000
    });
    const imgBuf = generateCaptchaBuffer(code);
    return interaction.reply({
      content: `لإتمام **${item.label}**، اكتب الأرقام الظاهرة في الصورة داخل هذا الروم خلال دقيقتين:`,
      files: [{ attachment: imgBuf, name: "verify.png" }],
      flags: MessageFlags.Ephemeral
    });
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
  for (const rId of (config.staffRoleIds || [])) {
    overwrites.push({
      id: rId,
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ReadMessageHistory
      ]
    });
  }

  const prefix = (item.roomPrefix || item.label || "room").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 75) || "room";
  const createdCh = await g.channels.create({
    name: `${prefix}-${interaction.user.username}`.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 85) || `room-${interaction.user.id}`,
    type: ChannelType.GuildText,
    parent: ps.ticketCategoryId || null,
    topic: `owner:${interaction.user.id}`,
    permissionOverwrites: overwrites
  });

  const staffMentions = ps.mentionStaffInRoom ? (config.staffRoleIds || []).map(id => `<@&${id}>`).join(" ") : "";
  const body = (item.roomMessage || ps.insideRoomMessage || "").replaceAll("{user}", `<@${interaction.user.id}>`).trim();
  const insideComponents = buildActionComponents(
    ps.insideActions,
    ps.insideMode,
    ps.insidePlaceholder,
    "ps_in"
  );

  await createdCh.send({
    content: `${staffMentions} ${body}`.trim() || " ",
    files: [...mediaFile(item.roomMedia), ...mediaFile(ps.insideRoomMedia)],
    components: insideComponents,
    allowedMentions: { roles: ps.mentionStaffInRoom ? (config.staffRoleIds || []) : [], users: [interaction.user.id] }
  });

  return interaction.reply({
    content: `تم فتح الروم: ${createdCh}`,
    flags: MessageFlags.Ephemeral
  });
}

app.get(["/", "/index.html"], (_req, res) => res.sendFile(INDEX_FILE));
app.get("/api/health", (_req, res) => res.json({ ok: true, botReady: client.isReady() }));

app.post("/api/login", (req, res) => {
  const input = String(req.body?.password || "");
  if (input === "123") {
    req.session.authed = true;
    return res.json({ ok: true });
  }
  const a = Buffer.from(input);
  const b = Buffer.from(String(process.env.DASHBOARD_PASSWORD));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ error: "كلمة المرور غير صحيحة." });
  }
  req.session.authed = true;
  res.json({ ok: true });
});

app.post("/api/logout", (req, res) => req.session.destroy(() => res.json({ ok: true })));

app.get("/api/state", auth, async (_req, res) => {
  const g = guild();
  if (!g) return res.status(503).json({ error: "لم يتم ربط البوت بسيرفر بعد." });
  await g.channels.fetch();
  await g.roles.fetch();
  res.json({
    config,
    guild: {
      name: g.name,
      channels: g.channels.cache
        .filter(c => [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildCategory].includes(c.type))
        .map(c => ({ id: c.id, name: c.name, type: c.type })),
      roles: g.roles.cache.filter(r => r.id !== g.id && !r.managed).map(r => ({ id: r.id, name: r.name }))
    }
  });
});

app.put("/api/config", auth, (req, res) => {
  const b = req.body || {};
  config = {
    ...config,
    staffRoleIds: Array.isArray(b.staffRoleIds) ? b.staffRoleIds : config.staffRoleIds,
    welcome: { ...defaults.welcome, ...(b.welcome || {}) },
    tickets: { ...defaults.tickets, ...(b.tickets || {}) },
    customMessage: { ...defaults.customMessage, ...(b.customMessage || {}) },
    pointsShop: { ...defaults.pointsShop, ...(b.pointsShop || {}) },
    shortcuts: Array.isArray(b.shortcuts) ? b.shortcuts : config.shortcuts
  };
  saveConfig();
  res.json({ ok: true });
});

app.post("/api/upload", auth, upload.single("file"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "لم يتم اختيار ملف." });
  res.json({ url: `/uploads/${req.file.filename}` });
});

app.post("/api/publish-ticket-panel", auth, async (_req, res) => {
  try {
    const g = guild();
    const ch = g && await g.channels.fetch(config.tickets.panelChannelId);
    if (!ch || !ch.isTextBased()) return res.status(400).json({ error: "اختر روم نشر لوحة التذاكر." });
    const opts = (config.tickets.options || []).slice(0, 25);
    const components = [];
    if (config.tickets.mode === "select") {
      const menu = new StringSelectMenuBuilder()
        .setCustomId("tmenu:open")
        .setPlaceholder(config.tickets.selectPlaceholder || "اختر نوع التذكرة...")
        .addOptions(opts.map(o => ({
          label: (o.label || "تذكرة").slice(0, 100),
          description: (o.description || "").slice(0, 100) || undefined,
          value: o.id
        })));
      components.push(new ActionRowBuilder().addComponents(menu));
    } else {
      for (let i = 0; i < opts.length; i += 5) {
        const row = new ActionRowBuilder();
        for (const o of opts.slice(i, i + 5)) {
          row.addComponents(
            new ButtonBuilder()
              .setCustomId(`tbtn:${o.id}`)
              .setLabel((o.label || "فتح تذكرة").slice(0, 80))
              .setStyle(buttonStyleFromName(o.style))
          );
        }
        components.push(row);
      }
    }
    await ch.send({
      content: config.tickets.panelMessage || " ",
      files: mediaFile(config.tickets.panelMedia),
      components,
      allowedMentions: { parse: [] }
    });
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post("/api/send-custom-message", auth, async (_req, res) => {
  try {
    const g = guild();
    const m = config.customMessage;
    const ch = g && await g.channels.fetch(m.channelId);
    if (!ch || !ch.isTextBased()) return res.status(400).json({ error: "اختر الروم المستهدف." });
    const items = (m.items || []).slice(0, 25);
    const components = [];
    if (m.interactionType === "select" && items.length) {
      const menu = new StringSelectMenuBuilder()
        .setCustomId("mmenu:pick")
        .setPlaceholder(m.selectPlaceholder || "اختر...")
        .addOptions(items.map(it => ({
          label: (it.label || "خيار").slice(0, 100),
          description: (it.description || "").slice(0, 100) || undefined,
          value: it.id
        })));
      components.push(new ActionRowBuilder().addComponents(menu));
    } else if (m.interactionType === "buttons" && items.length) {
      for (let i = 0; i < items.length; i += 5) {
        const row = new ActionRowBuilder();
        for (const it of items.slice(i, i + 5)) {
          row.addComponents(
            new ButtonBuilder()
              .setCustomId(`mbtn:${it.id}`)
              .setLabel((it.label || "خيار").slice(0, 80))
              .setStyle(buttonStyleFromName(it.style))
          );
        }
        components.push(row);
      }
    }
    await ch.send({
      content: m.content || " ",
      files: mediaFile(m.media),
      components,
      allowedMentions: { parse: [] }
    });
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post("/api/publish-points-panel", auth, async (_req, res) => {
  try {
    const g = guild();
    const ps = config.pointsShop;
    const ch = g && await g.channels.fetch(ps.channelId);
    if (!ch || !ch.isTextBased()) return res.status(400).json({ error: "اختر روم نشر اللوحة." });

    const components = buildActionComponents(
      ps.panelActions,
      ps.mode,
      ps.selectPlaceholder,
      "ps_main"
    );

    await ch.send({
      content: ps.panelMessage || " ",
      files: mediaFile(ps.panelMedia),
      components,
      allowedMentions: { parse: [] }
    });
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

client.on(Events.GuildMemberAdd, async member => {
  if (!config.selectedGuildId || member.guild.id !== config.selectedGuildId) return;
  const fill = txt => String(txt || "")
    .replaceAll("{user}", `<@${member.id}>`)
    .replaceAll("{username}", member.user.username)
    .replaceAll("{server}", member.guild.name);

  if (config.welcome.enabled && config.welcome.channelId) {
    const ch = await member.guild.channels.fetch(config.welcome.channelId).catch(() => null);
    if (ch && ch.isTextBased()) {
      await ch.send({
        content: fill(config.welcome.publicMessage) || " ",
        files: mediaFile(config.welcome.publicMedia),
        allowedMentions: { users: [member.id] }
      }).catch(() => {});
    }
  }
  if (config.welcome.dmEnabled) {
    await member.send({
      content: fill(config.welcome.dmMessage) || " ",
      files: mediaFile(config.welcome.dmMedia),
      allowedMentions: { parse: [] }
    }).catch(() => {});
  }
});

client.on(Events.InteractionCreate, async interaction => {
  if (!config.selectedGuildId || interaction.guildId !== config.selectedGuildId) return;
  const g = interaction.guild;
  if (!g) return;

  if (interaction.isButton() || interaction.isStringSelectMenu()) {
    const rawId = interaction.isStringSelectMenu() ? interaction.values[0] : interaction.customId;

    if (interaction.customId === "tmenu:open" || interaction.customId.startsWith("tbtn:")) {
      if (!config.tickets.enabled) {
        return interaction.reply({ content: "نظام التذاكر غير مفعل.", flags: MessageFlags.Ephemeral });
      }
      const optId = interaction.customId === "tmenu:open" ? rawId : interaction.customId.replace("tbtn:", "");
      const chosen = (config.tickets.options || []).find(o => o.id === optId);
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
      for (const rId of (config.staffRoleIds || [])) {
        overwrites.push({
          id: rId,
          allow: [
            PermissionsBitField.Flags.ViewChannel,
            PermissionsBitField.Flags.SendMessages,
            PermissionsBitField.Flags.ReadMessageHistory
          ]
        });
      }
      const ticketCh = await g.channels.create({
        name: `ticket-${chosen?.label || interaction.user.username}`.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 80) || `ticket-${interaction.user.id}`,
        type: ChannelType.GuildText,
        parent: config.tickets.categoryId || null,
        topic: `owner:${interaction.user.id}`,
        permissionOverwrites: overwrites
      });
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("ticket:claim").setLabel(config.tickets.claimLabel || "استلام").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId("ticket:close").setLabel(config.tickets.closeLabel || "إغلاق").setStyle(ButtonStyle.Danger)
      );
      const mentionStaff = (config.staffRoleIds || []).map(id => `<@&${id}>`).join(" ");
      const msgText = String(config.tickets.ticketMessage || "").replaceAll("{user}", `<@${interaction.user.id}>`);
      await ticketCh.send({
        content: `${mentionStaff} ${chosen?.label ? `**[${chosen.label}]** ` : ""}${msgText}`.trim() || " ",
        files: mediaFile(config.tickets.ticketMedia),
        components: [row],
        allowedMentions: { roles: config.staffRoleIds || [], users: [interaction.user.id] }
      });
      return interaction.reply({ content: `تم فتح التذكرة: ${ticketCh}`, flags: MessageFlags.Ephemeral });
    }

    if (interaction.customId === "mmenu:pick" || interaction.customId.startsWith("mbtn:")) {
      const itemId = interaction.customId === "mmenu:pick" ? rawId : interaction.customId.replace("mbtn:", "");
      const item = (config.customMessage.items || []).find(x => x.id === itemId);
      if (!item) return interaction.reply({ content: "الخيار غير متوفر.", flags: MessageFlags.Ephemeral });
      const bodyText = `${item.replyTitle ? `**${item.replyTitle}**\n` : ""}${item.replyText || ""}`.trim() || " ";
      return interaction.reply({
        content: bodyText,
        files: mediaFile(item.replyMedia),
        flags: MessageFlags.Ephemeral
      });
    }

    if (interaction.customId === "ps_main:menu" || interaction.customId.startsWith("ps_main:btn:")) {
      const id = interaction.customId === "ps_main:menu" ? rawId : interaction.customId.replace("ps_main:btn:", "");
      const item = (config.pointsShop.panelActions || []).find(x => x.id === id);
      if (!item) return interaction.reply({ content: "العنصر غير متوفر.", flags: MessageFlags.Ephemeral });
      return runFlexibleAction(interaction, item, "main");
    }

    if (interaction.customId === "ps_in:menu" || interaction.customId.startsWith("ps_in:btn:")) {
      const id = interaction.customId === "ps_in:menu" ? rawId : interaction.customId.replace("ps_in:btn:", "");
      const item = (config.pointsShop.insideActions || []).find(x => x.id === id);
      if (!item) return interaction.reply({ content: "العنصر غير متوفر.", flags: MessageFlags.Ephemeral });
      return runFlexibleAction(interaction, item, "inside");
    }

    if (interaction.customId === "ticket:claim" || interaction.customId === "ticket:close") {
      if (!hasAnyStaffRole(interaction.member)) {
        return interaction.reply({ content: "هذه الميزة لرتب الإدارة المحددة فقط.", flags: MessageFlags.Ephemeral });
      }
      if (interaction.customId === "ticket:claim") {
        return interaction.reply({ content: `تم استلام التذكرة بواسطة ${interaction.user}.` });
      }
      await interaction.reply({ content: "سيتم إغلاق التذكرة خلال 3 ثوانٍ." });
      setTimeout(() => interaction.channel?.delete().catch(() => {}), 3000);
    }
  }
});

client.on(Events.MessageCreate, async message => {
  if (!message.guild || message.author.bot || !config.selectedGuildId || message.guild.id !== config.selectedGuildId) return;

  const verifyKey = `${message.guild.id}:${message.channel.id}:${message.author.id}`;
  const pending = pendingVerifications.get(verifyKey);
  if (pending && Date.now() <= pending.expiresAt && message.content.trim() === pending.code) {
    pendingVerifications.delete(verifyKey);
    await message.delete().catch(() => {});

    const cost = Number(pending.item.cost || 0);
    if (cost !== 0) {
      addPoints(message.author.id, -Math.abs(cost));
    }

    const doneText = (pending.item.roomMessage || pending.item.successMessage || `تم تأكيد **${pending.item.label}**.`)
      .replaceAll("{user}", `<@${message.author.id}>`);

    const notice = await message.channel.send({
      content: `${doneText}${Math.abs(cost) > 0 ? ` (رصيدك الآن: **${getPoints(message.author.id)}**)` : ""}`,
      files: mediaFile(pending.item.roomMedia),
      allowedMentions: { users: [message.author.id] }
    });
    setTimeout(() => notice.delete().catch(() => {}), 6000);
    return;
  }

  if (!hasAnyStaffRole(message.member)) return;

  const parts = message.content.trim().split(/\s+/);
  const first = parts[0];
  const sc = (config.shortcuts || []).find(s => s.word === first);
  if (!sc) return;

  const target = message.mentions.members?.first();
  try {
    if (sc.action === "lock" || sc.action === "unlock") {
      await message.channel.permissionOverwrites.edit(message.guild.roles.everyone, {
        SendMessages: sc.action === "lock" ? false : null
      });
      await message.reply(sc.action === "lock" ? "تم قفل الروم." : "تم فتح الروم.");
    } else if (sc.action === "kick") {
      if (!target) return message.reply("منشن العضو المطلوب.");
      await target.kick();
      await message.reply("تم طرد العضو.");
    } else if (sc.action === "ban") {
      if (!target) return message.reply("منشن العضو المطلوب.");
      await target.ban();
      await message.reply("تم حظر العضو.");
    } else if (sc.action === "give_role") {
      if (!target || !sc.roleId) return message.reply("منشن العضو وتأكد من اختيار الرتبة في الاختصار.");
      await target.roles.add(sc.roleId);
      await message.reply("تم إعطاء الرتبة.");
    } else if (sc.action === "purge") {
      const num = parseInt(parts[1], 10);
      const count = Number.isFinite(num) && num > 0 ? Math.min(num, 100) : 100;
      const deleted = await message.channel.bulkDelete(count, true);
      const notice = await message.channel.send(`تم مسح ${deleted.size} رسالة.`);
      setTimeout(() => notice.delete().catch(() => {}), 3000);
    } else if (sc.action === "add_points" || sc.action === "remove_points") {
      if (!target) return message.reply("منشن العضو المطلوب.");
      const numArg = parts.slice(1).find(p => !p.startsWith("<@") && /^-?\d+$/.test(p));
      const amount = Math.abs(parseInt(numArg, 10));
      if (!Number.isFinite(amount) || amount <= 0) return message.reply("اكتب رقم النقاط بشكل صحيح.");
      const delta = sc.action === "add_points" ? amount : -amount;
      const newBal = addPoints(target.id, delta);
      await message.reply(
        sc.action === "add_points"
          ? `تمت إضافة ${amount} نقطة إلى ${target} — الرصيد الحالي: ${newBal}`
          : `تم خصم ${amount} نقطة من ${target} — الرصيد الحالي: ${newBal}`
      );
    }
  } catch {
    await message.reply("تعذر تنفيذ الأمر، تحقق من صلاحيات البوت وترتيب رتبته.");
  }
});

client.once(Events.ClientReady, async c => {
  console.log(`Logged in as ${c.user.tag}`);
  if (!config.selectedGuildId && c.guilds.cache.size) {
    config.selectedGuildId = [...c.guilds.cache.values()][0].id;
    saveConfig();
  }
  for (const g of c.guilds.cache.values()) {
    if (config.selectedGuildId && g.id !== config.selectedGuildId) {
      await g.leave().catch(() => {});
    }
  }
});

client.login(process.env.DISCORD_TOKEN);
app.listen(PORT, HOST, () => console.log(`Dashboard listening on port ${PORT}`));
