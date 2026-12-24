import { playDuel } from './duel-engine.js';

export { compareVersions, ordersThatChanged };

/** Plays two versions against the same rivals on the same seeds. */
function compareVersions(botX, botY, rivals, seeds) {
  const x = emptyRecord();
  const y = emptyRecord();
  const changedOrders = [];
  const byRival = rivals.map((rival) => ({ rival: rival.id, x: emptyRecord(), y: emptyRecord() }));
  for (const seed of seeds) {
    for (const [i, rival] of rivals.entries()) {
      const logX = playDuel(seed, botX, rival);
      const logY = playDuel(seed, botY, rival);
      addDuel(x, logX);
      addDuel(y, logY);
      addDuel(byRival[i].x, logX);
      addDuel(byRival[i].y, logY);
      changedOrders.push(...ordersThatChanged(logX, logY).map((change) => ({ seed, rival: rival.id, ...change })));
    }
  }
  for (const record of [x, y, ...byRival.flatMap((pair) => [pair.x, pair.y])]) record.averageScore = record.scored / record.duels;
  return { x, y, difference: y.averageScore - x.averageScore, changedOrders, byRival };
}

/** An order changed when its winner, or the points the compared bot (always side A) took from it, differ. */
function ordersThatChanged(logX, logY) {
  return logX.rounds.flatMap((roundX, index) => {
    const before = orderResult(roundX);
    const after = orderResult(logY.rounds[index]);
    if (before.outcome === after.outcome && before.points === after.points) return [];
    return [{ index, game: roundX.game, order: roundX.order, before, after, swing: after.points - before.points }];
  });
}

function orderResult(round) {
  if (round.winner === 'A') return { outcome: 'won', points: round.points };
  return { outcome: round.winner === 'B' ? 'lost' : 'nobody', points: 0 };
}

const emptyRecord = () => ({ wins: 0, draws: 0, losses: 0, scored: 0, duels: 0 });

function addDuel(record, log) {
  record.duels++;
  record.scored += log.score.A;
  record[{ A: 'wins', B: 'losses', draw: 'draws' }[log.result]]++;
}
