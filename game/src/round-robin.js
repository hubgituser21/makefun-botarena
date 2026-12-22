import { playDuel } from './duel-engine.js';

/** Every pair on every seed; a duel already holds both seat orders. A win is 3 league points, a draw 1. */
export function playRoundRobin(bots, seeds) {
  const rows = new Map(bots.map((bot) => [bot.id, { bot, wins: 0, draws: 0, losses: 0, leaguePoints: 0, scored: 0, duels: 0 }]));
  const pairs = [];
  bots.forEach((botA, i) => bots.slice(i + 1).forEach((botB) => {
    const pair = { botA, botB, winsA: 0, draws: 0, winsB: 0, duels: [] };
    for (const seed of seeds) {
      const { score, result, hash } = playDuel(seed, botA, botB);
      pair.duels.push({ seed, score, result, hash });
      if (result === 'A') pair.winsA++;
      else if (result === 'B') pair.winsB++;
      else pair.draws++;
      addDuel(rows.get(botA.id), score.A, result === 'draw' ? null : result === 'A');
      addDuel(rows.get(botB.id), score.B, result === 'draw' ? null : result === 'B');
    }
    pairs.push(pair);
  }));
  const table = [...rows.values()].map((row) => ({ ...row, averageScore: row.scored / row.duels }));
  table.sort((x, y) => y.leaguePoints - x.leaguePoints || y.averageScore - x.averageScore || (x.bot.id < y.bot.id ? -1 : 1));
  return { table, pairs };
}

function addDuel(row, score, won) {
  row.duels++;
  row.scored += score;
  if (won === null) row.draws++;
  else if (won) row.wins++;
  else row.losses++;
  row.leaguePoints = 3 * row.wins + row.draws;
}
