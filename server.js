const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { Server } = require('socket.io');

// ---------- Configuration (edit the .env file, not this code) ----------
const MAX_PLAYERS = 4;
const MIN_CHOICES = 2;
const DEFAULT_CHOICES = ['Gryffindor', 'Hufflepuff', 'Ravenclaw', 'Slytherin']; // sample list, used only if CHOICES is not set

// Tiny .env reader (no extra dependency). Real environment variables win over the file.
function loadEnvFile(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { return false; }
  for (const raw of text.replace(/^﻿/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue; // blank lines and whole-line comments only
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (val.length >= 2 && /^(["']).*\1$/.test(val)) val = val.slice(1, -1);
    if (!(key in process.env)) process.env[key] = val;
  }
  return true;
}

function configError(msg) {
  console.error('\n  CONFIG ERROR: ' + msg + '\n  Fix the setting in the .env file and start again.\n');
  process.exit(1);
}

function parseChoices(raw) {
  let items;
  if (raw.startsWith('[')) { // JSON list form, handy if a name contains a comma
    try { items = JSON.parse(raw); } catch (e) { return configError('CHOICES starts with "[" but is not valid JSON (' + e.message + ').'); }
    if (!Array.isArray(items)) return configError('CHOICES must be a list.');
  } else {
    items = raw.split(',');
  }
  items = items.map((x) => String(x).trim().replace(/^(["'])(.*)\1$/, '$2').trim()).filter(Boolean);
  const seen = new Map(), dupes = new Set();
  for (const it of items) {
    const k = it.toLowerCase();
    if (seen.has(k)) dupes.add(it); else seen.set(k, it);
  }
  if (dupes.size) configError('Duplicate choices: ' + [...dupes].join(', '));
  const tooLong = items.filter((x) => x.length > 60);
  if (tooLong.length) configError('Choice names must be 60 characters or fewer: ' + tooLong[0].slice(0, 30) + '…');
  return items;
}

// RANK_SIZE = how many places each player ranks (their "top N"). Whole number, 1 or more.
// If it isn't set, every choice is ranked (RANK_SIZE = number of choices).
function parseRankSize(raw, choiceCount) {
  if (!raw) return choiceCount;
  if (!/^\d+$/.test(raw) || Number(raw) < 1) return configError(`RANK_SIZE must be a whole number of 1 or more (got "${raw}").`);
  return Number(raw);
}

const choicesFromEnvVar = !!(process.env.CHOICES || '').trim(); // set outside the file (overrides .env)
const envLoaded = loadEnvFile(path.join(__dirname, '.env'));
const rawChoices = (process.env.CHOICES || '').trim();
if (!rawChoices) console.warn(`\n  WARNING: no CHOICES found${envLoaded ? ' in .env' : ' (.env file not found)'}; using the built-in sample list.`);
const baseChoices = rawChoices ? parseChoices(rawChoices) : DEFAULT_CHOICES.slice();
if (baseChoices.length < MIN_CHOICES)
  configError(`CHOICES needs at least ${MIN_CHOICES} entries (found ${baseChoices.length}).`);
const RANK_SIZE = parseRankSize((process.env.RANK_SIZE || '').trim(), baseChoices.length);
if (RANK_SIZE > baseChoices.length)
  configError(rawChoices
    ? `CHOICES has ${baseChoices.length} entries but RANK_SIZE is ${RANK_SIZE}. Players rank their top ${RANK_SIZE}, so add more choices or lower RANK_SIZE.`
    : `RANK_SIZE is ${RANK_SIZE} but no CHOICES are set and the built-in sample list has only ${baseChoices.length}. Set CHOICES with at least ${RANK_SIZE} entries.`);
// Stored and shown to players in alphabetical order, whatever order they are listed in .env
const CHOICES = baseChoices.sort((a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' }));
const PORT = process.env.PORT || 3000;
// -----------------------------------------------------------------------

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 10 * 1024 }); // messages here are tiny; reject anything big

app.use(express.static(path.join(__dirname, 'public')));
app.get('/host', (req, res) => res.sendFile(path.join(__dirname, 'public', 'host.html')));
app.get('/sortable.js', (req, res) =>
  res.sendFile(path.join(__dirname, 'node_modules', 'sortablejs', 'Sortable.min.js'))
);

// ---------- Game state (in memory) ----------
function freshGame(players = []) {
  return {
    phase: 'lobby', // lobby | collecting | revealed
    round: 0,
    players, // [{id, name, conns, timer}] ; players[0] is admin
    submissions: Object.create(null), // playerId -> that player's top-N (array of RANK_SIZE choices)
    confirmed: Array(RANK_SIZE).fill(null), // index = rank-1
    reveal: null, // {round, orders, agreed}
    changeUsed: false, // admin may change one confirmed item per round
  };
}
let game = freshGame();

const isAdmin = (pid) => game.players.length > 0 && game.players[0].id === pid;
// A valid submission is exactly RANK_SIZE different choices, all from CHOICES.
const isValidRanking = (o) =>
  Array.isArray(o) &&
  o.length === RANK_SIZE &&
  new Set(o).size === RANK_SIZE &&
  o.every((c) => CHOICES.includes(c));

// Player names. Rules: text only, max 20 visible characters (emoji count as ONE, not two),
// no angle brackets / control / invisible / right-to-left-override characters, unique per game.
const MAX_NAME = 20;
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
const INVISIBLE = /[\u0000-\u001F\u007F-\u009F\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF<>]/g;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
function cleanName(raw) {
  if (typeof raw !== 'string') return '';
  const s = raw.slice(0, 400).replace(LONE_SURROGATE, '').replace(INVISIBLE, '').replace(/\s+/g, ' ').trim();
  const chars = segmenter ? Array.from(segmenter.segment(s), (x) => x.segment) : Array.from(s);
  let out = chars.slice(0, MAX_NAME);
  while (out.join('').length > 80) out.pop(); // also bound raw length (long emoji sequences)
  const name = out.join('').trim();
  return /[\p{L}\p{N}\p{P}\p{S}]/u.test(name) ? name : ''; // must contain something visible
}
function uniqueName(name, exceptId) {
  let n = name, i = 2;
  while (game.players.some((p) => p.id !== exceptId && p.name.toLowerCase() === n.toLowerCase()))
    n = `${name} (${i++})`;
  return n;
}

// Put `choice` at `rank`, removing it from anywhere else so values stay unique.
function setConfirmed(rank, choice) {
  game.confirmed = game.confirmed.map((v) => (v === choice ? null : v));
  game.confirmed[rank] = choice;
}

function finishRound() {
  const orders = Object.create(null); // keyed by each player's PUBLIC id (never the private token)
  game.players.forEach((p) => (orders[p.pub] = game.submissions[p.id]));
  const first = orders[game.players[0].pub];
  const agreed = [];
  for (let r = 0; r < RANK_SIZE; r++) {
    if (game.players.every((p) => orders[p.pub][r] === first[r])) agreed.push(r);
  }
  // Append (empty rank) or replace (filled rank)
  agreed.forEach((r) => setConfirmed(r, first[r]));
  game.reveal = { round: game.round, orders, agreed };
  game.changeUsed = false;
  game.phase = 'revealed';
}

function stateFor(pid) {
  const me = game.players.find((p) => p.id === pid);
  return {
    choices: CHOICES,
    rankSize: RANK_SIZE,
    maxPlayers: MAX_PLAYERS,
    phase: game.phase,
    round: game.round,
    spectator: !me,
    isAdmin: !!me && isAdmin(pid),
    players: game.players.map((p, i) => ({
      id: p.pub, // public id only. The private token (p.id) must never be sent to any browser
      name: p.name,
      connected: p.conns > 0,
      submitted: !!game.submissions[p.id],
      admin: i === 0,
      you: p.id === pid,
    })),
    confirmed: game.confirmed,
    changeUsed: game.changeUsed,
    mySubmission: game.submissions[pid] || null,
    reveal: game.phase === 'revealed'
      ? { ...game.reveal, orders: Object.fromEntries(Object.entries(game.reveal.orders)) }
      : null,
  };
}

function broadcast() {
  for (const [, s] of io.sockets.sockets) s.emit('state', stateFor(s.data.pid));
}

// ---------- Sockets ----------
io.on('connection', (socket) => {
  const err = (m) => socket.emit('err', m);
  const me = () => game.players.find((p) => p.id === socket.data.pid);

  socket.on('join', (payload) => {
    const token = payload && payload.token;
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(token)) return;
    socket.data.pid = token;
    let p = game.players.find((x) => x.id === token);
    if (p) {
      clearTimeout(p.timer);
      p.conns++;
    } else if (game.phase === 'lobby' && game.players.length < MAX_PLAYERS) {
      let name = cleanName(payload.name);
      if (!name) {
        let n = 1;
        while (game.players.some((x) => x.name === 'Player ' + n)) n++;
        name = 'Player ' + n;
      }
      game.players.push({ id: token, pub: crypto.randomBytes(6).toString('hex'), name: uniqueName(name, token), conns: 1, timer: null });
    }
    broadcast();
  });

  // Presenter screen: read-only. Receives the same public state as a spectator and holds no seat.
  socket.on('watch', () => socket.emit('state', stateFor(null)));

  socket.on('rename', (raw) => {
    const p = me();
    const name = cleanName(raw);
    if (!p || !name) return;
    p.name = uniqueName(name, p.id);
    broadcast();
  });

  socket.on('start', () => {
    if (!isAdmin(socket.data.pid) || game.phase !== 'lobby') return;
    game.phase = 'collecting';
    game.round = 1;
    game.submissions = Object.create(null);
    broadcast();
  });

  socket.on('submit', (order) => {
    if (!me() || game.phase !== 'collecting') return;
    if (!isValidRanking(order)) return err(`Pick exactly ${RANK_SIZE} different choices`);
    game.submissions[socket.data.pid] = order;
    if (game.players.every((p) => game.submissions[p.id])) finishRound();
    broadcast();
  });

  socket.on('newRound', () => {
    if (!isAdmin(socket.data.pid) || game.phase !== 'revealed') return;
    game.round++;
    game.submissions = Object.create(null);
    game.reveal = null;
    game.changeUsed = false;
    game.phase = 'collecting';
    broadcast();
  });

  // Swap two confirmed ranks (either may be empty)
  socket.on('swap', ({ a, b } = {}) => {
    if (!isAdmin(socket.data.pid) || game.phase !== 'revealed') return;
    const ok = (i) => Number.isInteger(i) && i >= 0 && i < RANK_SIZE;
    if (game.changeUsed) return err('Only one change per round');
    if (!ok(a) || !ok(b) || a === b) return err('Pick two different ranks');
    const c = game.confirmed;
    if (c[a] === c[b]) return err('Nothing to change'); // both empty
    [c[a], c[b]] = [c[b], c[a]];
    game.changeUsed = true;
    broadcast();
  });

  // Set a rank to a choice; removes that choice from any other rank
  socket.on('setRank', ({ rank, choice } = {}) => {
    if (!isAdmin(socket.data.pid) || game.phase !== 'revealed') return;
    if (!Number.isInteger(rank) || rank < 0 || rank >= RANK_SIZE) return;
    if (game.changeUsed) return err('Only one change per round');
    if (!CHOICES.includes(choice)) return err('Unknown choice');
    if (game.confirmed[rank] === choice) return err('Nothing to change');
    setConfirmed(rank, choice);
    game.changeUsed = true;
    broadcast();
  });

  // Back to lobby, keeping the same players
  socket.on('reset', () => {
    if (!isAdmin(socket.data.pid)) return;
    game = freshGame(game.players);
    broadcast();
  });

  socket.on('disconnect', () => {
    const p = me();
    if (!p) return;
    p.conns = Math.max(0, p.conns - 1);
    if (p.conns === 0 && game.phase === 'lobby') {
      // free the seat if they don't come back (e.g. page refresh) within 15s
      p.timer = setTimeout(() => {
        if (p.conns === 0 && game.phase === 'lobby') {
          game.players = game.players.filter((x) => x !== p);
          broadcast();
        }
      }, 15000);
    }
    broadcast();
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n${CHOICES.length} choices loaded${rawChoices ? (choicesFromEnvVar ? ' from the CHOICES environment variable' : ' from .env') : ' (built-in defaults)'}; each player ranks their top ${RANK_SIZE}:`);
  CHOICES.forEach((c, i) => console.log(`  ${i + 1}. ${c}`));
  console.log(`\nRank game running. Open on this PC:  http://localhost:${PORT}`);
  console.log(`Presenter / host screen:            http://localhost:${PORT}/host`);
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets))
    for (const n of nets[name])
      if (n.family === 'IPv4' && !n.internal)
        console.log(`Open on phones (same Wi-Fi):        http://${n.address}:${PORT}   [${name}]`);
  console.log('');
});
