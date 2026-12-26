// Checks the duel rules with a second referee that shares no code with the engine.
//   node tools/check-rules.mjs [first seed] [last seed]
import { builtInBots, findBuiltInBot } from '../game/src/built-in-bots.js';
import { bidsThatWin, dealOrders, explainMissedWin, explainOrder, playDuel } from '../game/src/duel-engine.js';
import { exportDuelLog, importDuelLog } from '../game/src/duel-log-json.js';
import { playRoundRobin } from '../game/src/round-robin.js';
import { compareVersions } from '../game/src/version-compare.js';

const [first, last] = [Number(process.argv[2] ?? 1), Number(process.argv[3] ?? 500)];
let checks = 0;
const seen = {};
const check = (ok, what) => { checks++; if (!ok) throw new Error(what); };

/** Bots that break every rule in turn, to exercise each kind of invalid reply. */
let turn = 0;
const rowdy = {
  id: 'rowdy',
  newGame() {
    turn = 0;
    return ({ size, maxPrice }) => {
      const replies = [3 * size, maxPrice + 1, 3 * size + 0.5, maxPrice, null, '14', NaN, undefined, -0, -5, 1e300, {}, 3 * size + 1];
      const i = turn++ % (replies.length + 1);
      if (i === replies.length) throw new Error('boom');
      return replies[i];
    };
  },
};
const greedy = { id: 'greedy', bid: ({ maxPrice }) => maxPrice };

function secondReferee(log, where) {
  const orders = dealOrders(log.seed);
  check(orders.length === 30, `${where}: 30 orders`);
  for (const o of orders) {
    check(Number.isInteger(o.size) && o.size >= 1 && o.size <= 5, `${where}: size`);
    check(Number.isInteger(o.maxPrice) && o.maxPrice >= 8 && o.maxPrice <= 28, `${where}: ceiling`);
  }
  check(log.rounds.length === 60, `${where}: two games of 30`);
  const total = { A: 0, B: 0 };
  let left;
  log.rounds.forEach((r, i) => {
    if (i % 30 === 0) left = { A: 24, B: 24 };
    const o = orders[i % 30];
    const at = `${where} round ${i + 1}`;
    check(r.order === o.number && r.size === o.size && r.maxPrice === o.maxPrice, `${at}: same orders in both games`);
    check(r.game === (i < 30 ? 1 : 2) && r.seat1 === (i < 30 ? 'A' : 'B'), `${at}: seats swap`);
    const ok = (s) => Number.isInteger(r[s].bid) && r[s].bid > 3 * o.size && r[s].bid <= o.maxPrice && o.size <= left[s];
    for (const s of ['A', 'B']) {
      check(ok(s) === (r[s].status === 'valid'), `${at}: validity of ${s}`);
      seen[r[s].status] = (seen[r[s].status] ?? 0) + 1;
    }
    let winner = null;
    if (ok('A') && ok('B')) {
      winner = r.A.bid < r.B.bid ? 'A' : r.B.bid < r.A.bid ? 'B' : i < 30 ? 'A' : 'B';
      if (r.A.bid === r.B.bid) seen.tie = (seen.tie ?? 0) + 1;
    } else if (ok('A')) winner = 'A';
    else if (ok('B')) winner = 'B';
    else seen.nobody = (seen.nobody ?? 0) + 1;
    check(r.winner === winner, `${at}: winner`);
    const points = winner ? r[winner].bid - 3 * o.size : 0;
    check(r.points === points && (winner === null || points >= 1), `${at}: points`);
    if (winner) { left[winner] -= o.size; total[winner] += points; }
    for (const s of ['A', 'B']) {
      check(r[s].capacityLeft === left[s] && left[s] >= 0, `${at}: capacity`);
      check(r[s].score === total[s], `${at}: running score`);
    }
    // Try every bid a losing side could have made and compare with what the replay says it needed.
    const could = {};
    for (const s of ['A', 'B']) {
      if (winner === s) continue;
      const rival = s === 'A' ? 'B' : 'A';
      const wins = [];
      for (let bid = 0; bid <= 30; bid++) {
        const valid = bid > 3 * o.size && bid <= o.maxPrice && o.size <= left[s];
        if (valid && (winner === null || bid < r[rival].bid || (bid === r[rival].bid && r.seat1 === s))) wins.push(bid);
      }
      could[s] = wins;
      const said = bidsThatWin(r, s);
      check(wins.length === 0 ? said === null : said.low === wins[0] && said.high === wins.at(-1) && wins.length === said.high - said.low + 1, `${at}: bids that win for ${s}`);
    }
    const missed = explainMissedWin(r, 'Ann', 'Bob');
    const able = Object.keys(could).filter((s) => could[s].length);
    const kind = winner ? (able.length ? 'needed a bid of' : 'could not win') : able.length ? 'would have won with' : /^(No bid could win|Neither bot had)/.exec(missed)?.[0];
    check(kind && missed.includes(kind), `${at}: ${missed}`);
    if (able.length) check(missed.includes(could[able[0]].length === 1 ? `exactly ${could[able[0]][0]}` : `${could[able[0]][0]} to ${could[able[0]].at(-1)}`) && (winner || missed.startsWith(able.length === 2 ? 'Either bot' : able[0] === 'A' ? 'Ann' : 'Bob')), `${at}: ${missed}`);
    seen[`why: ${kind}`] = (seen[`why: ${kind}`] ?? 0) + 1;
    const why = explainOrder(r, 'Ann', 'Bob');
    if (winner) check(why.math === `${r[winner].bid} − ${3 * o.size} = +${points}` && why.text.includes(winner === 'A' ? 'Ann earns' : 'Bob earns'), `${at}: explanation`);
    else check(why.headline === 'Nobody wins', `${at}: explanation`);
  });
  check(log.score.A === total.A && log.score.B === total.B, `${where}: totals`);
  check(log.result === (total.A > total.B ? 'A' : total.B > total.A ? 'B' : 'draw'), `${where}: result`);
  seen[`duel ${log.result}`] = (seen[`duel ${log.result}`] ?? 0) + 1;
}

