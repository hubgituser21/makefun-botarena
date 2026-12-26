import { exampleBot } from './bot-interface.js';
import { builtInBots, findBuiltInBot } from './built-in-bots.js';
import { runInWorker, runTask } from './bot-worker.js';
import { exportDuelLog, importDuelLog } from './duel-log-json.js';
import { playRoundRobin } from './round-robin.js';
import { botName, logo, screens } from './screens.js';

const tabs = [['arena', 'Arena'], ['replay', 'Replay'], ['leaderboard', 'Leaderboard'], ['versions', 'Versions'], ['developer', 'Developer']];
const lastStep = 60;
const stored = readStored();
const state = {
  view: 'arena',
  step: 0, // how many orders have been opened
  sealed: true, // whether the next order lies on the table, still sealed
  playing: false,
  justOpened: false,
  log: null,
  sources: stored.sources,
  draft: stored.draft,
  tryRival: 'taktik-v1',
  notice: { kind: '', text: '' },
  leagueSeeds: { from: 1, count: 20 },
  versions: { X: 'taktik-v1', Y: 'taktik-v2', rivals: ['konter', 'kolibri', 'geduld'], from: 1, count: 20 },
};
let playTimer = 0;
let latestRun = 0;

// ---- running duels ----

const seedsFrom = ({ from, count }) => Array.from({ length: count }, (_, i) => from + i);

function run(task, ids, sources = state.sources) {
  const custom = Object.fromEntries(ids.filter((id) => sources[id]).map((id) => [id, sources[id]]));
  return Object.keys(custom).length === 0 ? runTask(task, findBuiltInBot) : runInWorker(task, custom);
}

/** Play a duel and open it. Built-in bots answer at once; custom bots answer from the worker. */
async function openDuel({ botA = state.log.botA, botB = state.log.botB, seed = state.log.seed, step = 0, view = state.view }) {
  pause();
  const known = (id, fallback) => (findBuiltInBot(id) || state.sources[id] ? id : fallback);
  const task = { kind: 'duel', seed, botA: known(botA, 'taktik-v2'), botB: known(botB, 'geduld') };
  const outcome = run(task, [task.botA, task.botB]);
  if (outcome instanceof Promise) {
    const ticket = ++latestRun;
    try {
      const log = await outcome;
      if (ticket === latestRun) showLog(log, step, view);
    } catch (error) {
      if (ticket === latestRun) show('developer', { notice: { kind: 'bad', text: error.message } });
    }
  } else {
    latestRun++;
    showLog(outcome, step, view);
  }
}

/** Opens a log only after writing it out, reading it back and refereeing every bid again. */
function openLog(log) {
  state.replayCheck = importDuelLog(exportDuelLog(log), findBuiltInBot).check;
  state.log = log;
}

function showLog(log, step, view) {
  openLog(log);
  show(view, { step, sealed: step === 0, justOpened: false });
}

async function openComparison(changes = {}) {
  const setup = { ...state.versions, ...changes };
  const ids = [setup.X, setup.Y, ...setup.rivals];
  const task = { kind: 'compare', botX: setup.X, botY: setup.Y, rivals: setup.rivals, seeds: seedsFrom(setup) };
  try {
    const comparison = await run(task, ids);
    Object.assign(state, { versions: setup, comparison });
    if (state.view === 'versions') render();
  } catch (error) {
    show('developer', { notice: { kind: 'bad', text: error.message } });
  }
}

function show(view, changes = {}) {
  if (view !== 'arena' && view !== 'replay') pause();
  Object.assign(state, changes, { view });
  if (view === 'leaderboard') state.league = playRoundRobin(builtInBots, seedsFrom(state.leagueSeeds));
  if (view === 'versions' && !state.comparison) {
    openComparison();
    if (!state.comparison) return;
  }
  render();
}

// ---- stepping ----

function goTo(step) {
  const next = Math.max(0, Math.min(lastStep, step));
  Object.assign(state, { step: next, sealed: next === 0, justOpened: next === state.step + 1 || (next === state.step && state.sealed) });
  render();
  state.justOpened = false;
}

function togglePlay() {
  if (state.playing) {
    pause();
    render();
    return;
  }
  if (state.step >= lastStep) Object.assign(state, { step: 0, sealed: true });
  state.playing = true;
  render();
  playTimer = setTimeout(playOn, 500);
}

/** One beat of play: lay the next order down sealed, or open the two bids together. */
function playOn() {
  if (state.view === 'arena' && !state.sealed) {
    state.sealed = true;
    render();
    playTimer = setTimeout(playOn, 450);
    return;
  }
  goTo(state.step + 1);
  if (state.step >= lastStep) {
    state.playing = false;
    render();
  } else playTimer = setTimeout(playOn, state.view === 'arena' ? 1300 : 900);
}

