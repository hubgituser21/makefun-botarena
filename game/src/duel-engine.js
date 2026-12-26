import { askBot, seededRandom } from './bot-interface.js';
import { hashDuelLog } from './duel-log-json.js';

/** One duel: the same 30 orders played twice, with the seats swapped. */
export function playDuel(seed, botA, botB) {
  return refereeDuel(seed, botA.id, botB.id, (side, game) => {
    const bot = side === 'A' ? botA : botB;
    // A bot that keeps its own variables gets a fresh copy for each game.
    const bid = bot.newGame ? bot.newGame() : bot.bid;
    const seat = seatOf(side, game);
    return (visibleState) => askBot(bid, visibleState, seededRandom(seed, seat, visibleState.ordersLeft));
  });
}

export function lowestValidBid(first, second) { // the winning seat: 1, 2 or 0; seat 1 takes a tie
  if (first.status !== 'valid') return second.status === 'valid' ? 2 : 0;
  if (second.status !== 'valid') return 1;
  return first.bid <= second.bid ? 1 : 2;
}

export function checkBid(reply, order, capacityLeft) { // valid: whole, > 3 x size, <= ceiling, fits
  if (reply.kind === 'pass') return 'pass';
  if (reply.kind === 'error') return 'bot-error';
  if (reply.kind === 'junk') return 'not-a-number';
  if (!Number.isInteger(reply.bid)) return 'not-whole';
  if (reply.bid <= RULES.costPerUnit * order.size) return 'not-above-cost';
  if (reply.bid > order.maxPrice) return 'above-ceiling';
  if (order.size > capacityLeft) return 'no-capacity';
  return 'valid';
}

export function explainOrder(round, nameA, nameB) { // why this order was won or lost, in numbers
  const { A, B, winner, size } = round;
  const cost = RULES.costPerUnit * size;
  const name = { A: nameA, B: nameB };
  const reasons = [sideReason(nameA, A, round), sideReason(nameB, B, round)].filter(Boolean);
  if (!winner) {
    // A bid must be above cost and within the ceiling; a big order can leave no such number.
    const impossible = cost >= round.maxPrice ? ` No bid can be valid: the cost is ${cost}, the ceiling ${round.maxPrice}.` : '';
    return { headline: 'Nobody wins', math: 'No valid bid', text: reasons.join(' ') + impossible };
  }

  const loser = winner === 'A' ? 'B' : 'A';
  const bid = round[winner].bid;
  const math = `${bid} − ${cost} = +${bid - cost}`;
  const earns = `${name[winner]} earns ${bid} − ${cost} = ${bid - cost}.`;
  if (round[loser].status !== 'valid') {
    const how = round[loser].status === 'pass' ? ' unopposed' : ': rival invalid';
    return { headline: `${name[winner]} wins${how}`, math, text: `${reasons.join(' ')} ${earns}` };
  }
  const gap = round[loser].bid - bid;
  const bids = `${name[winner]} bid ${bid}, ${name[loser]} bid ${round[loser].bid}`;
  if (gap === 0) {
    return { headline: `Tie: ${name[winner]} has seat 1`, math, text: `Both bid ${bid}. Seat 1 wins equal bids. ${earns}` };
  }
  return { headline: `${name[winner]} wins by ${gap}`, math, text: `${bids}: the lower valid bid wins. ${earns}` };
}

export const RULES = Object.freeze({
  orders: 30, capacity: 24, costPerUnit: 3, minSize: 1, maxSize: 5, minCeiling: 8, maxCeiling: 28,
});

export function dealOrders(seed) { // the same seed always deals the same 30 orders
  const random = seededRandom(seed, 'orders');
  const between = (low, high) => low + Math.floor(random() * (high - low + 1));
  return Array.from({ length: RULES.orders }, (_, i) => ({
    number: i + 1,
    size: between(RULES.minSize, RULES.maxSize),
    maxPrice: between(RULES.minCeiling, RULES.maxCeiling),
  }));
}

/** Seat of side 'A' or 'B': A sits in seat 1 in game 1, B sits in seat 1 in game 2. */
export function seatOf(side, game) {
  return (side === 'A') === (game === 1) ? 1 : 2;
}

/**
 * The referee. `seatPlayer(side, game)` returns a function from visible state to a reply, so the same
 * code judges live bots and the recorded bids of an imported log.
 */
