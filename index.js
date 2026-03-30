const { Client, GatewayIntentBits, EmbedBuilder } = require('discord.js');
const axios   = require('axios');
const fs      = require('fs');
const express = require('express');
const session = require('express-session');
const path    = require('path');

const app = express();

// ─────────────────────────── Public IP ───────────────────────────
async function getPublicIP() {
  for (const url of ['https://api.ip.sb/ip', 'https://api.ipify.org']) {
    try { return (await axios.get(url, { timeout: 3000 })).data.trim(); }
    catch (_) {}
  }
  return null;
}

// ─────────────────────────── Port ────────────────────────────────
const PORT = (() => {
  for (const v of ['SERVER_PORT', 'PORT', 'APP_PORT', 'ALLOCATED_PORT']) {
    const n = parseInt(process.env[v]);
    if (n) { console.log(`📍 Using ${v}: ${n}`); return n; }
  }
  console.log('📍 Using default port: 443');
  console.log('💡 Tip: Set PORT=your_port in Startup Parameters');
  return 443;
})();

// ─────────────────────────── Config ──────────────────────────────
const CONFIG_FILE = './.npm/bot.txt';

function randStr(n) {
  const c = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from({ length: n }, () => c[Math.floor(Math.random() * c.length)]).join('');
}

let config = {
  adminPassword:    randStr(16),
  discordToken:     '',
  commandPrefix:    '!',
  welcomeEnabled:   'true',
  welcomeChannel:   '',
  welcomeMessage:   '⚡ Welcome {user} to **{server}**! Member #{count} has entered the grid.',
  autoReplyEnabled: 'true',
  autoReplies:      'hello=Hey there! 👾|help=Use !help to see all commands!',
  giveawayChannel:  '',
  botStatus:        'offline',
};

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      fs.readFileSync(CONFIG_FILE, 'utf8').split('\n').forEach(line => {
        const idx = line.indexOf('=');
        if (idx < 1) return;
        config[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
      });
      console.log('✅ Config loaded');
    } else {
      console.log('📝 First launch – generating config');
      console.log('🔑 Admin password:', config.adminPassword);
      saveConfig();
    }
  } catch (e) { console.error('❌ Config load error:', e.message); }
}

function saveConfig() {
  try {
    const dir = path.dirname(CONFIG_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(CONFIG_FILE,
      Object.entries(config).map(([k, v]) => `${k}=${v}`).join('\n'), 'utf8');
    console.log('💾 Config saved');
  } catch (e) { console.error('❌ Config save error:', e.message); }
}

loadConfig();

// ─────────────────────────── Express middleware ───────────────────
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(session({
  secret: 'cyberbot-neon-2025',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 3600000 }
}));
app.use(express.static(__dirname));

// ─────────────────────────── Giveaway store ──────────────────────
// Map<messageId(string), { prize, host, endsAt, winners, channelId, entries: Set<userId> }>
const giveaways = new Map();

// ─────────────────────────── Bot logic ───────────────────────────
let client = null;

function parseAutoReplies() {
  const map = {};
  (config.autoReplies || '').split('|').forEach(pair => {
    const idx = pair.indexOf('=');
    if (idx > 0) map[pair.slice(0, idx).trim().toLowerCase()] = pair.slice(idx + 1).trim();
  });
  return map;
}

async function endGiveaway(messageId) {
  const gw = giveaways.get(String(messageId));
  if (!gw || !client) return;
  const channel = client.channels.cache.get(gw.channelId);
  if (!channel) return;

  const entries = [...gw.entries];
  const count   = Math.min(gw.winners, entries.length);

  if (count === 0) {
    await channel.send(`🎰 Giveaway for **${gw.prize}** ended — no participants!`);
  } else {
    const chosen   = [...entries].sort(() => Math.random() - .5).slice(0, count);
    const mentions = chosen.map(id => `<@${id}>`).join(' ');
    const embed = new EmbedBuilder()
      .setTitle('🎊 GIVEAWAY ENDED')
      .setColor(0x00FFFF)
      .addFields(
        { name: '🎁 Prize',   value: gw.prize,              inline: false },
        { name: '🏆 Winners', value: mentions,               inline: false },
        { name: '👤 Host',    value: `<@${gw.host}>`,       inline: true  },
        { name: '🎟 Entries', value: String(entries.length), inline: true  }
      )
      .setFooter({ text: 'CyberBot Giveaway System' })
      .setTimestamp();
    await channel.send({ embeds: [embed] });
  }
  giveaways.delete(String(messageId));
}

