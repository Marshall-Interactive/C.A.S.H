// The Food tab's data and maths: costs, leftovers, merging the shopping list,
// and reading recipes that are typed or pasted in. The records live in C.A.S.H's
// own state (foodRecipes, foodPlan, ...) so they save, back up and sync with
// everything else.
import * as S from '../store.js';

const st = () => S.getState();
const save = () => S.save();
export const stamp = o => { o.updatedAt = Date.now(); o.by = st().settings.currentMember; return o; };
const uid = () => S.uid();

// ---------- recipes ----------
export const recipes = () => st().foodRecipes.filter(r => !r.deleted).sort((a, b) => a.name.localeCompare(b.name));
export const recipe = id => st().foodRecipes.find(r => r.id === id && !r.deleted);
export function estCost(r) {
  if (!r) return 0;
  if (r.estOverride != null && r.estOverride !== '') return +r.estOverride;
  return (r.ingredients || []).reduce((s, i) => s + (i.h || i.a === 'staples' ? 0 : +i.c || 0), 0);
}
export function deleteRecipe(id) {
  const r = st().foodRecipes.find(x => x.id === id);
  if (!r) return;
  stamp(Object.assign(r, { deleted: true }));
  st().foodPlan.forEach(p => { if (p.recipeId === id) stamp(Object.assign(p, { kind: 'none', recipeId: null, actual: null })); });
  save();
}

// ---------- the fortnight ----------
export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const DAYS_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
// The fortnight can start on any day, so a night's name comes from its real date.
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WD_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const dayName = (week, day) => WD[dayDate(week, day).getDay()];
export const dayNameLong = (week, day) => WD_LONG[dayDate(week, day).getDay()];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const start = () => st().settings.foodStart;
export function dayDate(week, day) {
  const [y, m, d] = start().split('-').map(Number);
  return new Date(y, m - 1, d + (week - 1) * 7 + day);
}
export const fmtDate = dt => `${dt.getDate()} ${MONTHS[dt.getMonth()]}`;
export function weekLabel(week) {
  const a = dayDate(week, 0), b = dayDate(week, 6);
  return a.getMonth() === b.getMonth() ? `${a.getDate()}–${b.getDate()} ${MONTHS[b.getMonth()]}` : `${fmtDate(a)} – ${fmtDate(b)}`;
}
export function todayPos() {
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const diff = Math.round((t - dayDate(1, 0)) / 864e5);
  if (diff < 0 || diff > 13) return null;
  return { week: diff < 7 ? 1 : 2, day: diff % 7 };
}
const SPECIAL = { '12-24': 'Christmas Eve', '12-25': 'Christmas Day', '12-26': 'Boxing Day', '12-31': 'New Year’s Eve', '1-1': 'New Year’s Day', '1-26': 'Australia Day' };
export const special = dt => SPECIAL[`${dt.getMonth() + 1}-${dt.getDate()}`] || '';

export const slot = (week, day) => {
  let s = st().foodPlan.find(p => p.week === week && p.day === day);
  if (!s) { s = { id: `${week}-${day}`, week, day, kind: 'none', recipeId: null, actual: null, updatedAt: 0 }; st().foodPlan.push(s); }
  return s;
};
export const slots = () => [1, 2].flatMap(w => DAYS.map((_, d) => slot(w, d)));
const order = s => (s.week - 1) * 7 + s.day;

// How far into a batch this night is (0 = the cooking night).
export function batchIndex(s) {
  if (s.kind === 'cook') return 0;
  if (s.kind !== 'left') return -1;
  const all = slots();
  let i = order(s) - 1, n = 1;
  while (i >= 0 && all[i].recipeId === s.recipeId && all[i].kind === 'left') { n++; i--; }
  return n;
}
export function lunchTomorrow(s) {
  const r = recipe(s.recipeId);
  if (!r || s.kind === 'none') return false;
  return batchIndex(s) < (r.lunches ?? 0);
}

