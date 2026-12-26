// Ten deterministic bots. Each sees only the visible state; Zufall-fix also uses the seeded random().
export const builtInBots = [
  {
    id: 'sprint',
    name: 'Sprint',
    style: 'Volume: bids low on almost everything',
    bid({ size, maxPrice, capacityLeft }) {
      const room = maxPrice - 3 * size;
      if (size > capacityLeft || room < 2 * size) return null;
      return 3 * size + Math.max(1, Math.floor(room * 0.35));
    },
  },
  {
    id: 'marge',
    name: 'Marge',
    style: 'Margin: waits for good orders and asks nearly full price',
    bid({ size, maxPrice, capacityLeft }) {
      const room = maxPrice - 3 * size;
      if (size > capacityLeft || room < 4 * size) return null;
      return 3 * size + Math.ceil(room * 0.9);
    },
  },
  {
    id: 'taktik-v1',
    name: 'Taktik v1',
    style: 'Adapts: the scarcer its capacity per order left, the pickier',
    bid({ size, maxPrice, capacityLeft, ordersLeft }) {
      const room = maxPrice - 3 * size;
      const plenty = Math.min(1, capacityLeft / ordersLeft);
      if (size > capacityLeft || room < size * (10 - 4 * plenty)) return null;
      return 3 * size + Math.ceil(room * 0.6);
    },
  },
  {
    id: 'taktik-v2',
    name: 'Taktik v2',
    style: 'As v1, but asks more, and undercuts on the richest orders',
    bid({ size, maxPrice, capacityLeft, ordersLeft }) {
      const room = maxPrice - 3 * size;
      const plenty = Math.min(1, capacityLeft / ordersLeft);
      if (size > capacityLeft || room < size * (10 - 5 * plenty)) return null;
      const rich = room >= 12 * size;
      return 3 * size + Math.ceil(room * (rich ? 0.5 : 0.75));
    },
  },
  {
    id: 'zufall-fix',
    name: 'Zufall-fix',
    style: 'Seeded chance: any price from just above cost to the ceiling',
    bid({ size, maxPrice, capacityLeft }, random) {
      const room = maxPrice - 3 * size;
      if (size > capacityLeft || room < 2 * size) return null;
      return 3 * size + 1 + Math.floor(random() * room);
    },
  },
  {
    id: 'kolibri',
    name: 'Kolibri',
    style: 'Small parcels: big ones only once it has capacity to spare',
    bid({ size, maxPrice, capacityLeft, ordersLeft }) {
      const room = maxPrice - 3 * size;
      if (size > capacityLeft || room < 6 * size) return null;
      if (size > 2 && ordersLeft > capacityLeft) return null;
      return 3 * size + Math.ceil(room * 0.6);
    },
  },
  {
    id: 'geduld',
    name: 'Geduld',
    style: 'Patience: only bargains early, then the last 14 orders',
    bid({ size, maxPrice, capacityLeft, ordersLeft }) {
      const room = maxPrice - 3 * size;
      const early = ordersLeft > 14;
      if (size > capacityLeft || room < size * (early ? 12 : 4)) return null;
      return 3 * size + Math.ceil(room * (early ? 0.4 : 0.6));
    },
  },
  {
    id: 'konter',
    name: 'Konter',
    style: 'Undercuts: expects bids at 60% of the room and goes one lower',
    bid({ size, maxPrice, capacityLeft }) {
      const room = maxPrice - 3 * size;
      if (size > capacityLeft || room < 7 * size) return null;
      return 3 * size + Math.ceil(room * 0.6) - 1;
    },
  },
  {
    id: 'pendel',
    name: 'Pendel',
    style: 'Swings: cheap on one order, dear on the next',
    bid({ size, maxPrice, capacityLeft, ordersLeft }) {
      const room = maxPrice - 3 * size;
      const cheap = ordersLeft % 2 === 0;
      if (size > capacityLeft || room < size * (cheap ? 8 : 5)) return null;
      return 3 * size + Math.ceil(room * (cheap ? 0.45 : 0.8));
    },
  },
  {
    id: 'kalkuel',
    name: 'Kalkül',
    style: 'Calculates: bids only if an order pays more than its units would later',
    bid({ size, maxPrice, capacityLeft, ordersLeft }) {
      if (size > capacityLeft) return null;
      const later = worthLater[ordersLeft - 1];
      const unitsAreWorth = later[capacityLeft] - later[capacityLeft - size];
      const earns = Math.ceil((maxPrice - 3 * size) * 0.7);
      return earns > unitsAreWorth ? 3 * size + earns : null;
    },
  },
];

/** worthLater[orders][units]: the points Kalkül still expects, if it wins half of the orders it bids on. */
const worthLater = [new Array(25).fill(0)];
for (let orders = 1; orders <= 30; orders++) {
  const later = worthLater[orders - 1];
  worthLater.push(later.map((passing, units) => {
    let total = 0;
    for (let size = 1; size <= 5; size++) {
      for (let maxPrice = 8; maxPrice <= 28; maxPrice++) {
        const winning = size <= units ? Math.ceil((maxPrice - 3 * size) * 0.7) + later[units - size] : 0;
        total += winning > passing ? (winning + passing) / 2 : passing;
      }
    }
    return total / 105;
  }));
}

export const findBuiltInBot = (id) => builtInBots.find((bot) => bot.id === id);