function startBot() {
  const token = (config.discordToken || '').trim();
  if (!token) {
    console.log('⚠️  No Discord Token configured');
    return false;
  }

  try {
    client = new Client({
      intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildMessageReactions,
        GatewayIntentBits.MessageContent,
      ],
    });

    // ── Ready ────────────────────────────────────────────────────
    client.once('ready', () => {
      console.log(`✅ Bot online: ${client.user.tag}`);
      config.botStatus = 'online';
      saveConfig();
    });

    // ── Member join ──────────────────────────────────────────────
    client.on('guildMemberAdd', async member => {
      if (config.welcomeEnabled !== 'true') return;
      const chId    = (config.welcomeChannel || '').trim();
      const channel = chId
        ? member.guild.channels.cache.get(chId)
        : member.guild.channels.cache.find(c => c.name === 'general' && c.isTextBased());
      if (!channel) return;

      const msg = (config.welcomeMessage || '')
        .replace('{user}',   member.toString())
        .replace('{server}', member.guild.name)
        .replace('{count}',  member.guild.memberCount)
        .replace('{name}',   member.displayName);

      const embed = new EmbedBuilder()
        .setDescription(msg)
        .setColor(0x00FFFF)
        .setThumbnail(member.displayAvatarURL())
        .setFooter({ text: new Date().toLocaleString() });
      await channel.send({ embeds: [embed] });
    });

    // ── Reaction add → giveaway entry ───────────────────────────
    client.on('messageReactionAdd', async (reaction, user) => {
      if (user.bot || reaction.emoji.name !== '🎉') return;
      const gw = giveaways.get(String(reaction.message.id));
      if (gw) gw.entries.add(user.id);
    });

    // ── Reaction remove → cancel entry ──────────────────────────
    client.on('messageReactionRemove', async (reaction, user) => {
      if (reaction.emoji.name !== '🎉') return;
      const gw = giveaways.get(String(reaction.message.id));
      if (gw) gw.entries.delete(user.id);
    });

    // ── Messages ─────────────────────────────────────────────────
    client.on('messageCreate', async message => {
      if (message.author.bot) return;
      const content = message.content.trim();
      const pfx     = config.commandPrefix || '!';

      // !help
      if (content === `${pfx}help`) {
        const embed = new EmbedBuilder()
          .setTitle('⚡ CyberBot Command Matrix')
          .setColor(0x00FFFF)
          .addFields(
            { name: '🎉 Giveaway', inline: false,
              value: `\`${pfx}gstart <mins> <winners> <prize>\`\n\`${pfx}gend <msg_id>\`\n\`${pfx}greroll <msg_id>\`` },
            { name: '📊 Poll', inline: false,
              value: `\`${pfx}poll <question> | <opt1> | <opt2> ...\`` },
            { name: '🎲 Fun', inline: false,
              value: `\`${pfx}roll [max]\`  \`${pfx}pick <a>|<b>|...\`  \`${pfx}8ball <q>\`  \`${pfx}coinflip\`` },
            { name: 'ℹ️ Info', inline: false,
              value: `\`${pfx}userinfo [@user]\`  \`${pfx}serverinfo\`  \`${pfx}ping\`  \`${pfx}avatar [@user]\`` },
          )
          .setFooter({ text: 'CyberBot · Multi-Function' });
        return message.reply({ embeds: [embed] });
      }

      // !ping
      if (content === `${pfx}ping`) {
        return message.reply(`📡 Pong! WebSocket latency: \`${Math.round(client.ws.ping)}ms\``);
      }

      // !roll
      if (content.toLowerCase().startsWith(`${pfx}roll`)) {
        const max = parseInt(content.split(/\s+/)[1]) || 100;
        return message.reply(`🎲 Rolled **${Math.floor(Math.random() * max) + 1}** (1 – ${max})`);
      }

      // !coinflip
      if (content === `${pfx}coinflip`) {
        return message.reply(Math.random() < .5 ? '🪙 **Heads!**' : '🪙 **Tails!**');
      }

      // !pick
      if (content.toLowerCase().startsWith(`${pfx}pick `)) {
        const items = content.slice(pfx.length + 5).split('|').map(s => s.trim()).filter(Boolean);
        if (!items.length) return message.reply('❌ Usage: `!pick option1 | option2`');
        return message.reply(`✨ I choose: **${items[Math.floor(Math.random() * items.length)]}**`);
      }

      // !8ball
      if (content.toLowerCase().startsWith(`${pfx}8ball `)) {
        const answers = [
          'It is certain.','Without a doubt.','Yes, definitely.',
          'You may rely on it.','Most likely.','Outlook good.',
          'Reply hazy, try again.','Ask again later.',
          "Don't count on it.",'My reply is no.','Very doubtful.',
        ];
        const embed = new EmbedBuilder()
          .setTitle('🎱 Magic 8-Ball').setColor(0x1a1a2e)
          .addFields(
            { name: 'Question', value: content.slice(pfx.length + 6).trim() },
            { name: 'Answer',   value: answers[Math.floor(Math.random() * answers.length)] }
          );
        return message.reply({ embeds: [embed] });
      }

      // !poll
      if (content.toLowerCase().startsWith(`${pfx}poll `)) {
        const parts = content.slice(pfx.length + 5).split('|').map(s => s.trim());
        if (parts.length < 2) return message.reply('❌ Usage: `!poll question | opt1 | opt2`');
        const [question, ...opts] = parts;
        const emojis = ['1️⃣','2️⃣','3️⃣','4️⃣','5️⃣','6️⃣','7️⃣','8️⃣','9️⃣'];
        const slice  = opts.slice(0, 9);
        const embed  = new EmbedBuilder()
          .setTitle(`📊 ${question}`).setColor(0x00FFFF)
          .setDescription(slice.map((o, i) => `${emojis[i]} ${o}`).join('\n'))
          .setFooter({ text: `Poll by ${message.author.displayName}` });
        const poll = await message.channel.send({ embeds: [embed] });
        for (let i = 0; i < slice.length; i++) await poll.react(emojis[i]);
        return;
      }

      // !userinfo
      if (content.toLowerCase().startsWith(`${pfx}userinfo`)) {
        const target = message.mentions.users.first() || message.author;
        const member = message.guild?.members.cache.get(target.id);
        const embed  = new EmbedBuilder()
          .setTitle(`👤 ${target.username}`).setColor(0x00FFFF)
          .setThumbnail(target.displayAvatarURL({ size: 256 }))
          .addFields(
            { name: 'Username',       value: target.tag,                                 inline: true },
            { name: 'ID',             value: target.id,                                  inline: true },
            { name: 'Account Created',value: target.createdAt.toDateString(),            inline: true },
            { name: 'Joined Server',  value: member?.joinedAt?.toDateString() || 'N/A', inline: true },
          );
        return message.reply({ embeds: [embed] });
      }

      // !serverinfo
      if (content === `${pfx}serverinfo`) {
        const g = message.guild; if (!g) return;
        const embed = new EmbedBuilder()
          .setTitle(`🏙️ ${g.name}`).setColor(0x00FFFF)
          .setThumbnail(g.iconURL())
          .addFields(
            { name: 'Members',  value: String(g.memberCount),          inline: true },
            { name: 'Channels', value: String(g.channels.cache.size),  inline: true },
            { name: 'Roles',    value: String(g.roles.cache.size),     inline: true },
            { name: 'Created',  value: g.createdAt.toDateString(),     inline: true },
          );
        return message.reply({ embeds: [embed] });
      }

      // !avatar
      if (content.toLowerCase().startsWith(`${pfx}avatar`)) {
        const target = message.mentions.users.first() || message.author;
        const embed  = new EmbedBuilder()
          .setTitle(`🖼️ ${target.username}'s Avatar`).setColor(0x00FFFF)
          .setImage(target.displayAvatarURL({ size: 512 }));
        return message.reply({ embeds: [embed] });
      }

      // !gstart
      if (content.toLowerCase().startsWith(`${pfx}gstart `)) {
        const parts = content.split(/\s+/);
        if (parts.length < 4) return message.reply(`❌ Usage: \`${pfx}gstart <minutes> <winners> <prize>\``);
        const mins = parseInt(parts[1]), winners = parseInt(parts[2]);
        const prize = parts.slice(3).join(' ');
        if (isNaN(mins) || isNaN(winners)) return message.reply('❌ minutes and winners must be numbers.');

        const endsAt = new Date(Date.now() + mins * 60000);
        const embed  = new EmbedBuilder()
          .setTitle('🎉 GIVEAWAY').setColor(0xFFD700)
          .setDescription(`**Prize:** ${prize}\n**Winners:** ${winners}\n**Ends in:** ${mins} min(s)\n\nReact with 🎉 to enter!`)
          .setFooter({ text: `Hosted by ${message.author.displayName} · Ends ${endsAt.toUTCString()}` });

        const gwMsg = await message.channel.send({ embeds: [embed] });
        await gwMsg.react('🎉');
        giveaways.set(String(gwMsg.id), {
          prize, winners, host: message.author.id,
          channelId: message.channel.id, endsAt, entries: new Set(),
        });
        setTimeout(() => endGiveaway(gwMsg.id), mins * 60000);
        try { await message.delete(); } catch (_) {}
        return;
      }

      // !gend
      if (content.toLowerCase().startsWith(`${pfx}gend `)) {
        await endGiveaway(content.split(/\s+/)[1]);
        return message.reply('✅ Giveaway ended.');
      }

      // !greroll
      if (content.toLowerCase().startsWith(`${pfx}greroll `)) {
        const gw      = giveaways.get(String(content.split(/\s+/)[1]));
        const entries = gw ? [...gw.entries] : [];
        if (!entries.length) return message.reply('❌ No entries found.');
        return message.reply(`🎊 New winner: <@${entries[Math.floor(Math.random() * entries.length)]}>!`);
      }

      // Auto-reply
      if (config.autoReplyEnabled === 'true') {
        const lower   = content.toLowerCase();
        const replies = parseAutoReplies();
        for (const [trigger, resp] of Object.entries(replies)) {
          if (lower.includes(trigger)) { await message.reply(resp); break; }
        }
      }
    });

    client.login(token);
    return true;
  } catch (e) {
    console.error('❌ Bot start error:', e.message);
    config.botStatus = 'error';
    return false;
  }
}