function pause() {
  clearTimeout(playTimer);
  state.playing = false;
  if (state.step > 0) state.sealed = false;
}

function nextLoss(side) {
  const { rounds } = state.log;
  for (let i = 1; i <= rounds.length; i++) {
    const at = (state.step - 1 + i) % rounds.length;
    if (rounds[at].winner && rounds[at].winner !== side) return goTo(at + 1);
  }
}

// ---- developer screen ----

function notify(kind, text) {
  state.notice = { kind, text };
  render();
}

async function tryBot(slot) {
  const sources = { ...state.sources, [slot]: state.draft };
  notify('', 'Running…');
  try {
    const log = await run({ kind: 'duel', seed: state.log.seed, botA: slot, botB: state.tryRival }, [slot, state.tryRival], sources);
    const invalid = log.rounds.filter((r) => r.A.status !== 'valid' && r.A.status !== 'pass');
    const { A, B } = log.score;
    state.sources = sources;
    openLog(log);
    Object.assign(state, { step: 1, sealed: false, comparison: null });
    if (slot !== 'my-bot' && state.versions.rivals.concat(state.versions.X, state.versions.Y).every((id) => id !== slot)) {
      state.versions = { ...state.versions, [slot === 'my-bot-v1' ? 'X' : 'Y']: slot };
    }
    store();
    const result = { A: 'won', B: 'lost', draw: 'drew' }[log.result];
    notify(invalid.length ? 'bad' : 'good', `${botName(slot)} ${result} ${A} to ${B} against ${botName(state.tryRival)} on seed ${log.seed}. ${invalid.length ? `${invalid.length} invalid bids; the first in game ${invalid[0].game}, order ${invalid[0].order} (${invalid[0].A.note || invalid[0].A.status}). ` : ''}Open Replay to see why.`);
  } catch (error) {
    notify('bad', error.message);
  }
}