// Put a recipe on a night. Big batches fill the next empty nights with leftovers.
export function planCook(week, day, recipeId) {
  const s = slot(week, day), r = recipe(recipeId);
  stamp(Object.assign(s, { kind: 'cook', recipeId, actual: null }));
  const filled = [];
  const all = slots();
  for (let k = 1; k < (r?.dinners || 1); k++) {
    const next = all[order(s) + k];
    if (!next || (next.kind !== 'none' && !(next.kind === 'left' && next.recipeId === recipeId))) break;
    stamp(Object.assign(next, { kind: 'left', recipeId, actual: null }));
    filled.push(next);
  }
  save();
  return filled;
}
export function planLeftovers(week, day, recipeId) {
  stamp(Object.assign(slot(week, day), { kind: 'left', recipeId, actual: null }));
  save();
}
export function clearNight(week, day) {
  stamp(Object.assign(slot(week, day), { kind: 'none', recipeId: null, actual: null }));
  save();
}
// The nights that move together when one is dragged: a cooking night takes its
// leftover nights with it; a leftovers or empty night moves on its own.
export function blockOf(i) {
  const all = slots();
  let b = i;
  if (all[i].kind === 'cook') while (all[b + 1]?.kind === 'left' && all[b + 1].recipeId === all[i].recipeId) b++;
  return [i, b];
}
// Move nights a..b so they start at the night that is `to` places along once
// they're taken out; everything in between shuffles up or down to fill the gap.
// Returns the fortnight position the moved nights landed on.
export function moveNights(a, b, to) {
  const all = slots(), seq = all.map(s => ({ kind: s.kind, recipeId: s.recipeId, actual: s.actual }));
  const block = seq.slice(a, b + 1), rest = [...seq.slice(0, a), ...seq.slice(b + 1)];
  let p = Math.max(0, Math.min(to, rest.length));
  // never land between a cooking night and its leftovers: go after them instead
  while (p > 0 && p < rest.length && rest[p].kind === 'left' && rest[p].recipeId && rest[p - 1].kind !== 'none' && rest[p - 1].recipeId === rest[p].recipeId) p++;
  rest.splice(p, 0, ...block);
  all.forEach((s, i) => {
    const n = rest[i];
    if (s.kind !== n.kind || s.recipeId !== n.recipeId || s.actual !== n.actual) stamp(Object.assign(s, n));
  });
  save();
  return p;
}
export const plannedNights = id => slots().filter(s => s.recipeId === id && s.kind === 'cook');

// ---------- costs ----------
export function weekCosts(week) {
  const cooks = slots().filter(s => s.week === week && s.kind === 'cook' && recipe(s.recipeId));
  const est = cooks.reduce((t, s) => t + estCost(recipe(s.recipeId)), 0);
  const entered = cooks.filter(s => s.actual != null && s.actual !== '');
  return {
    est, meals: cooks.length, entered: entered.length,
    actual: entered.reduce((t, s) => t + +s.actual, 0),
    estOfEntered: entered.reduce((t, s) => t + estCost(recipe(s.recipeId)), 0),
  };
}
export const money = n => '$' + (Math.round(n * 100) / 100).toFixed(2).replace(/\.00$/, '');

// ---------- quantities ----------
const FRAC = [[1 / 4, '¼'], [1 / 3, '⅓'], [1 / 2, '½'], [2 / 3, '⅔'], [3 / 4, '¾']];
export function fmtQty(q) {
  if (q == null || q === '') return '';
  const whole = Math.floor(q + 1e-9), rest = q - whole;
  if (rest < 0.02) return String(whole);
  const f = FRAC.find(([v]) => Math.abs(v - rest) < 0.03);
  if (f) return (whole ? whole : '') + f[1];
  return String(Math.round(q * 100) / 100);
}
const UNIT_ALIASES = {
  g: 'g', gram: 'g', grams: 'g', gm: 'g', kg: 'kg', kgs: 'kg', kilo: 'kg', kilos: 'kg',
  ml: 'ml', l: 'L', litre: 'L', litres: 'L', liter: 'L', liters: 'L',
  tsp: 'tsp', teaspoon: 'tsp', teaspoons: 'tsp', tbsp: 'tbsp', tablespoon: 'tbsp', tablespoons: 'tbsp', tbs: 'tbsp',
  cup: 'cup', cups: 'cup', oz: 'oz', ounce: 'oz', ounces: 'oz', lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb',
  clove: 'cloves', cloves: 'cloves', thumb: 'thumb', thumbs: 'thumb', bunch: 'bunch', bunches: 'bunch',
  head: 'heads', heads: 'heads', stalk: 'stalks', stalks: 'stalks', slice: 'slices', slices: 'slices',
  pack: 'packs', packs: 'packs', packet: 'packs', packets: 'packs', bag: 'bags', bags: 'bags',
  tin: 'tin', tins: 'tin', can: 'tin', cans: 'tin', box: 'box', sachet: 'sachet', sachets: 'sachet',
  pinch: 'pinch', handful: 'handful', handfuls: 'handful', jar: 'jar', jars: 'jar', bottle: 'bottle', bottles: 'bottle',
};
const PLURAL = { bunch: 'bunches', box: 'boxes', pinch: 'pinches', sachet: 'sachets', tin: 'tins', thumb: 'thumbs', jar: 'jars', bottle: 'bottles', handful: 'handfuls', cup: 'cups' };
export function fmtUnit(u, q) {
  if (!u) return '';
  if (['g', 'kg', 'ml', 'L'].includes(u)) return u;
  if (q > 1 && PLURAL[u]) return ' ' + PLURAL[u];
  return ' ' + u;
}
export function fmtIng(i) {
  if (i.q == null) return i.n;
  const tight = ['g', 'kg', 'ml', 'L'].includes(i.u);
  return `${fmtQty(i.q)}${tight ? i.u : fmtUnit(i.u, i.q)} ${i.n}`;
}