function stopBot() {
  if (client) {
    client.destroy(); client = null;
    config.botStatus = 'offline'; saveConfig();
    console.log('🛑 Bot stopped');
  }
}

// ─────────────────────────── Web routes ──────────────────────────
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'panel.html')));

app.get('/api/auth/check',  (req, res) => res.json({ isAdmin: !!req.session.isAdmin }));
app.post('/api/auth/login', (req, res) => {
  if (req.body.password === config.adminPassword) {
    req.session.isAdmin = true; return res.json({ success: true });
  }
  res.json({ success: false });
});
app.post('/api/auth/logout', (req, res) => { req.session.destroy(); res.json({ success: true }); });
app.post('/api/auth/change-password', (req, res) => {
  if (!req.session.isAdmin) return res.status(403).json({ success: false });
  const pw = req.body.newPassword || '';
  if (pw.length < 6) return res.json({ success: false });
  config.adminPassword = pw; saveConfig(); req.session.destroy();
  res.json({ success: true });
});

app.get('/api/config',  (req, res) => res.json(config));
app.post('/api/config', (req, res) => {
  if (!req.session.isAdmin) return res.status(403).json({ success: false });
  ['discordToken','commandPrefix','welcomeEnabled','welcomeChannel',
   'welcomeMessage','autoReplyEnabled','autoReplies','giveawayChannel']
    .forEach(k => { if (req.body[k] !== undefined) config[k] = String(req.body[k]); });
  saveConfig(); res.json({ success: true });
});