export function refereeDuel(seed, botA, botB, seatPlayer) {
  const orders = dealOrders(seed);
  const score = { A: 0, B: 0 };
  const rounds = [];
  for (const game of [1, 2]) {
    const capacity = { A: RULES.capacity, B: RULES.capacity };
    const player = { A: seatPlayer('A', game), B: seatPlayer('B', game) };
    const [first, second] = game === 1 ? ['A', 'B'] : ['B', 'A'];
    for (const order of orders) {
      const answer = (side) => {
        const visibleState = Object.freeze({
          size: order.size,
          maxPrice: order.maxPrice,
          capacityLeft: capacity[side],
          ordersLeft: RULES.orders - order.number + 1,
        });
        const reply = player[side](visibleState);
        return { bid: reply.bid, status: checkBid(reply, order, capacity[side]), note: reply.note };
      };
      const sides = { A: answer('A'), B: answer('B') };
      const winningSeat = lowestValidBid(sides[first], sides[second]);
      const winner = winningSeat === 0 ? null : winningSeat === 1 ? first : second;
      const points = winner ? sides[winner].bid - RULES.costPerUnit * order.size : 0;
      if (winner) {
        capacity[winner] -= order.size;
        score[winner] += points;
      }
      for (const side of ['A', 'B']) {
        sides[side].capacityLeft = capacity[side];
        sides[side].score = score[side];
      }
      rounds.push({ game, order: order.number, size: order.size, maxPrice: order.maxPrice, seat1: first, A: sides.A, B: sides.B, winner, points });
    }
  }
  const result = score.A === score.B ? 'draw' : score.A > score.B ? 'A' : 'B';
  const log = { format: 'botarena-duel-log/1', seed, botA, botB, rounds, score, result };
  log.hash = hashDuelLog(log);
  return log;
}

const unitsLeft = (n) => `${n} unit${n === 1 ? '' : 's'} left`;

function sideReason(name, side, round) {
  const cost = RULES.costPerUnit * round.size;
  switch (side.status) {
    case 'valid': return '';
    case 'pass': return `${name} passed${round.size > side.capacityLeft && cost < round.maxPrice ? ` (${unitsLeft(side.capacityLeft)}, order needs ${round.size})` : ''}.`;
    case 'not-above-cost': return `${name} bid ${side.bid}: invalid, must be above the cost of ${cost}.`;
    case 'above-ceiling': return `${name} bid ${side.bid}: invalid, over the ceiling of ${round.maxPrice}.`;
    case 'no-capacity': return `${name} bid ${side.bid}: invalid, ${unitsLeft(side.capacityLeft)}, order needs ${round.size}.`;
    case 'not-whole': return `${name} bid ${side.bid}: invalid, not a whole number.`;
    case 'not-a-number': return `${name} returned ${side.note}: invalid, not a number.`;
    default: return `${name} crashed (${side.note}): counted as an invalid bid.`;
  }
}

/** The bids with which `side` takes this order while its rival's bid stays the same, or null if no bid does. */
export function bidsThatWin(round, side) {
  const rival = round[side === 'A' ? 'B' : 'A'];
  const capacity = round[side].capacityLeft + (round.winner === side ? round.size : 0);
  const low = RULES.costPerUnit * round.size + 1;
  // Seat 1 may match the rival's bid; seat 2 has to go below it.
  const high = rival.status === 'valid' ? rival.bid - (round.seat1 === side ? 0 : 1) : round.maxPrice;
  return round.size <= capacity && low <= high ? { low, high } : null;
}

/** One line for the side that lost: which bids would have won, or why none could. */
export function explainMissedWin(round, nameA, nameB) {
  const { winner, size, maxPrice } = round;
  const name = { A: nameA, B: nameB };
  const range = ({ low, high }) => (low === high ? `exactly ${low}` : `${low} to ${high}`);
  if (winner) {
    const loser = winner === 'A' ? 'B' : 'A';
    const bids = bidsThatWin(round, loser);
    if (bids) return `${name[loser]} needed a bid of ${range(bids)}`;
    const left = round[loser].capacityLeft;
    if (left < size) return `${name[loser]} could not win: ${unitsLeft(left)}, needs ${size}`;
    return `${name[loser]} could not win: no bid below ${round[winner].bid} is valid`;
  }
  if (RULES.costPerUnit * size >= maxPrice) return `No bid could win: cost ${RULES.costPerUnit * size}, ceiling ${maxPrice}`;
  const able = ['A', 'B'].filter((side) => bidsThatWin(round, side));
  if (able.length === 0) return `Neither bot had ${size} units left`;
  return `${able.length === 2 ? 'Either bot' : name[able[0]]} would have won with ${range(bidsThatWin(round, able[0]))}`;
}