// ---------- the shopping list ----------
export const AISLES = [
  ['veg', 'Fruit & veg'], ['meat', 'Meat'], ['dairy', 'Dairy, eggs & fridge'], ['bakery', 'Bread'],
  ['dry', 'Pasta, rice & tins'], ['asian', 'International foods'], ['frozen', 'Frozen'],
  ['extra', 'Extras you added'], ['staples', 'Pantry basics: check you have them'],
];
const MASS = { g: 1, kg: 1000, oz: 28.35, lb: 453.6 };
const VOL = { ml: 1, L: 1000, tsp: 5, tbsp: 20, cup: 250 };
export function key(name) {
  let k = String(name).toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  return k.replace(/(\w+)$/, w =>
    /ies$/.test(w) ? w.slice(0, -2) : /(oes|xes|ches|shes)$/.test(w) ? w.slice(0, -2) : /[^s]s$/.test(w) ? w.slice(0, -1) : w);
}
function plural(name, q) {
  if (q <= 1 || /s$/i.test(name)) return name;
  if (/(ch|sh|x|o)$/i.test(name)) return name + 'es';
  if (/[^aeiou]y$/i.test(name)) return name.slice(0, -1) + 'ies';
  return name + 's';
}
function fmtTotal(parts, name, aisle) {
  const out = [];
  if (parts.mass) out.push(parts.mass >= 1000 ? `${Math.round(parts.mass / 10) / 100}kg` : `${Math.round(parts.mass)}g`);
  if (parts.vol) {
    const v = parts.vol;
    if (parts.metricVol) out.push(v >= 1000 ? `${Math.round(v / 10) / 100}L` : `${Math.round(v)}ml`);
    else if (v >= 60) out.push(`${fmtQty(Math.round(v / 250 * 4) / 4)} ${v > 250 ? 'cups' : 'cup'}`);
    else if (v >= 20) out.push(`${fmtQty(Math.round(v / 20 * 2) / 2)} tbsp`);
    else out.push(`${fmtQty(Math.round(v / 5 * 2) / 2)} tsp`);
  }
  for (const [u, q] of Object.entries(parts.count)) out.push(u ? `${fmtQty(q)}${fmtUnit(u, q)}` : fmtQty(q));
  const count = Object.keys(parts.count).length === 1 && !parts.mass && !parts.vol;
  const nm = count && parts.count[''] && aisle !== 'staples' ? plural(name, parts.count['']) : name;
  let txt = out.length ? `${out.join(' + ')} ${nm}` : nm;
  if (parts.count.cloves >= 6) txt += ` (about ${Math.max(1, Math.round(parts.count.cloves / 10))} bulb${parts.count.cloves >= 15 ? 's' : ''})`;
  return txt;
}

