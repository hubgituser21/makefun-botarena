import { hash32 } from './bot-interface.js';
import { playDuel, refereeDuel } from './duel-engine.js';

export { exportDuelLog, importDuelLog };

/** The full duel log as JSON: seed, bots, 60 rounds, scores and hash. */
function exportDuelLog(log) {
  return `${JSON.stringify(log, null, 1)}\n`;
}

/** Replays a log and throws unless every bid, score and the hash come out the same. */
function importDuelLog(json, findBot) {
  let given;
  try {
    given = JSON.parse(json);
  } catch {
    throw new Error('This is not JSON.');
  }
  checkShape(given);

  // Referee every recorded bid again, on the orders the seed deals.
  const played = refereeDuel(given.seed, given.botA, given.botB, (side, game) => {
    const recorded = given.rounds.filter((round) => round.game === game).map((round) => round[side]);
    return (visibleState) => recordedReply(recorded[recorded.length - visibleState.ordersLeft]);
  });
  if (canonicalLogText(played) !== canonicalLogText(given)) {
    throw new Error(`The log does not replay: ${firstDifference(given, played)}.`);
  }
  if (given.hash !== played.hash) {
    throw new Error(`Hash mismatch: the file says ${given.hash}, the replay gives ${played.hash}.`);
  }

  // Built-in bots can also be asked again: they must hand in the very same bids.
  const [botA, botB] = [findBot(given.botA), findBot(given.botB)];
  if (!botA || !botB) return { log: played, check: 'Every recorded bid refereed again: hash matches.' };
  const again = playDuel(given.seed, botA, botB);
  if (again.hash !== played.hash) throw new Error('These built-in bots do not make these bids on this seed.');
  return { log: played, check: 'Both bots played the seed again: hash matches.' };
}

export function hashDuelLog(log) { // 8 hex digits over the canonical text of the whole log
  return hash32(canonicalLogText(log)).toString(16).padStart(8, '0');
}

export function canonicalLogText(log) { // one spelling per duel: fixed order, one line per round
  const side = (s) => [s.bid, s.status, s.note, s.capacityLeft, s.score];
  return [
    [log.format, log.seed, log.botA, log.botB],
    ...log.rounds.map((r) => [r.game, r.order, r.size, r.maxPrice, r.seat1, ...side(r.A), ...side(r.B), r.winner, r.points]),
    [log.score.A, log.score.B, log.result],
  ].map((line) => JSON.stringify(line)).join('\n');
}

function recordedReply({ bid, status, note }) {
  if (status === 'pass') return { kind: 'pass', bid: null, note };
  if (status === 'bot-error') return { kind: 'error', bid: null, note };
  if (status === 'not-a-number') return { kind: 'junk', bid: null, note };
  return { kind: 'bid', bid, note };
}

function checkShape(log) {
  const need = (ok, what) => { if (!ok) throw new Error(`Not a BotArena duel log: ${what}.`); };
  const isObject = (value) => typeof value === 'object' && value !== null;
  need(isObject(log) && log.format === 'botarena-duel-log/1', 'the format field is missing or unknown');
  need(Number.isSafeInteger(log.seed) && log.seed >= 0, 'seed must be a whole number');
  need([log.botA, log.botB, log.hash].every((text) => typeof text === 'string'), 'botA, botB and hash must be text');
  need(isObject(log.score), 'score is missing');
  need(Array.isArray(log.rounds) && log.rounds.length === 60, 'it must hold 60 rounds');
  log.rounds.forEach((round, i) => {
    const where = `round ${i + 1}`;
    need(isObject(round) && isObject(round.A) && isObject(round.B), `${where} is incomplete`);
    need(round.game === (i < 30 ? 1 : 2), `${where} is out of order`);
    for (const { bid, note } of [round.A, round.B]) {
      need(bid === null || Number.isFinite(bid), `${where} has a bid that is not a number`);
      need(typeof note === 'string', `${where} has no note text`);
    }
  });
}

function firstDifference(given, played) {
  const [a, b] = [canonicalLogText(given).split('\n'), canonicalLogText(played).split('\n')];
  const line = b.findIndex((text, i) => text !== a[i]);
  if (line === b.length - 1) return 'the final score is wrong';
  if (line < 1) return 'the header is wrong';
  const round = played.rounds[line - 1];
  return `game ${round.game}, order ${round.order} breaks the rules or was edited`;
}
