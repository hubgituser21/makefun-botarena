import { builtInBots } from './built-in-bots.js';
import { RULES, explainOrder } from './duel-engine.js';

export const screens = { arena: arenaScreen, replay: replayScreen, leaderboard: leaderboardScreen, versions: versionsScreen, developer: developerScreen };

const customNames = { 'my-bot': 'My bot', 'my-bot-v1': 'My bot v1', 'my-bot-v2': 'My bot v2' };
export const botName = (id) => builtInBots.find((bot) => bot.id === id)?.name ?? customNames[id] ?? id;

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const signed = (n, digits = 0) => `${n < 0 ? '−' : '+'}${Math.abs(n).toFixed(digits)}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ---- shared parts ----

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

function orderStrip(log, index, open, from, to, sign = '+') {
  const cells = log.rounds.slice(from, to).map((round, i) => {
    const at = from + i;
    const done = at < index || (at === index && open);
    const winner = done ? round.winner ?? 'nobody' : 'ahead';
    const text = done ? (round.winner ? `${sign}${round.points}` : '–') : '';
    const title = `Game ${round.game}, order ${round.order}${done ? `: ${round.winner ? `${botName(round.winner === 'A' ? log.botA : log.botB)} ${text}` : 'nobody'}` : ''}`;
    return `<button class="cell ${winner}${at === index ? ' current' : ''}" data-action="goto" data-step="${at + 1}" title="${escapeHtml(title)}"><small>${round.order}</small><b>${text}</b></button>`;
  });
  return `<div class="strip" style="--cells:${to - from}">${cells.join('')}</div>`;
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

const bidText = (side) => (side.status === 'pass' ? 'PASS' : side.bid === null ? 'ERR' : String(side.bid));
const bidClass = (side) => (side.status === 'pass' ? 'passed' : side.status === 'valid' ? '' : 'invalid');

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
      <div class="pocket"><b>${escapeHtml(names[s === 'A' ? 0 : 1])}</b><span>${open ? statusText(side, round) : 'Sealed bid'}</span></div>
      ${open ? '' : '<div class="seal">?</div>'}
      ${won ? '<div class="stamp">Wins</div>' : ''}
    </section>`;
  };
  const from = round.game === 1 ? 0 : RULES.orders;
  const over = open && state.step === log.rounds.length;
  const { A, B } = log.score;
  // After the last order the band speaks for the whole duel, so it takes the duel winner's colour.
  const bandColour = !open ? '' : over ? `win${log.result === 'draw' ? 'none' : log.result}` : `win${round.winner ?? 'none'}`;
  const verdict = over
    ? `<b>${log.result === 'draw' ? `Duel drawn, ${A} each` : `${escapeHtml(names[log.result === 'A' ? 0 : 1])} wins the duel ${Math.max(A, B)} to ${Math.min(A, B)}`}</b><span>Last order: ${escapeHtml(why.text)}</span>`
    : open ? `<b>${escapeHtml(why.headline)}</b><span>${escapeHtml(why.text)}</span>`
      : '<b>Both bids are sealed</b><span>They open together. The lowest valid bid wins; seat 1 wins equal bids.</span>';

  return `<div class="arena">
    <div class="setup label">
      <label>Seed ${numberInput('seed', log.seed, 'Seed')}</label>
      <button data-action="next-seed">Next seed</button>
      <span class="hash">Log hash <b>${log.hash}</b></span>
      <span class="phase">Game ${round.game} of 2 <em>${round.game === 1 ? 'seats swap in game 2' : 'seats swapped'}</em></span>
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
    ${orderStrip(log, index, open, from, from + RULES.orders)}
    <div class="foot">${playerControls(state)}
      <p>Lowest valid bid wins and earns bid − cost. Seat 1 wins equal bids.</p></div>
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
      ${botSelect(`bot${s}`, s === 'A' ? log.botA : log.botB, state, `Bot ${s}`)}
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
    </div>
    <h2 class="which"><b>Order ${round.order}/30</b> Game ${round.game} <span>${plural(round.size, 'unit')}, max ${round.maxPrice}</span></h2>
    <div class="bids">${card('A')}${card('B')}</div>
    <div class="reason win${round.winner ?? 'none'}" aria-live="polite">
      <b>${escapeHtml(why.headline)}</b><strong>${why.math}</strong>
    </div>
    ${orderStrip(log, index, true, 0, 60, '')}
    <div class="foot">${playerControls(state)}
      <div class="controls"><button data-action="next-loss" data-side="A">Next loss: ${escapeHtml(names[0])}</button><button data-action="next-loss" data-side="B">Next loss: ${escapeHtml(names[1])}</button></div></div>
    <section class="label more">
      <h3>Why this order went this way</h3><p class="full">${escapeHtml(why.text)}</p>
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
  const rows = table.map((row, i) => `<tr${i === 0 ? ' class="leader"' : ''}><td>${i + 1}</td><th title="${escapeHtml(row.bot.style)}">${escapeHtml(row.bot.name)}</th>
    <td>${row.wins}</td><td>${row.draws}</td><td>${row.losses}</td><td class="points">${row.leaguePoints}</td><td>${row.averageScore.toFixed(1)}</td></tr>`).join('');
  const cellOf = (rowBot, columnBot) => {
    if (rowBot === columnBot) return '<td class="self"></td>';
    const pair = pairs.find((p) => (p.botA === rowBot && p.botB === columnBot) || (p.botA === columnBot && p.botB === rowBot));
    const [w, l] = pair.botA === rowBot ? [pair.winsA, pair.winsB] : [pair.winsB, pair.winsA];
    return `<td><button data-action="open-duel" data-a="${rowBot.id}" data-b="${columnBot.id}" data-seed="${from}" title="Open their duel on seed ${from}">${w}-${pair.draws}-${l}</button></td>`;
  };
  const bots = table.map((row) => row.bot);
  return `<div class="league">
    <div class="titlebar"><h2>Round-robin</h2>
      <p>Both seats. Win 3, draw 1.</p>
      <label>First seed ${numberInput('leagueFrom', from, 'First seed')}</label><label>Seeds ${numberInput('leagueCount', count, 'Number of seeds', 100)}</label></div>
    <table class="label standings"><thead><tr><th></th><th>Bot</th><th>W</th><th>D</th><th>L</th><th>Pts</th><th>Avg score</th></tr></thead><tbody>${rows}</tbody></table>
    <section class="label more"><h3>Head to head: wins, draws, losses of the bot on the left. Click a result to replay it.</h3>
      <div class="scroll"><table class="matrix"><thead><tr><th></th>${bots.map((bot) => `<th>${escapeHtml(bot.name)}</th>`).join('')}</tr></thead>
      <tbody>${bots.map((a) => `<tr><th>${escapeHtml(a.name)}</th>${bots.map((b) => cellOf(a, b)).join('')}</tr>`).join('')}</tbody></table></div>
      <h3>How they play</h3><dl class="styles">${bots.map((bot) => `<dt>${escapeHtml(bot.name)}</dt><dd>${escapeHtml(bot.style)}</dd>`).join('')}</dl></section>
  </div>`;
}

// ---- 4. version comparison ----

function versionsScreen(state) {
  const { x, y, difference, changedOrders } = state.comparison;
  const setup = state.versions;
  const card = (key, record) => `<section class="version ${key}">
      ${botSelect(`version${key}`, setup[key], state, `Version ${key}`)}
      <strong>${record.averageScore.toFixed(1)}<small>avg</small></strong>
      <span>${record.wins}W ${record.draws}D ${record.losses}L</span></section>`;
  const outcome = ({ outcome: kind, points }) => (kind === 'won' ? `<b>won ${points}</b>` : kind === 'lost' ? 'lost' : 'nobody');
  // Orders that went from lost to won, or back, come first; each group runs in seed order.
  const flipped = ({ before, after }) => Number(before.outcome !== after.outcome && before.outcome !== 'nobody' && after.outcome !== 'nobody');
  const better = changedOrders.filter((c) => c.swing > 0).length;
  const worse = changedOrders.filter((c) => c.swing < 0).length;
  const rows = [...changedOrders].sort((p, q) => flipped(q) - flipped(p)).map((c) => `<li>
      <button data-action="open-change" data-bot="${escapeHtml(setup.Y)}" data-rival="${c.rival}" data-seed="${c.seed}" data-step="${c.index + 1}" title="Replay with ${escapeHtml(botName(setup.Y))}: game ${c.game}, order ${c.order} against ${escapeHtml(botName(c.rival))}">
      <span>Seed ${c.seed}</span><span>${escapeHtml(botName(c.rival))}</span><span>G${c.game} #${c.order}</span><span>${outcome(c.before)} → ${outcome(c.after)}</span></button>
      <button class="old" data-action="open-change" data-bot="${escapeHtml(setup.X)}" data-rival="${c.rival}" data-seed="${c.seed}" data-step="${c.index + 1}" title="Replay the same order with ${escapeHtml(botName(setup.X))}">before</button></li>`).join('');
  return `<div class="versions">
    <div class="titlebar"><h2>Same rivals, same seeds</h2>
      ${setup.rivals.map((id, i) => botSelect(`rival${i}`, id, state, `Rival ${i + 1}`)).join('')}
      <label>Seeds ${numberInput('versionsFrom', setup.from, 'First seed')}</label><label>to ${numberInput('versionsTo', setup.from + setup.count - 1, 'Last seed')}</label></div>
    <div class="cards">${card('X', x)}${card('Y', y)}
      <section class="version delta label"><h3>Change</h3><strong>${signed(difference, 1)}<small>avg</small></strong><span>${signed(y.wins - x.wins)} ${Math.abs(y.wins - x.wins) === 1 ? 'win' : 'wins'}</span></section></div>
    <div class="split">
      <section class="label changes"><h3>${changedOrders.length} orders changed <small title="Of ${x.duels * 60} orders played">${better} up, ${worse} down</small></h3><ol>${rows || '<li class="none">No order changed.</li>'}</ol></section>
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