// Everything to buy for one week's cooking nights, merged and grouped by aisle.
export function shoppingList(week) {
  const map = new Map();
  for (const s of slots()) {
    if (s.week !== week || s.kind !== 'cook') continue;
    const r = recipe(s.recipeId);
    if (!r) continue;
    for (const i of r.ingredients || []) {
      if (i.h || i.a === 'water') continue;
      const k = key(i.n);
      let it = map.get(k);
      if (!it) map.set(k, it = { key: k, name: i.n, aisle: i.a || 'dry', cost: 0, buy: i.b || 0, for: [], parts: { mass: 0, vol: 0, metricVol: false, count: {} } });
      if (it.aisle === 'staples' && i.a !== 'staples') it.aisle = i.a; // bought for one recipe? then it's a real buy
      it.cost += i.a === 'staples' ? 0 : +i.c || 0;
      if (!it.for.includes(r.name)) it.for.push(r.name);
      if (i.q == null) continue;
      if (MASS[i.u]) it.parts.mass += i.q * MASS[i.u];
      else if (VOL[i.u]) { it.parts.vol += i.q * VOL[i.u]; if (i.u === 'ml' || i.u === 'L') it.parts.metricVol = true; }
      else it.parts.count[i.u || ''] = (it.parts.count[i.u || ''] || 0) + i.q;
    }
  }
  const items = [...map.values()].map(it => ({ ...it, text: fmtTotal(it.parts, it.name, it.aisle) }));
  const extras = st().foodExtras.filter(e => !e.deleted && e.start === start() && e.week === week)
    .map(e => ({ key: 'x:' + e.id, extraId: e.id, text: e.text, aisle: 'extra', cost: +e.cost || 0, for: [] }));
  return [...items, ...extras].sort((a, b) => (a.name || a.text).localeCompare(b.name || b.text));
}
const tickId = (week, k) => `${start()}|${week}|${k}`;
export const ticked = (week, k) => !!st().foodTicks.find(t => t.id === tickId(week, k) && t.done && !t.deleted);
export function toggleTick(week, k) {
  const id = tickId(week, k);
  let t = st().foodTicks.find(x => x.id === id);
  if (!t) st().foodTicks.push(t = { id, done: false });
  stamp(Object.assign(t, { done: !t.done, deleted: false }));
  save();
}
export function clearTicks(week) {
  st().foodTicks.forEach(t => { if (t.id.startsWith(`${start()}|${week}|`) && t.done) stamp(Object.assign(t, { done: false })); });
  save();
}
export function addExtra(week, raw) {
  const { text, cost } = splitCost(raw);
  if (!text) return;
  st().foodExtras.push(stamp({ id: uid(), start: start(), week, text, cost }));
  save();
}
export function removeExtra(id) {
  const e = st().foodExtras.find(x => x.id === id);
  if (e) { stamp(Object.assign(e, { deleted: true })); save(); }
}
function splitCost(raw) {
  const m = String(raw).match(/\$\s?(\d+(?:\.\d{1,2})?)/);
  return { text: String(raw).replace(/\$\s?\d+(?:\.\d{1,2})?/, '').replace(/\s+/g, ' ').trim(), cost: m ? +m[1] : null };
}

// ---------- shopping receipts (Food tab only, never C.A.S.H payments) ----------
export const shops = week => st().foodShops
  .filter(x => !x.deleted && x.start === start() && (week == null || x.week === week))
  .sort((a, b) => a.date.localeCompare(b.date));
export const shopTotal = week => shops(week).reduce((t, x) => t + (+x.total || 0), 0);
// A shop done before the fortnight starts (stocking up for week 1) counts to week 1.
export function weekOfDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round((new Date(y, m - 1, d) - dayDate(1, 0)) / 864e5) < 7 ? 1 : 2;
}
export function saveShop(rec) {
  const list = st().foodShops, old = rec.id && list.find(x => x.id === rec.id);
  if (old) stamp(Object.assign(old, rec));
  else list.push(stamp({ ...rec, id: uid(), start: start() }));
  save();
}
export function deleteShop(id) {
  const x = st().foodShops.find(s => s.id === id);
  if (x) { stamp(Object.assign(x, { deleted: true })); save(); }
}