const refuses = (json, what) => {
  let refused = false;
  try { importDuelLog(json, findBuiltInBot); } catch { refused = true; }
  check(refused, `import must refuse ${what}`);
};

const contestants = [...builtInBots, rowdy, greedy];
let duels = 0;
for (let seed = first; seed <= last; seed++) {
  for (const a of contestants) for (const b of contestants) {
    const log = playDuel(seed, a, b);
    duels++;
    const where = `seed ${seed} ${a.id}-${b.id}`;
    secondReferee(log, where);
    check(/^[0-9a-f]{8}$/.test(log.hash), `${where}: hash form`);
    if (seed % 10 !== 0) continue;
    const text = exportDuelLog(log);
    check(exportDuelLog(playDuel(seed, a, b)) === text, `${where}: same duel twice`);
    check(exportDuelLog(importDuelLog(text, findBuiltInBot).log) === text, `${where}: export and import`);
    const mirror = playDuel(seed, b, a);
    if (a !== rowdy && b !== rowdy) check(mirror.score.A === log.score.B && mirror.score.B === log.score.A, `${where}: swapped sides mirror`);
    const edit = (change) => { const copy = JSON.parse(text); change(copy); return JSON.stringify(copy); };
    refuses(edit((l) => { l.score.A++; }), 'an edited score');
    refuses(edit((l) => { l.hash = '00000000'; }), 'an edited hash');
    refuses(edit((l) => { l.rounds[seed % 60].points++; }), 'edited points');
    refuses(edit((l) => { l.seed++; }), 'another seed');
    refuses(edit((l) => { l.rounds.pop(); }), 'a missing round');
  }
}
for (const bad of ['', '{}', '[]', 'null', '{"format":"botarena-duel-log/1"}']) refuses(bad, JSON.stringify(bad));

// The league table and the version comparison must add up to the duels they come from.
const seeds = Array.from({ length: 20 }, (_, i) => first + i);
const { table, pairs } = playRoundRobin(builtInBots, seeds);
const others = builtInBots.length - 1;
check(pairs.length === (builtInBots.length * others) / 2, 'every pair once');
const inLeague = others * seeds.length;
for (const row of table) {
  // Count the row again from duels in which this bot is always side A.
  let sum = 0;
  const count = { A: 0, draw: 0, B: 0 };
  for (const rival of builtInBots) {
    if (rival === row.bot) continue;
    const against = { A: 0, draw: 0, B: 0 };
    for (const seed of seeds) {
      const { score } = playDuel(seed, row.bot, rival);
      sum += score.A;
      against[score.A > score.B ? 'A' : score.A < score.B ? 'B' : 'draw']++;
    }
    for (const key of Object.keys(count)) count[key] += against[key];
    const pair = pairs.find((p) => [p.botA, p.botB].includes(row.bot) && [p.botA, p.botB].includes(rival));
    const [won, lost] = pair.botA === row.bot ? [pair.winsA, pair.winsB] : [pair.winsB, pair.winsA];
    check(won === against.A && pair.draws === against.draw && lost === against.B, 'record against one rival');
  }
  check(row.duels === inLeague && row.wins === count.A && row.draws === count.draw && row.losses === count.B, 'league row');
  check(row.leaguePoints === 3 * count.A + count.draw, 'league points');
  check(row.averageScore === sum / inLeague, 'average score');
}
const [v1, v2] = [findBuiltInBot('taktik-v1'), findBuiltInBot('taktik-v2')];
const rivals = ['konter', 'kolibri', 'geduld'].map(findBuiltInBot);
const compared = compareVersions(v1, v2, rivals, seeds);
let swing = 0;
for (const c of compared.changedOrders) {
  const at = (bot) => playDuel(c.seed, bot, findBuiltInBot(c.rival)).rounds[c.index];
  check(at(v1).order === c.order && at(v2).game === c.game, 'changed order points at its round');
  swing += c.swing;
}
compared.byRival.forEach((pair, i) => {
  const sum = (bot) => seeds.reduce((total, seed) => total + playDuel(seed, bot, rivals[i]).score.A, 0);
  check(pair.rival === rivals[i].id && pair.x.averageScore === sum(v1) / seeds.length && pair.y.averageScore === sum(v2) / seeds.length, 'average against one rival');
});
check(compared.y.scored - compared.x.scored === swing, 'changed orders account for the whole score difference');
check(compareVersions(v1, v1, rivals, seeds).changedOrders.length === 0, 'a version equals itself');

console.log(`seeds ${first}-${last}: ${duels} duels, ${checks} checks passed`, JSON.stringify(seen));
