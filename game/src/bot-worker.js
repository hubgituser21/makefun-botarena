import { compileBot } from './bot-interface.js';
import { findBuiltInBot } from './built-in-bots.js';
import { playDuel } from './duel-engine.js';
import { compareVersions } from './version-compare.js';

export function runTask(task, findBot) { // the same code runs built-in and custom bots
  if (task.kind === 'duel') return playDuel(task.seed, findBot(task.botA), findBot(task.botB));
  return compareVersions(findBot(task.botX), findBot(task.botY), task.rivals.map(findBot), task.seeds);
}

/** Run a task in a worker, so a custom bot can neither freeze the page nor reach the network. */
export function runInWorker(task, sources, timeLimit = 5000) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./bot-worker.js', import.meta.url), { type: 'module' });
    const finish = (settle, value) => { clearTimeout(timer); worker.terminate(); settle(value); };
    const timer = setTimeout(() => finish(reject, new Error('The bot took too long. Is there an endless loop?')), timeLimit);
    worker.onmessage = ({ data }) => (data.error ? finish(reject, new Error(data.error)) : finish(resolve, data.result));
    worker.onerror = (event) => finish(reject, new Error(event.message || 'The bot could not be started.'));
    worker.postMessage({ task, sources });
  });
}

if (typeof document === 'undefined' && typeof self !== 'undefined') {
  self.onmessage = ({ data: { task, sources } }) => {
    try {
      removeUnrepeatable();
      const bots = new Map(Object.entries(sources).map(([id, source]) => [id, compileBot(id, source)]));
      self.postMessage({ result: runTask(task, (id) => bots.get(id) ?? findBuiltInBot(id)) });
    } catch (error) {
      self.postMessage({ error: String(error?.message ?? error) });
    }
  };
}

/** A bot must give the same bid every time, so clocks, unseeded chance and the network are off. */
function removeUnrepeatable() {
  Math.random = () => { throw new Error('Math.random is off: use random()'); };
  const off = ['Date', 'performance', 'crypto', 'fetch', 'XMLHttpRequest', 'WebSocket', 'WebTransport', 'EventSource', 'Worker', 'BroadcastChannel', 'indexedDB', 'caches', 'navigator', 'setTimeout', 'setInterval'];
  for (const name of off) {
    Object.defineProperty(self, name, { configurable: true, get() { throw new Error(`${name} is off: bots must be repeatable`); } });
  }
}