// ---------- new fortnight ----------
// The start date is a household setting, shared with the other phone.
export function setStart(iso) {
  st().settings.foodStart = iso;
  st().settings.sharedUpdatedAt = Date.now();
}
export function startNextFortnight(keepMeals) {
  const c1 = weekCosts(1), c2 = weekCosts(2);
  st().foodHistory.push(stamp({ id: start(), est: c1.est + c2.est, actual: c1.actual + c2.actual, entered: c1.entered + c2.entered, meals: c1.meals + c2.meals, shops: shopTotal() }));
  const d = dayDate(1, 14);
  setStart(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  slots().forEach(s => stamp(Object.assign(s, keepMeals ? { actual: null } : { kind: 'none', recipeId: null, actual: null })));
  save();
}

// ---------- reading typed or pasted recipes ----------
const AISLE_WORDS = [
  ['meat', /\b(beef|steak|mince|chicken|pork|lamb|bacon|ham|sausage|chorizo|salami|prawn|fish|salmon|thigh|drumstick|wing|breast|shoulder|brisket|chuck|rump|scotch|fillet|veal|turkey|duck)/],
  ['dairy', /\b(milk|cheese|feta|parmesan|cheddar|mozzarella|butter|cream|yoghurt|yogurt|egg|tzatziki|haloumi|ricotta)/],
  ['bakery', /\b(bread|roll|bun|wrap|tortilla|naan|pita|baguette|brioche)/],
  ['frozen', /\bfrozen\b/],
  ['asian', /\b(shaoxing|water chestnut|curry block|rice paper|gochujang|miso|kimchi|nori|noodle|coconut milk|curry paste)/],
  ['dry', /\b(rice|pasta|spaghetti|penne|noodle|tin|tinned|canned|passata|stock|breadcrumb|panko|beans|lentil|chickpea|tomato paste|bbq sauce|barbecue sauce|seasoning|jar)/],
  ['veg', /\b(onion|shallot|scallion|spring onion|garlic|ginger|carrot|potato|lettuce|tomato|cucumber|capsicum|pepper\b|broccoli|cabbage|slaw|spinach|bok choy|zucchini|mushroom|corn|celery|lemon|lime|avocado|herb|coriander|parsley|basil|mint|chilli|chili|lemongrass|lime leaves|apple|banana|pumpkin|sweet potato|bean sprout|snow pea|kale|leek|beetroot)/],
];
const STAPLE_WORDS = /\b(salt|pepper\b|black pepper|white pepper|oil|soy sauce|oyster sauce|fish sauce|hoisin|sugar|flour|cornflour|cornstarch|honey|vinegar|stock cube|stock powder|paprika|cumin|turmeric|garam masala|oregano|thyme|chilli flakes|chili flakes|cinnamon|star anise|bicarb|baking powder|sesame seed|mirin|mayonnaise|mayo|mustard|tomato sauce|ketchup|curry powder|garlic powder|onion powder|five spice|dried)/;
export function guessAisle(name) {
  const n = name.toLowerCase();
  if (/^water$|^cold water|^hot water|^boiling water/.test(n)) return 'water';
  if (STAPLE_WORDS.test(n) && !/\b(peppers|capsicum|bell pepper|red pepper|green pepper)\b/.test(n) && !/stock\b(?! (cube|powder))/.test(n)) return 'staples';
  if (/(stock|broth)/.test(n)) return 'dry';
  for (const [a, re] of AISLE_WORDS) if (re.test(n)) return a;
  return 'dry';
}
const VULGAR = { '¼': .25, '½': .5, '¾': .75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': .125 };
export function cleanLine(line) {
  return String(line)
    .replace(/\(→[^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^[\s▢☐□•*·\-–—]+/, '').replace(/\s+/g, ' ').trim();
}
export function parseIngredient(raw) {
  let line = cleanLine(raw);
  if (!line) return null;
  if (/^#/.test(line) || (/:$/.test(line) && line.length < 40)) return { h: line.replace(/^#+\s*|:$/g, '').trim() };
  const { text, cost } = splitCost(line);
  line = text;
  for (const [ch, v] of Object.entries(VULGAR)) line = line.replace(new RegExp(`(\\d)?\\s?${ch}`), (m, w) => ` ${(w ? +w : 0) + v} `).trim();
  let q = null, u = '';
  const m = line.match(/^(\d+(?:\.\d+)?(?:\s+\d+\/\d+)?|\d+\/\d+)(?:\s*[-–]\s*(\d+(?:\.\d+)?))?\s*/);
  if (m) {
    const num = s => s.includes('/') ? s.split(/\s+/).reduce((t, p) => t + (p.includes('/') ? p.split('/')[0] / p.split('/')[1] : +p), 0) : +s;
    q = m[2] ? +m[2] : num(m[1]);
    line = line.slice(m[0].length);
    const um = line.match(/^([a-zA-Z]+)\.?\s+(?:of\s+)?/) || line.match(/^([a-zA-Z]+)\.?$/);
    if (um && UNIT_ALIASES[um[1].toLowerCase()]) {
      u = UNIT_ALIASES[um[1].toLowerCase()];
      line = line.slice(um[0].length);
    }
  }
  if (u === 'oz') { q = Math.round(q * 28.35 / 5) * 5; u = 'g'; }
  if (u === 'lb') { q = Math.round(q * 453.6 / 10) * 10; u = 'g'; }
  let n = line, p = '';
  const cut = n.search(/[,(]/);
  if (cut > 0) { p = n.slice(cut).replace(/^[,\s]+/, '').replace(/^\((.*)\)$/, '$1').trim(); n = n.slice(0, cut).trim(); }
  if (q != null && p.replace(/\s/g, '').startsWith(`${q}${u}`)) p = p.replace(/^[^,]*,?\s*/, '');
  if (/^to serve\s+/i.test(n)) { p = p ? p + ', to serve' : 'to serve'; n = n.replace(/^to serve\s+/i, ''); }
  n = n.replace(/\s+to serve$/i, () => { p = p ? p + ', to serve' : 'to serve'; return ''; }).trim();
  if (!n) return null;
  return { q, u, n, a: guessAisle(n), c: cost ?? 0, p };
}
export function ingredientLine(i) {
  if (i.h) return i.h + ':';
  return [fmtIng(i), i.p ? ', ' + i.p : '', i.c && i.a !== 'staples' ? ' $' + (+i.c).toFixed(2) : ''].join('');
}
const GENERIC = new Set('sodium reduced fresh large small medium chopped finely sliced diced crushed grated ground dried sauce powder fillets fillet plain frozen leaves extra whole light dark sweet baby mild cups optional boneless skinless lean tinned tin packet bunch stalks cloves serve with into about each and the for'.split(' '));
// Which ingredients each method step uses: each ingredient goes to the step that
// names most of its words (the earliest one on a tie).
export function linkSteps(ingredients, stepTexts) {
  const lows = stepTexts.map(t => ' ' + t.toLowerCase().replace(/[^a-z ]/g, ' ') + ' ');
  const uses = stepTexts.map(() => []);
  ingredients.forEach(i => {
    if (i.h) return;
    const name = i.n.toLowerCase();
    const words = name.replace(/[^a-z ]/g, ' ').split(/\s+/).filter(w => w.length > 3 && !GENERIC.has(w));
    let best = -1, bestScore = 0;
    lows.forEach((low, k) => {
      const score = (low.includes(' ' + name + ' ') ? 100 : 0) + words.filter(w => new RegExp(`\\b${key(w)}(s|es)?\\b`).test(low)).length;
      if (score > bestScore) { best = k; bestScore = score; }
    });
    if (best >= 0) uses[best].push(i.n);
  });
  return stepTexts.map((t, k) => ({ t, u: uses[k] }));
}
export function splitPasted(text) {
  const lines = String(text).split(/\r?\n/).map(cleanLine).filter(Boolean);
  const at = lines.findIndex(l => /^(method|instructions|directions|steps|preparation)\b/i.test(l));
  const ing = (at >= 0 ? lines.slice(0, at) : lines).filter(l => !/^(ingredients|nutrition|ad)$/i.test(l));
  const steps = at >= 0 ? lines.slice(at + 1) : [];
  return { ing, steps: steps.filter(l => !/^step\s*\d+[:.]?$/i.test(l)).map(l => l.replace(/^(step\s*)?\d+[.):]\s*/i, '')) };
}

// Turn a recipe into a step list where each "uses" entry is ready to show.
export function stepUses(r, step) {
  return (step.u || []).map(u => {
    if (u.startsWith('~')) return u.slice(1);
    const i = (r.ingredients || []).find(x => !x.h && x.n === u) || (r.ingredients || []).find(x => !x.h && x.n.toLowerCase().includes(u.toLowerCase()));
    return i ? fmtIng(i) : u;
  });
}
