// Canonical product catalogue owned by the server.
// The frontend keeps richer display data (data.js), but prices and stock are
// ALWAYS validated here — the client must never be trusted with money math.
export const CATALOG = {
  'heritage-1947':    { name: 'Héritage 1947',    coll: 'heritage',    price: 845000,  stock: 7  },
  'heritage-noir':    { name: 'Héritage Noir',    coll: 'heritage',    price: 495000,  stock: 12 },
  'chrono-corsa':     { name: 'Chrono Corsa',     coll: 'chronograph', price: 620000,  stock: 9  },
  'chrono-nuit':      { name: 'Chrono Nuit',      coll: 'chronograph', price: 710000,  stock: 6  },
  'royale-souveraine':{ name: 'Royale Souveraine',coll: 'royal',       price: 1475000, stock: 4  },
  'royale-imperiale': { name: 'Royale Impériale', coll: 'royal',       price: 1890000, stock: 2  },
  'noir-lune':        { name: 'Noir Lune',        coll: 'royal', brand: 'HORLOGE', price: 1250000, stock: 6 },
  'epure-blanc':      { name: 'Épure Blanc',      coll: 'minimalist',  price: 285000,  stock: 15 },
  'epure-onyx':       { name: 'Épure Onyx',       coll: 'minimalist',  price: 315000,  stock: 8  },
  'automatique-ciel': { name: 'Automatique Ciel', coll: 'automatic',   price: 395000,  stock: 20 },
  'automatique-terre':{ name: 'Automatique Terre',coll: 'automatic',   price: 440000,  stock: 11 },
  'edition-minuit-or':{ name: 'Édition Minuit Or',coll: 'limited',     price: 2250000, stock: 3  },
  'edition-abysses':  { name: 'Édition Abysses',  coll: 'limited',     price: 985000,  stock: 5  },
};
export const FREE_SHIP_THRESHOLD = 500000;
export const EXPRESS_FEE = 4900; // priority insured courier
