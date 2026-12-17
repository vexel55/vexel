require("dotenv").config();
const express = require("express");
const session = require("express-session");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const {
  Client, GatewayIntentBits, Partials, Events, ActionRowBuilder,
  ButtonBuilder, ButtonStyle, ChannelType, PermissionsBitField
} = require("discord.js");

const required = ["DISCORD_TOKEN", "DASHBOARD_PASSWORD", "SESSION_SECRET"];
for (const key of required) {
  if (!process.env[key]) {
    console.error(`Missing environment variable: ${key}`);
    process.exit(1);
  }
}

const PORT = Number(process.env.PORT || 3000);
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
    return { ...defaults, ...JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8")) };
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
app.use(express.json({ limit: "1mb" }));
app.use(session({
  name: "faisal.sid",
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
app.use(express.static(PUBLIC_DIR));

function findFrontendFile(filename) {
  const inPublic = path.join(PUBLIC_DIR, filename);
  if (fs.existsSync(inPublic)) return inPublic;
  const inRoot = path.join(__dirname, filename);
  if (fs.existsSync(inRoot)) return inRoot;
  return null;
}

app.get("/style.css", (_req, res) => {
  const file = findFrontendFile("style.css");
  if (!file) return res.status(404).type("text/css").send("");
  res.sendFile(file);
});

app.get("/main.js", (_req, res) => {
  const file = findFrontendFile("main.js");
  if (!file) return res.status(404).type("application/javascript").send("");
  res.sendFile(file);
});

app.get("/", (_req, res) => {
  const indexPath = findFrontendFile("index.html");
  if (indexPath) {
    return res.sendFile(indexPath);
  }
  return res.status(200).send(`
    <!doctype html>
    <html lang="ar" dir="rtl">
    <head><meta charset="utf-8"><title>لوحة التحكم</title></head>
    <body style="font-family:sans-serif;background:#101116;color:#f5f5f7;padding:2rem;">
      <h2>سيرفر الويب يعمل بنجاح</h2>
      <p>لم يتم العثور على ملف <code>index.html</code> بعد. تأكد من وجود <code>index.html</code> و <code>main.js</code> و <code>style.css</code> في المستودع (يفضل داخل مجلد <code>public</code>) ثم اضغط Redeploy.</p>
    </body>
    </html>
  `);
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

app.get("/api/health", (_req, res) => res.json({ ok: true, botReady: client.isReady() }));
app.listen(PORT, "0.0.0.0", () => console.log(`Dashboard listening on port ${PORT}`));
