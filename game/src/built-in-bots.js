// Seven deterministic bots. Each sees only the visible state; Zufall-fix also uses the seeded random().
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
];

export const findBuiltInBot = (id) => builtInBots.find((bot) => bot.id === id);
