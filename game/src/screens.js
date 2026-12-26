import { builtInBots } from './built-in-bots.js';
import { RULES, explainMissedWin, explainOrder } from './duel-engine.js';

export const screens = { arena: arenaScreen, replay: replayScreen, leaderboard: leaderboardScreen, versions: versionsScreen, developer: developerScreen };

const customNames = { 'my-bot': 'My bot', 'my-bot-v1': 'My bot v1', 'my-bot-v2': 'My bot v2' };
export const botName = (id) => builtInBots.find((bot) => bot.id === id)?.name ?? customNames[id] ?? id;

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const signed = (n, digits = 0) => `${n < 0 ? '−' : '+'}${Math.abs(n).toFixed(digits)}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ---- shared parts ----

/** Two sealed envelopes, one for each bot. */
export const logo = '<svg viewBox="0 0 50 34" aria-hidden="true"><g class="sideB"><path class="back" d="M16 2h32v22H16z"/><path d="M16 2l16 12L48 2"/></g><g class="sideA"><path class="back" d="M2 10h32v22H2z"/><path d="M2 10l16 12 16-12"/></g></svg>';

function botSelect(id, value, state, label) {
  const ids = [...builtInBots.map((bot) => bot.id), ...Object.keys(state.sources)];
  if (!ids.includes(value)) ids.push(value);
  const options = ids.map((botId) => `<option value="${escapeHtml(botId)}"${botId === value ? ' selected' : ''}>${escapeHtml(botName(botId))}</option>`);
  return `<select id="${id}" aria-label="${label}">${options.join('')}</select>`;
}

const numberInput = (id, value, label, max = 999999) =>
  `<input id="${id}" type="number" inputmode="numeric" min="1" max="${max}" value="${value}" aria-label="${label}">`;

/** What is on the table: the order at `index`, sealed or open, with capacity and score at that moment. */
function tableAt(log, index, open) {
  const round = log.rounds[index];
  const previous = log.rounds[index - 1];
  const side = (s) => ({
    capacityLeft: open ? round[s].capacityLeft : index % RULES.orders === 0 ? RULES.capacity : previous[s].capacityLeft,
    score: open ? round[s].score : previous?.[s].score ?? 0,
    seat: round.seat1 === s ? 1 : 2,
  });
  return { round, A: side('A'), B: side('B') };
}

function playerControls(state) {
  const button = (action, text, title, className = '') => `<button data-action="${action}" class="${className}" title="${title}">${text}</button>`;
  return `<div class="controls">
    ${button('first', 'Start', 'Home')}
    ${button('back', '◀ Back', 'Left arrow')}
    ${button('play', state.playing ? 'Pause' : 'Play', 'Space', 'primary')}
    ${button('next', 'Next ▶', 'Right arrow')}
    ${button('last', 'End', 'End')}
  </div>`;
}

function orderStrip(log, index, open) {
  const cells = log.rounds.map((round, at) => {
    const done = at < index || (at === index && open);
    const winner = done ? round.winner ?? 'nobody' : 'ahead';
    const text = done ? (round.winner ? round.points : '–') : '';
    const title = `Game ${round.game}, order ${round.order}${done ? `: ${round.winner ? `${botName(round.winner === 'A' ? log.botA : log.botB)} +${text}` : 'nobody'}` : ''}`;
    return `<button class="cell ${winner}${at === index ? ' current' : ''}" data-action="goto" data-step="${at + 1}" title="${escapeHtml(title)}">${text}</button>`;
  });
  return `<div class="strip">${cells.join('')}</div>`;
}

/** Who leads after each order: red bars up for bot A, blue bars down for bot B, one above each order's cell. */
function leadChart(log, index, open) {
  const leads = log.rounds.map((round) => round.A.score - round.B.score);
  const top = Math.max(5, ...leads); // the chart keeps one scale for the whole duel
  const bottom = Math.max(5, ...leads.map((lead) => -lead));
  const shown = open ? index + 1 : index;
  const bars = leads.slice(0, shown).map((lead, i) => {
    return lead === 0 ? '' : `<rect x="${i + 0.05}" width="0.9" y="${Math.min(0, -lead)}" height="${Math.abs(lead)}" class="side${lead > 0 ? 'A' : 'B'}"></rect>`;
  });
  const now = shown ? leads[shown - 1] : 0;
  const leader = now === 0 ? 'level' : botName(now > 0 ? log.botA : log.botB);
  const { game } = log.rounds[index];
  const heading = (n, text) => `<span class="${game === n ? 'now' : ''}"><b>Game ${n}</b> ${text}</span>`;
  return `<section class="timeline label">
    <div class="lead side${now === 0 ? '' : now > 0 ? 'A' : 'B'}"><span>${now === 0 ? 'Scores' : 'Lead'}</span><b>${now === 0 ? 'level' : `+${Math.abs(now)}`}</b></div>
    <div class="games">${heading(1, '30 orders')}${heading(2, 'same orders, seats swapped')}</div>
    <svg viewBox="0 ${-top} 60 ${top + bottom}" preserveAspectRatio="none" role="img" aria-label="Lead after ${shown} of 60 orders: ${escapeHtml(leader)}${now === 0 ? '' : ` by ${Math.abs(now)}`}">${bars.join('')}<path d="M0 0H60"></path></svg>
    <span class="points">Points won</span>
    ${orderStrip(log, index, open)}
  </section>`;
}

const statusText = (side, round) => ({
  valid: `Valid: above ${RULES.costPerUnit * round.size}, up to ${round.maxPrice}`,
  pass: side.capacityLeft < round.size ? 'Passed: not enough capacity' : 'Passed on this order',
  'not-above-cost': `Invalid: not above cost ${RULES.costPerUnit * round.size}`,
  'above-ceiling': `Invalid: over the ceiling ${round.maxPrice}`,
  'no-capacity': 'Invalid: not enough capacity',
  'not-whole': 'Invalid: not a whole number',
  'not-a-number': 'Invalid: not a number',
  'bot-error': 'Invalid: the bot crashed',
}[side.status]);

function bidText(side) {
  if (side.status === 'pass') return 'PASS';
  if (side.bid === null) return 'ERR';
  const text = String(side.bid);
  return text.length > 5 ? `${text.slice(0, 4)}…` : text; // the reason line has the whole number
}
const bidClass = (side) => `${side.status === 'pass' ? 'passed' : side.status === 'valid' ? '' : 'invalid'}${bidText(side).length > 2 ? ' long' : ''}`;

// ---- 1. arena ----

function arenaScreen(state) {
  const { log } = state;
  const open = !state.sealed && state.step > 0;
  const index = open ? state.step - 1 : state.step;
  const table = tableAt(log, index, open);
  const { round } = table;
  const names = [botName(log.botA), botName(log.botB)];
  const cost = RULES.costPerUnit * round.size;
  const why = explainOrder(round, ...names);

  const player = (s) => {
    const { capacityLeft, score, seat } = table[s];
    const cells = Array.from({ length: RULES.capacity }, (_, i) => `<i class="${i < capacityLeft ? 'full' : ''}"></i>`).join('');
    return `<section class="player side${s}">
      <div class="score">${score}</div>
      <div class="who">
        ${botSelect(`bot${s}`, s === 'A' ? log.botA : log.botB, state, `Bot ${s}`)}
        <span class="seat">Seat ${seat}${seat === 1 ? ': wins ties' : ''}</span>
      </div>
      <div class="capacity"><b>${capacityLeft}</b> of ${RULES.capacity} units left<div class="cells">${cells}</div></div>
    </section>`;
  };
  const envelope = (s) => {
    const side = round[s];
    const won = open && round.winner === s;
    return `<section class="envelope side${s} ${open ? 'open' : 'sealed'}${won ? ' won' : ''}${state.justOpened ? ' opening' : ''}">
      <div class="flap"></div>
      <div class="slip">${open ? `<strong class="${bidClass(side)}">${bidText(side)}</strong>` : ''}</div>
      <div class="pocket">${botStamp(s === 'A' ? log.botA : log.botB)}<b>${escapeHtml(names[s === 'A' ? 0 : 1])}</b><span>${open ? statusText(side, round) : 'Sealed bid'}</span></div>
      ${open ? '' : '<div class="seal">?</div>'}
      ${won ? '<div class="stamp">Wins</div>' : ''}
    </section>`;
  };
  const over = open && state.step === log.rounds.length;
  const { A, B } = log.score;
  // After the last order the band speaks for the whole duel, so it takes the duel winner's colour.
  const bandColour = !open ? '' : over ? `win${log.result === 'draw' ? 'none' : log.result}` : `win${round.winner ?? 'none'}`;
  const verdict = over
    ? `<b>${log.result === 'draw' ? `Duel drawn, ${A} each` : `${escapeHtml(names[log.result === 'A' ? 0 : 1])} wins the duel ${Math.max(A, B)} to ${Math.min(A, B)}`}</b><span>Last order: ${escapeHtml(why.text)}</span>`
    : open ? `<b>${escapeHtml(why.headline)}<em>${escapeHtml(explainMissedWin(round, ...names))}</em></b><span>${escapeHtml(why.text)}</span>`
      : '<b>Both bids are sealed</b><span>They open together. The lowest valid bid wins; seat 1 wins equal bids.</span>';

  return `<div class="arena">
    <div class="setup label">
      <label>Seed ${numberInput('seed', log.seed, 'Seed')}</label>
      <button data-action="next-seed">Next seed</button>
      <span class="hash">Hash <b>${log.hash}</b> <span class="verified" title="${escapeHtml(state.replayCheck)}">✓ verified</span></span>
      <b>Game ${round.game}</b>
      ${playerControls(state)}
    </div>
    <div class="players">${player('A')}${player('B')}</div>
    <div class="table">
      ${envelope('A')}
      <section class="order label">
        <h2>Order ${round.order}<small> / ${RULES.orders}</small></h2>
        <div class="units">${'<i></i>'.repeat(round.size)}</div>
        <dl>
          <dt>Size</dt><dd>${plural(round.size, 'unit')}</dd>
          <dt>Cost</dt><dd>${round.size} × ${RULES.costPerUnit} = ${cost}</dd>
          <dt>Ceiling</dt><dd>${round.maxPrice}</dd>
        </dl>
      </section>
      ${envelope('B')}
    </div>
    <div class="verdict ${bandColour}" aria-live="polite">${verdict}</div>
    ${leadChart(log, index, open)}
  </div>`;
}

// ---- 2. replay ----

function replayScreen(state) {
  const { log } = state;
  const index = Math.max(state.step, 1) - 1;
  const round = log.rounds[index];
  const names = [botName(log.botA), botName(log.botB)];
  const why = explainOrder(round, ...names);
  const card = (s) => {
    const side = round[s];
    return `<section class="bidcard side${s}${round.winner === s ? ' won' : ''}">
      ${botStamp(s === 'A' ? log.botA : log.botB)}${botSelect(`bot${s}`, s === 'A' ? log.botA : log.botB, state, `Bot ${s}`)}
      <strong class="${bidClass(side)}">${bidText(side)}</strong>
      <span>Seat ${round.seat1 === s ? 1 : 2} · ${plural(side.capacityLeft, 'unit')} left · ${side.score} pts</span>
      ${round.winner === s ? '<em class="stamp">Wins</em>' : ''}
    </section>`;
  };
  const facts = (s) => {
    const won = log.rounds.filter((r) => r.winner === s);
    const units = won.reduce((sum, r) => sum + r.size, 0);
    const near = log.rounds.filter((r) => r.winner && r.winner !== s && r[s].status === 'valid' && r[s].bid - r[r.winner].bid <= 1).length;
    return `<tr class="side${s}"><th>${escapeHtml(names[s === 'A' ? 0 : 1])}</th><td>${log.score[s]}</td><td>${won.length}</td><td>${units} of ${2 * RULES.capacity}</td><td>${units ? (log.score[s] / units).toFixed(1) : '0.0'}</td><td>${near}</td></tr>`;
  };
  const rows = log.rounds.map((r, i) => `<tr class="${i === index ? 'current' : ''} win${r.winner ?? 'none'}" data-action="goto" data-step="${i + 1}">
      <td>${r.game}</td><td><button data-action="goto" data-step="${i + 1}">${r.order}</button></td><td>${r.size}</td><td>${r.maxPrice}</td><td>${bidText(r.A)}</td><td>${bidText(r.B)}</td>
      <td>${escapeHtml(explainOrder(r, ...names).text)}</td><td>${r.A.score} : ${r.B.score}</td></tr>`).join('');

  return `<div class="replay">
    <div class="plates label">
      <label>Seed ${numberInput('seed', log.seed, 'Seed')}</label>
      <span class="final">Final <b class="sideA">${log.score.A}</b>:<b class="sideB">${log.score.B}</b></span>
      <span class="hash">Hash <b>${log.hash}</b></span>
      <span class="verified" title="${escapeHtml(state.replayCheck)}">✓ verified</span>
    </div>
    <h2 class="which"><b>Order ${round.order}/30</b> Game ${round.game} <span>${plural(round.size, 'unit')}, max ${round.maxPrice}</span></h2>
    <div class="bids">${card('A')}${card('B')}</div>
    <div class="reason win${round.winner ?? 'none'}" aria-live="polite">
      <b>${escapeHtml(why.headline)}</b><strong>${why.math}</strong>
      <p class="needed">${escapeHtml(explainMissedWin(round, ...names))}</p>
      <p>${escapeHtml(why.text)}</p>
    </div>
    ${orderStrip(log, index, true)}
    <div class="foot">${playerControls(state)}
      <div class="controls"><button data-action="next-loss" data-side="A">Next loss: ${escapeHtml(names[0])}</button><button data-action="next-loss" data-side="B">Next loss: ${escapeHtml(names[1])}</button></div></div>
    <section class="label more">
      <h3>How the duel was decided: ${log.result === 'draw' ? `a draw, ${log.score.A} each` : `${escapeHtml(names[log.result === 'A' ? 0 : 1])} won ${Math.max(log.score.A, log.score.B)} to ${Math.min(log.score.A, log.score.B)}`}</h3>
      <table><thead><tr><th>Bot</th><th>Points</th><th>Orders won</th><th>Units sold</th><th>Points per unit</th><th>Lost by 1 or on a tie</th></tr></thead><tbody>${facts('A')}${facts('B')}</tbody></table>
      <h3>All 60 bids</h3>
      <div class="scroll"><table class="log"><thead><tr><th>Game</th><th>Order</th><th>Size</th><th>Max</th><th>${escapeHtml(names[0])}</th><th>${escapeHtml(names[1])}</th><th>Reason</th><th>Score</th></tr></thead><tbody>${rows}</tbody></table></div>
    </section>
  </div>`;
}

// ---- 3. leaderboard ----

function leaderboardScreen(state) {
  const { table, pairs } = state.league;
  const { from, count } = state.leagueSeeds;
  const bots = table.map((row) => row.bot);
  /** The row bot's record against the bot ranked at the head of the column. */
  const versus = (bot, rival) => {
    if (bot === rival) return '<td class="self"></td>';
    const pair = pairs.find((p) => (p.botA === bot && p.botB === rival) || (p.botA === rival && p.botB === bot));
    const [won, lost] = pair.botA === bot ? [pair.winsA, pair.winsB] : [pair.winsB, pair.winsA];
    const record = `${escapeHtml(bot.name)} against ${escapeHtml(rival.name)}: ${plural(won, 'win')}, ${plural(pair.draws, 'draw')}, ${lost} lost`;
    return `<td class="${won > lost ? 'ahead' : won < lost ? 'behind' : 'even'}"><button data-action="open-duel" data-a="${bot.id}" data-b="${rival.id}" data-seed="${from}" title="${record}. Open their duel on seed ${from}">${won}</button></td>`;
  };
  const rows = table.map((row, i) => `<tr${i === 0 ? ' class="leader"' : ''}><td>${i + 1}</td><td class="mark">${botStamp(row.bot.id)}</td><th title="${escapeHtml(row.bot.style)}">${escapeHtml(row.bot.name)}</th>
    <td>${row.wins}</td><td>${row.draws}</td><td>${row.losses}</td><td class="points">${row.leaguePoints}</td><td>${row.averageScore.toFixed(1)}</td>${bots.map((rival) => versus(row.bot, rival)).join('')}</tr>`).join('');
  return `<div class="league">
    <div class="titlebar"><h2>Round-robin</h2>
      <p>${plural(pairs.length * count, 'duel')}, both seats. Win 3, draw 1.</p>
      <label>First seed ${numberInput('leagueFrom', from, 'First seed')}</label><label>Seeds ${numberInput('leagueCount', count, 'Number of seeds', 100)}</label></div>
    <div class="wide"><table class="label standings"><thead><tr><th></th><th></th><th>Bot</th><th>W</th><th>D</th><th>L</th><th>Pts</th><th>Avg</th>${bots.map((bot, i) => `<th title="Against ${escapeHtml(bot.name)}"><small>v</small>${i + 1}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>
    <p class="key">Right: wins out of ${count} against each rank. <i class="ahead"></i> won more <i class="even"></i> even <i class="behind"></i> lost more. Click one to replay it.</p>
    <section class="label more"><h3>How they play</h3><dl class="styles">${bots.map((bot) => `<dt>${botStamp(bot.id)}${escapeHtml(bot.name)}</dt><dd>${escapeHtml(bot.style)}</dd>`).join('')}</dl></section>
  </div>`;
}

// ---- 4. version comparison ----

function versionsScreen(state) {
  const { x, y, difference, changedOrders, byRival } = state.comparison;
  const setup = state.versions;
  const versionRow = (key, record) => `<tr class="version ${key}"><th>${botStamp(setup[key])}${botSelect(`version${key}`, setup[key], state, `Version ${key}`)}</th>
      <td class="average">${record.averageScore.toFixed(1)}</td>${byRival.map((pair) => `<td>${pair[key.toLowerCase()].averageScore.toFixed(1)}</td>`).join('')}
      <td>${record.wins}-${record.draws}-${record.losses}</td></tr>`;
  const moreWins = y.wins - x.wins;

  /** The same order under both versions; each result opens that version's duel at that order. */
  const changeRow = (c) => {
    const result = (id, { outcome, points }) => `<button data-action="open-change" data-bot="${escapeHtml(id)}" data-rival="${c.rival}" data-seed="${c.seed}" data-step="${c.index + 1}" title="Replay this order with ${escapeHtml(botName(id))}">${outcome === 'won' ? `<b>won ${points}</b>` : outcome === 'lost' ? 'lost' : 'nobody'}</button>`;
    return `<li title="Game ${c.game}, order ${c.order} against ${escapeHtml(botName(c.rival))} on seed ${c.seed}"><span>${escapeHtml(botName(c.rival))}, seed ${c.seed}, G${c.game} #${c.order}</span><div>${result(setup.X, c.before)} → ${result(setup.Y, c.after)}</div></li>`;
  };
  const changeList = (title, direction) => {
    const list = changedOrders.filter((c) => c.swing * direction > 0).sort((p, q) => direction * (q.swing - p.swing));
    const total = list.reduce((sum, c) => sum + c.swing, 0);
    return `<section class="label changes"><h3>${list.length} ${title} <small>${signed(total)} pts</small></h3><ol>${list.map(changeRow).join('') || '<li>No order.</li>'}</ol></section>`;
  };
  return `<div class="versions">
    <div class="titlebar"><h2>Same rivals, same seeds</h2>
      <p>${changedOrders.length} of ${x.duels * 60} orders changed</p>
      <label>Seeds ${numberInput('versionsFrom', setup.from, 'First seed')}</label><label>to ${numberInput('versionsTo', setup.from + setup.count - 1, 'Last seed')}</label></div>
    <div class="wide"><table class="label versus">
      <thead><tr><th>Points per duel</th><th>Average</th>${setup.rivals.map((id, i) => `<th>v ${botSelect(`rival${i}`, id, state, `Rival ${i + 1}`)}</th>`).join('')}<th>W-D-L</th></tr></thead>
      <tbody>${versionRow('X', x)}${versionRow('Y', y)}
      <tr class="delta"><th>Change</th><td class="average">${signed(difference, 1)}</td>${byRival.map((pair) => `<td>${signed(pair.y.averageScore - pair.x.averageScore, 1)}</td>`).join('')}<td>${signed(moreWins)} ${Math.abs(moreWins) === 1 ? 'win' : 'wins'}</td></tr></tbody></table></div>
    <div class="split">
      ${changeList('up', 1)}${changeList('down', -1)}
      <section class="yourbot"><h3>Your bot</h3>
        <pre>bid({ size, maxPrice,
  capacityLeft })
  → 14 or null</pre>
        <div><button data-action="export" title="Download the duel now open in Replay: seed ${state.log.seed}">Export JSON</button><button data-action="import" title="Open a duel log and replay it">Import JSON</button></div></section>
    </div>
  </div>`;
}

// ---- 5. developer ----

function developerScreen(state) {
  const { log, notice } = state;
  return `<div class="developer">
    <section class="label editor">
      <h2>A bot is one function</h2>
      <p><code>bid(visibleState, random)</code> returns a whole number, or <code>null</code> to pass.</p>
      <textarea id="source" spellcheck="false" aria-label="Bot source">${escapeHtml(state.draft)}</textarea>
      <div class="controls">
        <button class="primary" data-action="try-bot">Run duel</button>
        <label>against ${botSelect('tryRival', state.tryRival, state, 'Rival')}</label>
        <button data-action="save-bot" data-slot="my-bot-v1">Save as v1</button>
        <button data-action="save-bot" data-slot="my-bot-v2">Save as v2</button>
        <button data-action="reset-bot">Example</button>
      </div>
      <p class="notice ${notice.kind}" role="status">${escapeHtml(notice.text)}</p>
    </section>
    <aside>
      <section class="label"><h3>What your bot sees</h3>
        <dl class="fields"><dt>size</dt><dd>1 to 5 units; each costs 3 points</dd><dt>maxPrice</dt><dd>the ceiling, 8 to 28 points</dd><dt>capacityLeft</dt><dd>your own units left, from 24</dd><dt>ordersLeft</dt><dd>30 down to 1, this order included</dd><dt>random()</dt><dd>seeded number from 0 to 1</dd></dl>
        <p>The rival's bid stays hidden. A crash or a bad value counts as an invalid bid and the duel goes on.</p></section>
      <section class="label"><h3>Duel log as JSON</h3>
        <p>Open now: ${escapeHtml(botName(log.botA))} and ${escapeHtml(botName(log.botB))}, seed ${log.seed}, hash <b>${log.hash}</b></p>
        <div class="controls"><button class="primary" data-action="export">Export JSON</button><button class="primary" data-action="import">Import JSON</button></div>
        <textarea id="pasted" spellcheck="false" placeholder="Or paste a duel log here" aria-label="Paste a duel log"></textarea>
        <button data-action="import-pasted">Import pasted log</button>
        <p>Import referees every bid again and compares the hash.</p></section>
    </aside>
  </div>`;
}

// ---- postage stamps ----

/** Every bot posts its bids under its own postage stamp. Drawn on a 24 by 24 grid: `ink` fills, `cut` cuts back out. */
const drawings = {
  sprint: '<path class="ink" d="M8 3h7l7 9-7 9H8l7-9z"/><path class="line" d="M3 7h5M1 12h8M3 17h5"/>',
  marge: '<path class="ink" d="M6 3h12l5 7-11 12L1 10z"/><path class="cut" d="M1 10h22M8 10l4 12 4-12-4-7z"/>',
  'taktik-v1': rook(1),
  'taktik-v2': rook(2),
  'zufall-fix': `<rect class="ink" x="2" y="2" width="20" height="20" rx="4"/>${[[7, 7], [17, 7], [12, 12], [7, 17], [17, 17]].map(([x, y]) => `<circle class="hole" cx="${x}" cy="${y}" r="2.2"/>`).join('')}`,
  kolibri: '<path class="line thin" d="M0 8.5 9 9"/><path class="ink" d="M7 9c1-4 6-4 7-1 1 5 4 8 9 14-8-1-14-4-15-10z"/><path class="ink" d="M13 9c0-5 4-8 10-8 0 6-2 10-7 11z"/><circle class="hole" cx="10.3" cy="8.4" r="1"/>',
  geduld: '<path class="ink" d="M4 1h16v4H4zM4 19h16v4H4zM6 5h12c0 4-3 5-4 7 1 2 4 3 4 7H6c0-4 3-5 4-7-1-2-4-3-4-7z"/><path class="cut" d="M9 8h6M9 18.5h6"/>',
  konter: '<path class="line" d="M2 2l14 14M22 2 8 16M5 13l6 6M19 13l-6 6M8 16l-5 5M16 16l5 5"/>',
  pendel: '<path class="line" d="M4 2h16"/><path class="line thin" d="M12 2 6 16M12 2l6 14"/><circle class="ink" cx="5.5" cy="17.5" r="4.8"/><circle class="ring" cx="18.5" cy="17.5" r="3.8"/>',
  kalkuel: '<path class="line" d="M2 6.5h8M6 2.5v8M14 6.5h8M3 14.5l6 6M9 14.5l-6 6M14 15h8M14 20h8"/>',
};
const ownBot = '<path class="line" d="M9 2C5 2 6 6 6 9c0 2-1 3-3 3 2 0 3 1 3 3 0 3-1 7 3 7M15 2c4 0 3 4 3 7 0 2 1 3 3 3-2 0-3 1-3 3 0 3 1 7-3 7"/>';

function botStamp(id) {
  return `<svg class="postage" viewBox="0 0 36 42" aria-hidden="true"><path class="paper" d="${perforated(36, 42)}"/><rect class="field" x="3.5" y="3.5" width="29" height="35"/><g transform="translate(6 9)">${drawings[id] ?? ownBot}</g></svg>`;
}

/** A chess rook with the version number on it. */
function rook(version) {
  return `<path class="ink" d="M3 1h4.5v3h2.5V1h4v3h2.5V1H21v7l-2 2v8l2 2v3H3v-3l2-2v-8L3 8z"/><text class="hole" x="12" y="19" text-anchor="middle">${version}</text>`;
}

/** The outline of a stamp: a half circle bitten out every 3 units along each edge. */
function perforated(width, height) {
  const bites = (length, dx, dy) => `l${dx * 0.75} ${dy * 0.75}a.75 .75 0 0 0 ${dx * 1.5} ${dy * 1.5}l${dx * 0.75} ${dy * 0.75}`.repeat(length / 3);
  return `M0 0${bites(width, 1, 0)}${bites(height, 0, 1)}${bites(width, -1, 0)}${bites(height, 0, -1)}z`;
}