app.post('/api/bot/start', (req, res) => {
  if (!req.session.isAdmin) return res.status(403).json({ success: false });
  const ok = startBot();
  res.json({ success: ok, message: ok ? '' : 'Configure Discord Token first' });
});
app.post('/api/bot/stop', (req, res) => {
  if (!req.session.isAdmin) return res.status(403).json({ success: false });
  stopBot(); res.json({ success: true });
});

app.get('/api/giveaways', (req, res) => {
  res.json([...giveaways.entries()].map(([id, gw]) => ({
    id, prize: gw.prize, winners: gw.winners,
    entries: gw.entries.size, endsAt: gw.endsAt.toISOString(),
  })));
});

// ─────────────────────────── Startup ─────────────────────────────
app.listen(PORT, '0.0.0.0', async () => {
  console.log('🔍 Fetching public IP...');
  const ip = await getPublicIP() || 'localhost';
  console.log(`✅ IP: ${ip}`);
  console.log('');
  console.log('╔══════════════════════════════════════════════════════╗');
  console.log('║         ⚡ CyberBot Multi-Function Panel Started      ║');
  console.log('╚══════════════════════════════════════════════════════╝');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`   Admin password : ${config.adminPassword}`);
  console.log(`   Panel URL      : http://${ip}:${PORT}`);
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('⚡ Features: Welcome · Giveaway · Poll · Fun · Auto-Reply');
  console.log('');

  if ((config.discordToken || '').trim().length > 50 && config.botStatus === 'online') {
    console.log('🚀 Auto-starting bot...'); startBot();
  }
});