function downloadLog() {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([exportDuelLog(state.log)], { type: 'application/json' }));
  link.download = `botarena-seed-${state.log.seed}-${state.log.hash}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function importText(text) {
  try {
    const { log, check } = importDuelLog(text, findBuiltInBot);
    pause();
    latestRun++;
    state.notice = { kind: 'good', text: `Imported seed ${log.seed}, hash ${log.hash}. ${check}` };
    showLog(log, 1, state.view === 'developer' ? 'developer' : 'replay');
  } catch (error) {
    show('developer', { notice: { kind: 'bad', text: error.message } });
  }
}

function chooseFile() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.onchange = async () => { if (input.files[0]) importText(await input.files[0].text()); };
  input.click();
}

// ---- input ----

const actions = {
  tab: ({ view }) => show(view),
  first: () => { pause(); goTo(state.view === 'replay' ? 1 : 0); },
  back: () => { pause(); goTo(Math.max(state.view === 'replay' ? 1 : 0, state.step - 1)); },
  play: togglePlay,
  next: () => { pause(); goTo(state.step + 1); },
  last: () => { pause(); goTo(lastStep); },
  goto: ({ step }) => { pause(); goTo(Number(step)); },
  'next-loss': ({ side }) => { pause(); nextLoss(side); },
  'next-seed': () => openDuel({ seed: state.log.seed + 1 }),
  'open-duel': ({ a, b, seed }) => openDuel({ botA: a, botB: b, seed: Number(seed), step: 1, view: 'replay' }),
  'open-change': ({ bot, rival, seed, step }) => openDuel({ botA: bot, botB: rival, seed: Number(seed), step: Number(step), view: 'replay' }),
  export: downloadLog,
  import: chooseFile,
  'import-pasted': () => importText(document.getElementById('pasted').value),
  'try-bot': () => tryBot('my-bot'),
  'save-bot': ({ slot }) => tryBot(slot),
  'reset-bot': () => { state.draft = exampleBot; notify('', ''); },
};

const stepNow = () => (state.view === 'replay' ? 1 : 0);
const wholeNumber = (text, max = 999999) => Math.min(max, Math.max(1, Math.round(Number(text)) || 1));
const changes = {
  botA: (botA) => openDuel({ botA, step: stepNow() }),
  botB: (botB) => openDuel({ botB, step: stepNow() }),
  seed: (text) => openDuel({ seed: wholeNumber(text), step: stepNow() }),
  leagueFrom: (text) => { state.leagueSeeds.from = wholeNumber(text); show('leaderboard'); },
  leagueCount: (text) => { state.leagueSeeds.count = wholeNumber(text, 100); show('leaderboard'); },
  versionX: (X) => openComparison({ X }),
  versionY: (Y) => openComparison({ Y }),
  versionsFrom: (text) => openComparison({ from: wholeNumber(text) }),
  versionsTo: (text) => openComparison({ count: Math.min(50, Math.max(1, wholeNumber(text) - state.versions.from + 1)) }),
  tryRival: (id) => { state.tryRival = id; },
};
for (const i of [0, 1, 2]) {
  changes[`rival${i}`] = (id) => {
    // Keep three different rivals: choosing one already in use swaps the two.
    const rivals = [...state.versions.rivals];
    const other = rivals.indexOf(id);
    if (other >= 0) rivals[other] = rivals[i];
    rivals[i] = id;
    openComparison({ rivals });
  };
}

document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-action]');
  if (target) actions[target.dataset.action](target.dataset);
});
document.addEventListener('change', (event) => changes[event.target.id]?.(event.target.value));
document.addEventListener('input', (event) => { if (event.target.id === 'source') state.draft = event.target.value; });
document.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.altKey || event.metaKey || event.target.closest('input, select, textarea')) return;
  const tab = tabs[Number(event.key) - 1];
  const player = { ' ': 'play', ArrowLeft: 'back', ArrowRight: 'next', Home: 'first', End: 'last' }[event.key];
  if (tab) show(tab[0]);
  else if (player && (state.view === 'arena' || state.view === 'replay')) actions[player]();
  else return;
  event.preventDefault();
});

// ---- drawing ----

function render() {
  const app = document.getElementById('app');
  const { id, dataset } = document.activeElement ?? {};
  const focused = id ? `#${id}` : dataset?.action ? `[data-action="${dataset.action}"]${['step', 'view', 'side', 'slot'].filter((key) => dataset[key]).map((key) => `[data-${key}="${dataset[key]}"]`).join('')}` : null;
  const scrolled = [...app.querySelectorAll('.scroll, .changes ol')].map((box) => box.scrollTop);
  app.innerHTML = `<header><h1>${logo}BotArena</h1>
    <nav>${tabs.map(([view, text], i) => `<button data-action="tab" data-view="${view}" title="Key ${i + 1}"${state.view === view ? ' aria-current="page"' : ''}>${text}</button>`).join('')}</nav>
    <p>SAME SEED. SAME DUEL.<br>EVERY LOSS EXPLAINED.</p></header>
    <main>${screens[state.view](state)}</main>`;
  app.querySelectorAll('.scroll, .changes ol').forEach((box, i) => { box.scrollTop = scrolled[i] ?? 0; });
  if (focused) app.querySelector(focused)?.focus({ preventScroll: true });
  const { log, view, step } = state;
  history.replaceState(null, '', `?${new URLSearchParams({ view, a: log.botA, b: log.botB, seed: log.seed, step })}`);
}

function readStored() {
  try {
    const saved = JSON.parse(localStorage.getItem('botarena-my-bots')) ?? {};
    const sources = Object.fromEntries(['my-bot', 'my-bot-v1', 'my-bot-v2'].filter((id) => typeof saved.sources?.[id] === 'string').map((id) => [id, saved.sources[id]]));
    return { sources, draft: typeof saved.draft === 'string' ? saved.draft : exampleBot };
  } catch {
    return { sources: {}, draft: exampleBot };
  }
}

function store() {
  try {
    localStorage.setItem('botarena-my-bots', JSON.stringify({ sources: state.sources, draft: state.draft }));
  } catch { /* private window: bots last until the page closes */ }
}

// ---- start: the address holds the screen, bots, seed and step; ?shot= names one of the README's four ----

const shots = {
  arena: { view: 'arena', a: 'taktik-v2', b: 'kolibri', seed: 9449, step: 52 },
  replay: { view: 'replay', a: 'taktik-v2', b: 'kolibri', seed: 9449, step: 45 },
  leaderboard: { view: 'leaderboard' },
  compare: { view: 'versions' },
};
const query = new URLSearchParams(location.search);
const start = { ...shots.arena, step: 0, ...Object.fromEntries(query), ...shots[query.get('shot')] };
openLog(runTask({ kind: 'duel', seed: 1, botA: 'taktik-v2', botB: 'geduld' }, findBuiltInBot));
openDuel({
  botA: start.a,
  botB: start.b,
  seed: wholeNumber(start.seed),
  step: Math.min(lastStep, Math.max(0, Math.round(Number(start.step)) || 0)),
  view: Object.hasOwn(screens, start.view) ? start.view : 'arena',
});
