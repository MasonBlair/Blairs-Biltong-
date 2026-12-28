/**
 * Back-of-pack label wording (the "minimum viable label"), used by the label
 * maker in the Dispatch app. Mirrors back_label.py v3.0 and the website's
 * ingredients panel. This is legal text: change it only when the label copy
 * is approved, and change the website panel at the same time.
 *
 * In ingredients, **word** prints in bold (allergens must be bold).
 */
const NIP_ORIGINAL = [
  // [name, per 50 g serve, per 100 g] — FSANZ Nutrition Panel Calculator, 25 Sep 2026
  ['Energy', '518 kJ', '1040 kJ'],
  ['Protein', '19.4 g', '38.9 g'],
  ['Fat, total', '3.3 g', '6.6 g'],
  ['– saturated', '1.0 g', '2.0 g'],
  ['Carbohydrate', '2.4 g', '4.9 g'],
  ['– sugars', '1.1 g', '2.3 g'],
  ['Sodium', '1380 mg', '2750 mg']
];

export const LABEL_DEFAULTS = {
  version: 'v3.0',
  brand: "BLAIR'S BILTONG",
  description: 'Sliced dried beef',
  storage: 'Store cool and dry, away from direct sunlight. Reseal after opening. Ready to eat.',
  madeBy: "Made in New Zealand by Blair's Biltong, 793 Malaghans Road, Queenstown, New Zealand.",
  serveG: 50,
  flavours: {
    original: {
      name: 'ORIGINAL', approved: true,
      ingredients: 'Beef, Malt Vinegar (from **Barley**), Worcestershire Sauce (contains **Barley**, **Fish**), Iodised Salt, Coriander, Black Pepper.',
      contains: 'Gluten, Fish', nip: NIP_ORIGINAL
    },
    dryheat: {
      name: 'DRY HEAT', approved: false,   // chilli amount and panel not confirmed yet
      ingredients: 'Beef, Malt Vinegar (from **Barley**), Worcestershire Sauce (contains **Barley**, **Fish**), Iodised Salt, Coriander, Black Pepper, Chilli.',
      contains: 'Gluten, Fish', nip: NIP_ORIGINAL
    }
  },
  // Label stock for each bag size, in mm (width × height). Oct 2026: 50 g on 50 × 80, 100 g and 200 g on 70 × 100.
  sizes: { 50: { w: 50, h: 80 }, 100: { w: 70, h: 100 }, 200: { w: 70, h: 100 }, 500: { w: 70, h: 100 } },
  dpi: 203,          // most Fomemo / small thermal printers
  bolder: true,      // thicken text slightly for thermal printing
  spares: 2          // extra labels per size for misprints
};

/** Saved wording merged over the defaults, flavour by flavour. */
export function labelCopy(saved = {}) {
  const out = { ...LABEL_DEFAULTS, ...saved, sizes: { ...LABEL_DEFAULTS.sizes, ...(saved.sizes || {}) }, flavours: {} };
  for (const [k, f] of Object.entries(LABEL_DEFAULTS.flavours)) out.flavours[k] = { ...f, ...(saved.flavours?.[k] || {}) };
  return out;
}

/** Clean a save from the app: only known fields, sensible lengths. */
export function cleanLabelCopy(b, current) {
  const str = (v, n) => String(v ?? '').trim().slice(0, n);
  const next = { ...current };
  for (const k of ['version', 'brand', 'description', 'storage', 'madeBy']) if (k in b) next[k] = str(b[k], 400);
  if ('serveG' in b) { const n = Number(b.serveG); if (n > 0 && n <= 500) next.serveG = n; }
  if ('dpi' in b) next.dpi = Number(b.dpi) === 300 ? 300 : 203;
  if ('bolder' in b) next.bolder = Boolean(b.bolder);
  if ('spares' in b) next.spares = Math.max(0, Math.min(20, Math.round(Number(b.spares) || 0)));
  if (b.sizes) {
    next.sizes = { ...current.sizes };
    for (const [g, s] of Object.entries(b.sizes)) {
      const w = Number(s?.w), h = Number(s?.h);
      if (w >= 20 && w <= 150 && h >= 20 && h <= 200) next.sizes[g] = { w, h };
    }
  }
  if (b.flavours) {
    next.flavours = { ...current.flavours };
    for (const [k, f] of Object.entries(b.flavours)) {
      if (!next.flavours[k]) continue;
      const cur = next.flavours[k], upd = { ...cur };
      for (const key of ['name', 'ingredients', 'contains']) if (key in f) upd[key] = str(f[key], 600);
      if ('approved' in f) upd.approved = Boolean(f.approved);
      if (Array.isArray(f.nip)) upd.nip = f.nip.slice(0, 12).map(r => [str(r[0], 30), str(r[1], 20), str(r[2], 20)]);
      next.flavours[k] = upd;
    }
  }
  return next;
}
