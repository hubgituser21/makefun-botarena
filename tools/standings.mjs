// Prints the round-robin table and the version comparison: node tools/standings.mjs [seeds]
import { builtInBots, findBuiltInBot } from '../game/src/built-in-bots.js';
import { playRoundRobin } from '../game/src/round-robin.js';
import { compareVersions } from '../game/src/version-compare.js';

const count = Number(process.argv[2] ?? 20);
const seeds = Array.from({ length: count }, (_, i) => i + 1);
const { table, pairs } = playRoundRobin(builtInBots, seeds);
for (const row of table) {
  console.log(row.bot.name.padEnd(12), `W${row.wins} D${row.draws} L${row.losses}`.padEnd(18), String(row.leaguePoints).padStart(5), row.averageScore.toFixed(1));
}
for (const p of pairs) console.log(`${p.botA.name} - ${p.botB.name}: ${p.winsA}/${p.draws}/${p.winsB}`);
const c = compareVersions(findBuiltInBot('taktik-v1'), findBuiltInBot('taktik-v2'), ['konter', 'kolibri', 'geduld'].map(findBuiltInBot), seeds);
console.log('v1', c.x, 'v2', c.y, 'changed', c.changedOrders.length);
