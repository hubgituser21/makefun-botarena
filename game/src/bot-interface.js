/**
 * Ask a bot for one hidden bid. Whatever it does, the duel goes on: the reply is always one of
 * a number ('bid'), a pass ('pass'), something that is not a number ('junk') or a crash ('error').
 */
export function askBot(bid, visibleState, random) {
  let value;
  try {
    value = bid(visibleState, random);
  } catch (error) {
    return { kind: 'error', bid: null, note: shortText(() => error?.message ?? error) };
  }
  if (value === null) return { kind: 'pass', bid: null, note: '' };
  // Only finite numbers survive a trip through JSON; + 0 turns -0 into 0.
  if (typeof value === 'number' && Number.isFinite(value)) return { kind: 'bid', bid: value + 0, note: '' };
  return { kind: 'junk', bid: null, note: typeof value === 'string' ? `"${value.slice(0, 40)}"` : shortText(() => value) };
}

// A bot is one function: bid(visibleState, random) returns a whole number, or null to pass.
export const exampleBot = `function bid({ size, maxPrice, capacityLeft, ordersLeft }, random) {
  const cost = 3 * size;                    // 3 points per unit
  if (size > capacityLeft) return null;     // cannot carry it: pass
  const room = maxPrice - cost;             // most this order can earn
  if (room < 5 * size) return null;         // too thin: save capacity
  return cost + Math.ceil(room * 0.6);      // lowest valid bid wins
}`;

/** Compile bot source typed on the Developer screen. Runs only inside bot-worker.js. */
export function compileBot(id, source) {
  const body = `"use strict";\n${source.replace(/^\s*export\s+(default\s+)?/m, '')}\n;return bid;`;
  const build = new Function(body);
  if (typeof build() !== 'function') throw new Error('Define a function named bid.');
  return { id, newGame: () => build() };
}

/** Seeded pseudo-random numbers in [0, 1): the same keys always give the same sequence. */
export function seededRandom(...keys) {
  let state = hash32(keys.join('/'));
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 32-bit FNV-1a over UTF-16 code units, with a final mix so close inputs land far apart. */
export function hash32(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

function shortText(read) {
  try {
    return String(read()).replace(/\s+/g, ' ').slice(0, 80);
  } catch {
    return 'unprintable value';
  }
}
