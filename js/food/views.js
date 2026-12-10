// The Food tab (from the old stand-alone F.O.O.D app): Plan, Shopping and Recipes.
// Routes: #food, #food/shop, #food/recipes, #food/recipe/<id>[/<night>]
import * as S from '../store.js';
import * as F from './data.js';
import { $, esc, money } from '../util.js';
import { openSheet, closeSheet, sheetHead, toast } from '../ui.js';

let rerender = () => {};
export const setRender = fn => { rerender = fn; };
const ui = {
  week: null, filter: 'All', q: '', done: new Set(),
  hide: (() => { try { return localStorage.getItem('cash.foodHide') === '1'; } catch { return false; } })(),
};
const week = () => (ui.week ??= +sessionStorage.getItem('cash.foodWeek') || F.todayPos()?.week || 1);
const go = to => { closeSheet(); setTimeout(() => { location.hash = to; }, 60); };

function parts() {
  const [, sub = 'plan', id = '', extra = ''] = location.hash.slice(1).split('/').map(decodeURIComponent);
  return { sub, id, extra };
}

// ---------- shared bits ----------
function fmtTime(r) {
  const t = m => m < 60 ? `${m} min` : `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ''}`;
  if (r.slow) return `${t(r.cook || r.time)} slow cook · ${r.prep || 15} min hands-on`;
  return t(r.time || 0);
}
const makes = r => {
  const d = r.dinners || 1, l = r.lunches ?? 0;
  return `${d} dinner${d > 1 ? 's' : ''}${l ? ` + ${l} lunch${l > 1 ? 'es' : ''}` : ''}`;
};
const nightName = (w, d) => `${F.DAYS[d]} ${F.dayDate(w, d).getDate()}`;
const weekSeg = () => `<div class="seg fd-weeks">${[1, 2].map(w =>
  `<label><input type="radio" name="foodWeek" value="${w}" data-change="foodWeek" ${week() === w ? 'checked' : ''}><span>Week ${w} · ${esc(F.weekLabel(w))}</span></label>`).join('')}</div>`;

export function foodView() {
  const { sub, id, extra } = parts();
  if (sub === 'recipe') return `<div class="food">${recipeView(id, extra)}</div>`;
  const cur = ['shop', 'recipes'].includes(sub) ? sub : 'plan';
  const tabs = [['plan', 'Plan'], ['shop', 'Shopping'], ['recipes', 'Recipes']];
  return `<div class="food"><nav class="tabs">${tabs.map(([k, l]) => `<a href="#food/${k}" class="${cur === k ? 'active' : ''}">${l}</a>`).join('')}</nav>
    ${cur === 'shop' ? shopView() : cur === 'recipes' ? recipesView() : planView()}</div>`;
}

// ---------- Plan ----------
function planView() {
  const w = week(), c = F.weekCosts(w), c1 = F.weekCosts(1), c2 = F.weekCosts(2), today = F.todayPos();
  const diff = c.actual - c.estOfEntered;
  const rows = F.DAYS.map((_, d) => {
    const s = F.slot(w, d), r = F.recipe(s.recipeId), dt = F.dayDate(w, d), sp = F.special(dt);
    const isToday = today && today.week === w && today.day === d;
    const special = sp ? `<span class="fd-special">${esc(sp)}</span>` : '';
    let body;
    if (!r || s.kind === 'none') {
      body = `<button class="fd-main" data-action="foodDay" data-w="${w}" data-d="${d}">${special}<b class="fd-nm empty">Nothing planned</b><small>Tap to pick a dinner</small></button>`;
    } else if (s.kind === 'left') {
      body = `<a class="fd-main" href="#food/recipe/${r.id}">${special}<b class="fd-nm left">♻️ Leftovers: ${esc(r.name)}</b>
        <small>Reheat · nothing to buy${F.lunchTomorrow(s) ? ' · <span class="fd-lunch">lunch tomorrow ✓</span>' : ''}</small></a>`;
    } else {
      const act = s.actual != null && s.actual !== '' ? `Actual ${money(+s.actual)}` : 'Actual —';
      body = `<a class="fd-main" href="#food/recipe/${r.id}/${s.id}">${special}<b class="fd-nm">${esc(r.emoji || '🍽️')} ${esc(r.name)}</b>
        <small>${fmtTime(r)} · Est ${money(F.estCost(r))} · ${act}</small>
        <small>${(r.dinners || 1) > 1 ? `<span class="badge fd-badge">Makes ${r.dinners} dinners</span> ` : ''}${F.lunchTomorrow(s) ? '<span class="fd-lunch">Lunch tomorrow ✓</span>' : 'No lunch leftovers'}</small></a>`;
    }
    return `<li class="fd-day ${isToday ? 'today' : ''}">
      <div class="fd-date"><b>${F.DAYS[d]}</b><span>${dt.getDate()}</span>${isToday ? '<em>Today</em>' : ''}</div>
      ${body}
      <button class="fd-more" data-action="foodDay" data-w="${w}" data-d="${d}" aria-label="Change ${F.DAYS_LONG[d]}">⋯</button></li>`;
  }).join('');
  return `${weekSeg()}
  <section class="card fd-totals">
    <div class="stat-row">
      <div class="stat"><small>Estimated</small><b>${money(c.est)}</b><small>${c.meals} cooking night${c.meals === 1 ? '' : 's'}</small></div>
      <div class="stat"><small>Actual</small><b>${c.entered ? money(c.actual) : '—'}</b><small>${c.entered} of ${c.meals} entered</small></div>
      ${c.entered ? `<div class="stat"><small>vs estimate</small><b class="${diff > 0 ? 'neg' : 'pos'}">${money(diff, { sign: true })}</b><small>for those meals</small></div>` : ''}
    </div>
    <p class="fd-fort"><span>Fortnight: estimated <b>${money(c1.est + c2.est)}</b>${c1.entered + c2.entered ? ` · actual so far <b>${money(c1.actual + c2.actual)}</b>` : ''}</span>
      <button class="btn sm ghost" data-action="foodDates">Dates…</button></p>
  </section>
  <ul class="fd-days">${rows}</ul>
  <p class="fd-hint">Tap a dinner for its recipe, or ⋯ to change the night. Put in what a meal really cost on its recipe page.</p>`;
}
function dayMenu(w, d) {
  const s = F.slot(w, d), r = F.recipe(s.recipeId), all = F.slots(), idx = (w - 1) * 7 + d;
  const prev = idx > 0 ? all[idx - 1] : null, pr = prev && F.recipe(prev.recipeId);
  const opts = [];
  if (r) opts.push(`<button class="btn" data-action="foodGo" data-to="food/recipe/${r.id}${s.kind === 'cook' ? '/' + s.id : ''}">📖 Open ${esc(r.name)}</button>`);
  if (pr && !(s.kind === 'left' && s.recipeId === pr.id)) opts.push(`<button class="btn" data-action="foodSetLeft" data-w="${w}" data-d="${d}" data-id="${pr.id}">♻️ Leftovers from ${esc(pr.name)}</button>`);
  if (s.kind !== 'none') opts.push(`<button class="btn" data-action="foodClear" data-w="${w}" data-d="${d}">🚫 Nothing planned (eat out, takeaway…)</button>`);
  openSheet(`${sheetHead(`${F.DAYS_LONG[d]} ${F.fmtDate(F.dayDate(w, d))}`)}
    ${opts.length ? `<div class="btn-col">${opts.join('')}</div>` : ''}
    <h3 class="section-title">Cook something</h3>${recipePicker(w, d)}`);
}
const recipePicker = (w, d) => `<div class="fd-opts">${F.recipes().map(x => `<button class="fd-opt" data-action="foodSetCook" data-w="${w}" data-d="${d}" data-id="${x.id}">
  <span class="fd-em">${esc(x.emoji || '🍽️')}</span><span><b>${esc(x.name)}</b><small>${fmtTime(x)} · Est ${money(F.estCost(x))} · ${makes(x)}</small></span></button>`).join('')}</div>`;
function addToPlanSheet(id) {
  const r = F.recipe(id);
  const weeks = [1, 2].map(w => `<h3 class="section-title">Week ${w} · ${esc(F.weekLabel(w))}</h3><div class="fd-opts">` + F.DAYS.map((_, d) => {
    const s = F.slot(w, d), cur = F.recipe(s.recipeId);
    const now = !cur || s.kind === 'none' ? 'free' : (s.kind === 'left' ? 'leftovers: ' : '') + cur.name;
    return `<button class="fd-opt" data-action="foodSetCook" data-w="${w}" data-d="${d}" data-id="${id}"><span><b>${nightName(w, d)}</b><small>${esc(now)}</small></span></button>`;
  }).join('') + '</div>').join('');
  openSheet(`${sheetHead(`Cook ${r.name} on…`)}${weeks}`);
}
function datesSheet() {
  const hist = S.getState().foodHistory.filter(h => !h.deleted).sort((a, b) => b.id.localeCompare(a.id)).map(h =>
    `<li><span>From ${F.fmtDate(new Date(h.id + 'T00:00'))}</span><span>Est ${money(h.est)}${h.entered ? ` · actual ${money(h.actual)}` : ''}</span></li>`).join('');
  openSheet(`${sheetHead('Fortnight dates')}
    <div class="form"><label class="field"><span>Week 1 starts on (a Monday)</span><input type="date" value="${F.start()}" data-change="foodStart"></label>
    <p class="muted small">Changing it moves the whole plan to those dates, on both phones.</p>
    <div class="btn-col"><button class="btn primary" data-action="foodNext" data-keep="1">Start the next fortnight, same dinners</button>
    <button class="btn" data-action="foodNext" data-keep="0">Start the next fortnight, clear the plan</button></div>
    <p class="muted small">Starting the next fortnight saves this one's costs below and starts the shopping ticks fresh.</p>
    ${hist ? `<h3 class="section-title">Past fortnights</h3><ul class="fd-hist">${hist}</ul>` : ''}</div>`);
}

// ---------- Shopping ----------
function shopView() {
  const w = week(), items = F.shoppingList(w);
  const buy = items.filter(i => i.aisle !== 'staples');
  const left = buy.filter(i => !F.ticked(w, i.key));
  const total = buy.reduce((t, i) => t + i.cost, 0), leftCost = left.reduce((t, i) => t + i.cost, 0);
  const groups = F.AISLES.map(([a, label]) => {
    let list = items.filter(i => i.aisle === a);
    if (!list.length) return '';
    const all = list.length;
    if (ui.hide) list = list.filter(i => !F.ticked(w, i.key));
    const lis = list.map(i => {
      const on = F.ticked(w, i.key);
      const sub = a === 'staples' ? (i.buy ? `about ${money(i.buy)} if you’re out · ` : '') + i.for.join(', ') : i.for.join(', ');
      return `<li class="fd-item ${on ? 'on' : ''}"><button data-action="foodTick" data-k="${esc(i.key)}">
        <span class="fd-box" aria-hidden="true"></span><span class="fd-txt">${esc(i.text)}${sub ? `<small>${esc(sub)}</small>` : ''}</span>
        ${i.cost ? `<span class="fd-price">${money(i.cost)}</span>` : ''}</button>
        ${i.extraId ? `<button class="fd-x" data-action="foodRmExtra" data-id="${i.extraId}" aria-label="Remove ${esc(i.text)}">✕</button>` : ''}</li>`;
    }).join('');
    const body = `<ul class="card list fd-items">${lis || '<li class="fd-none">All ticked off ✓</li>'}</ul>`;
    return a === 'staples'
      ? `<details class="fd-staples"><summary class="section-title"><span>${label}</span><span>${all} things ›</span></summary>${body}</details>`
      : `<h3 class="section-title">${label}</h3>${body}`;
  }).join('');
  const cooks = F.slots().filter(s => s.week === w && s.kind === 'cook' && F.recipe(s.recipeId));
  return `${weekSeg()}
  <section class="card fd-shophead">
    <div><b>${left.length} of ${buy.length}</b> things left to get</div>
    <div class="muted">About <b>${money(leftCost)}</b> left of ${money(total)}</div>
    <div class="btn-row"><button class="btn sm" data-action="foodHide">${ui.hide ? 'Show ticked' : 'Hide ticked'}</button>
    <button class="btn sm" data-action="foodUntick">Untick all</button></div>
  </section>
  <form class="fd-addx" data-form="foodExtra"><input name="t" placeholder="Add something, e.g. Milk 2L $3.50" autocomplete="off"><button class="btn primary">Add</button></form>
  ${cooks.length ? groups : '<p class="empty">Nothing planned to cook this week. Pick dinners on the Plan tab and their ingredients appear here.</p>'}
  <p class="fd-hint">For: ${cooks.map(s => `${F.DAYS[s.day]} ${esc(F.recipe(s.recipeId).name)}`).join(' · ') || '—'}. Leftover nights need nothing new. Prices are rough Coles/Woolies estimates.</p>`;
}

// ---------- Recipes ----------
const FILTERS = ['All', 'In the plan', 'Quick', 'Rice', 'Curry', 'Salad', 'Weekend'];
function recipeList() {
  const q = ui.q.toLowerCase(), f = ui.filter;
  let list = F.recipes().filter(r => !q || r.name.toLowerCase().includes(q) || (r.ingredients || []).some(i => i.n?.toLowerCase().includes(q)));
  if (f === 'In the plan') list = list.filter(r => F.plannedNights(r.id).length);
  else if (f === 'Quick') list = list.filter(r => !r.slow && r.time <= 45);
  else if (f !== 'All') list = list.filter(r => (r.tags || []).includes(f));
  return list.map(r => {
    const nights = F.plannedNights(r.id).map(s => `Wk ${s.week} ${nightName(s.week, s.day)}`);
    return `<li><a href="#food/recipe/${r.id}"><span class="fd-em">${esc(r.emoji || '🍽️')}</span><span class="fd-rb"><b>${esc(r.name)}</b>
      <small>${fmtTime(r)} · Est ${money(F.estCost(r))} · ${makes(r)}</small>
      ${nights.length ? `<small class="fd-planned">In the plan: ${nights.join(', ')}</small>` : ''}</span></a></li>`;
  }).join('') || '<li class="empty">No recipes match.</li>';
}
function recipesView() {
  return `<input type="search" id="food-q" class="fd-search" placeholder="Search recipes or ingredients" value="${esc(ui.q)}">
  <div class="chips fd-filters">${FILTERS.map(x => `<label class="chip"><input type="radio" name="foodFilter" value="${x}" data-change="foodFilter" ${ui.filter === x ? 'checked' : ''}><span>${x}</span></label>`).join('')}</div>
  <button class="btn primary block" data-action="foodNew">＋ Add a recipe</button>
  <ul class="fd-rlist" id="food-list">${recipeList()}</ul>
  <p class="fd-hint">${F.recipes().length} recipes in your food bank.</p>`;
}
function recipeView(id, slotId) {
  const r = F.recipe(id);
  if (!r) return `<p class="empty">That recipe has been deleted. <a href="#food/recipes">Back to recipes</a></p>`;
  const est = F.estCost(r), nights = F.plannedNights(id);
  const ings = (r.ingredients || []).map(i => {
    if (i.h) return `<li class="h">${esc(i.h)}</li>`;
    const full = F.fmtIng(i), qty = i.q == null ? '' : full.slice(0, full.length - i.n.length).trim();
    return `<li><span><b>${esc(qty)}</b> ${esc(i.n)}${i.p ? `<span class="fd-prep">, ${esc(i.p)}</span>` : ''}</span>${i.a === 'staples' ? '<span class="badge">pantry</span>' : i.c ? `<span class="fd-price">${money(+i.c)}</span>` : ''}</li>`;
  }).join('');
  const steps = (r.steps || []).map((st, k) => {
    const uses = F.stepUses(r, st);
    return `<li class="${ui.done.has(id + k) ? 'done' : ''}" data-action="foodStep" data-k="${id + k}"><p>${esc(st.t)}${uses.length ? ` <span class="fd-uses">(${esc(uses.join(', '))})</span>` : ''}</p></li>`;
  }).join('');
  const actual = nights.length ? nights.map(s => `<label class="fd-act ${s.id === slotId ? 'this' : ''}"><span>Actual cost, Wk ${s.week} ${nightName(s.week, s.day)}</span>
      <input type="number" inputmode="decimal" step="0.01" min="0" placeholder="$ —" data-change="foodActual" data-slot="${s.id}" value="${s.actual ?? ''}"></label>`).join('')
    : `<p class="muted small">Not in this fortnight’s plan.</p>`;
  return `<button class="btn ghost sm fd-back" data-action="foodBack">‹ Back</button>
  <article class="fd-recipe">
    <header class="fd-hero"><span class="fd-big">${esc(r.emoji || '🍽️')}</span><h2>${esc(r.name)}</h2>
      <div class="fd-facts"><span>⏱ <b>${fmtTime(r)}</b></span>${r.prep && !r.slow ? `<span>Prep ${r.prep} · Cook ${r.cook || r.time - r.prep} min</span>` : ''}<span>🍽 ${makes(r)}</span></div>
      ${(r.tags || []).length ? `<div>${r.tags.map(t => `<span class="badge">${esc(t)}</span>`).join('')}</div>` : ''}</header>
    <section class="card fd-cost">
      <div class="fd-estline"><span>Estimated cost</span><b>${money(est)}</b></div>
      ${(r.dinners || 1) > 1 ? `<p class="muted small">${money(est / r.dinners)} a dinner, lunches included.</p>` : ''}
      ${actual}
      <button class="btn block" data-action="foodAddToPlan" data-id="${id}">${nights.length ? 'Cook it another night too' : '＋ Add to the plan'}</button>
    </section>
    ${r.kids ? `<aside class="fd-kids"><b>For the kids</b> ${esc(r.kids)}</aside>` : ''}
    <h3 class="section-title">Ingredients</h3><ul class="card list fd-ings">${ings}</ul>
    <h3 class="section-title">Method</h3><ol class="fd-steps">${steps}</ol>
    <p class="fd-hint">Tap a step to grey it out as you go.</p>
    ${r.notes ? `<aside class="fd-notes"><b>Notes</b> ${esc(r.notes)}</aside>` : ''}
    <div class="btn-row"><button class="btn" data-action="foodEdit" data-id="${id}">Edit recipe</button>
    ${nights.length ? `<button class="btn" data-action="foodUnplan" data-id="${id}">Take out of the plan</button>` : ''}
    <button class="btn danger" data-action="foodDelete" data-id="${id}">Delete</button></div>
  </article>`;
}

// ---------- Add / edit a recipe (a sheet, like C.A.S.H's other forms) ----------
const TAGS = ['Quick', 'Rice', 'Curry', 'Salad', 'Pasta', 'Weekend', 'Big batch', 'Cheap'];
function editSheet(id) {
  const r = id ? F.recipe(id) : null;
  const v = r || { name: '', emoji: '🍽️', time: 30, prep: '', dinners: 1, lunches: 1, tags: [], ingredients: [], steps: [], kids: '', notes: '' };
  const sel = (name, max, val, min = 0) => `<select name="${name}">${Array.from({ length: max - min + 1 }, (_, k) => k + min).map(n => `<option ${n === +val ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
  openSheet(`${sheetHead(r ? 'Edit recipe' : 'Add a recipe')}
  <form class="form fd-editor" data-form="foodRecipe" data-id="${esc(id || '')}">
    ${r ? '' : `<details class="fd-paste"><summary>Paste a whole recipe from a website</summary>
      <textarea id="food-paste" rows="6" placeholder="Paste the ingredients and method together; they get sorted into the boxes below."></textarea>
      <button type="button" class="btn sm" data-action="foodSortPaste">Sort it into ingredients and method</button></details>`}
    <div class="row-icon"><label class="field grow"><span>Name</span><input name="name" required value="${esc(v.name)}" placeholder="e.g. Chicken fried rice"></label>
      <label class="field fd-emo"><span>Emoji</span><input name="emoji" value="${esc(v.emoji || '')}" maxlength="4"></label></div>
    <div class="fd-grid3"><label class="field"><span>Total time (min)</span><input name="time" type="number" inputmode="numeric" min="1" value="${esc(v.time)}"></label>
      <label class="field"><span>Dinners it makes</span>${sel('dinners', 3, v.dinners || 1, 1)}</label>
      <label class="field"><span>Lunches it leaves</span>${sel('lunches', 3, v.lunches ?? 1)}</label></div>
    <label class="field"><span>Prep time (min, optional)</span><input name="prep" type="number" inputmode="numeric" min="0" value="${esc(v.prep ?? '')}"></label>
    <div class="field"><span>Tags</span><div class="chips">${TAGS.map(t => `<label class="chip"><input type="checkbox" name="tags" value="${t}" ${(v.tags || []).includes(t) ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div></div>
    <label class="field"><span>Ingredients: one per line. Add a price with $ to count it (“500g beef mince $7”). A line ending in “:” is a heading.</span>
      <textarea name="ings" rows="10" placeholder="500g beef mince $7&#10;1 brown onion, diced $0.60&#10;2 tbsp soy sauce">${esc((v.ingredients || []).map(F.ingredientLine).join('\n'))}</textarea>
      <small class="muted" id="food-est"></small></label>
    <label class="field"><span>Method: one step per line. Each step shows its amounts beside it.</span>
      <textarea name="steps" rows="8" placeholder="Mix the flour and seasoning in a bowl&#10;Beat the eggs in a second bowl">${esc((v.steps || []).map(s => s.t).join('\n'))}</textarea></label>
    <label class="field"><span>For the kids (optional)</span><textarea name="kids" rows="2">${esc(v.kids || '')}</textarea></label>
    <label class="field"><span>Notes (optional)</span><textarea name="notes" rows="2">${esc(v.notes || '')}</textarea></label>
    <label class="field"><span>Estimated cost override (optional: blank adds up the $ prices)</span><input name="est" type="number" inputmode="decimal" step="0.01" min="0" value="${esc(v.estOverride ?? '')}"></label>
    <button class="btn primary big">${r ? 'Save changes' : 'Save recipe'}</button>
  </form>`, { wide: true, onMount: liveEstimate });
}
function liveEstimate() {
  const ta = document.querySelector('.fd-editor [name=ings]'), out = $('#food-est');
  if (!ta || !out) return;
  const ings = ta.value.split('\n').map(F.parseIngredient).filter(Boolean);
  out.textContent = `${ings.filter(i => !i.h).length} ingredients · prices add up to ${money(F.estCost({ ingredients: ings }))} (pantry basics like oil and sauces aren’t counted).`;
}
function saveRecipe(form) {
  const fd = new FormData(form), id = form.dataset.id;
  const old = id ? F.recipe(id) : null;
  const oldIng = new Map((old?.ingredients || []).filter(i => !i.h).map(i => [i.n.toLowerCase(), i]));
  const ingredients = fd.get('ings').split('\n').map(F.parseIngredient).filter(Boolean).map(i => {
    const o = !i.h && oldIng.get(i.n.toLowerCase());
    return o ? { ...i, a: o.a, ...(o.b ? { b: o.b } : {}) } : i;
  });
  const texts = fd.get('steps').split('\n').map(F.cleanLine).filter(l => l && !/^step\s*\d+[:.]?$/i.test(l));
  const steps = F.linkSteps(ingredients, texts).map(s => old?.steps?.find(x => x.t === s.t) || s);
  const time = +fd.get('time') || 30, prep = fd.get('prep') === '' ? null : +fd.get('prep');
  const rec = {
    ...(old || { id: S.uid() }),
    name: fd.get('name').trim() || 'Untitled recipe', emoji: fd.get('emoji').trim() || '🍽️',
    time, prep, cook: prep != null ? Math.max(0, time - prep) : null,
    dinners: +fd.get('dinners'), lunches: +fd.get('lunches'), tags: fd.getAll('tags'),
    ingredients, steps, kids: fd.get('kids').trim(), notes: fd.get('notes').trim(),
    estOverride: fd.get('est') === '' ? null : +fd.get('est'),
  };
  if (old?.slow && time === old.time) Object.assign(rec, { slow: true, cook: old.cook, prep: old.prep });
  else delete rec.slow;
  F.stamp(rec);
  const list = S.getState().foodRecipes, i = list.findIndex(x => x.id === rec.id);
  if (i >= 0) list[i] = rec; else list.push(rec);
  S.save();
  toast(old ? 'Recipe saved' : 'Added to your recipes');
  go('#food/recipe/' + rec.id);
}

// ---------- taps, forms and changes (merged into C.A.S.H's own handlers) ----------
const night = el => [+el.dataset.w, +el.dataset.d];
export const actions = {
  foodGo: el => go('#' + el.dataset.to),
  foodBack: () => (history.length > 1 ? history.back() : (location.hash = '#food/recipes')),
  foodDay: el => dayMenu(...night(el)),
  foodSetCook: el => {
    const [w, d] = night(el);
    const filled = F.planCook(w, d, el.dataset.id);
    closeSheet();
    toast(`${F.recipe(el.dataset.id).name} on ${nightName(w, d)}${filled.length ? `; ${filled.map(s => F.DAYS[s.day]).join(', ')} set to leftovers` : ''}`);
  },
  foodSetLeft: el => { F.planLeftovers(...night(el), el.dataset.id); closeSheet(); },
  foodClear: el => { F.clearNight(...night(el)); closeSheet(); },
  foodAddToPlan: el => addToPlanSheet(el.dataset.id),
  foodUnplan: el => {
    F.slots().filter(s => s.recipeId === el.dataset.id).forEach(s => F.clearNight(s.week, s.day));
    toast('Taken out of the plan, and off the shopping list');
  },
  foodDelete: el => {
    const r = F.recipe(el.dataset.id);
    if (!confirm(`Delete ${r.name}? It comes out of your recipe bank${F.plannedNights(r.id).length ? ' and off the plan' : ''}, on both phones.`)) return;
    F.deleteRecipe(r.id);
    toast('Recipe deleted');
    location.hash = '#food/recipes';
  },
  foodStep: el => { const k = el.dataset.k; ui.done.has(k) ? ui.done.delete(k) : ui.done.add(k); el.classList.toggle('done'); },
  foodTick: el => F.toggleTick(week(), el.dataset.k),
  foodRmExtra: el => F.removeExtra(el.dataset.id),
  foodHide: () => { ui.hide = !ui.hide; try { localStorage.setItem('cash.foodHide', ui.hide ? '1' : '0'); } catch {} rerender(); },
  foodUntick: () => F.clearTicks(week()),
  foodNew: () => editSheet(null),
  foodEdit: el => editSheet(el.dataset.id),
  foodSortPaste: () => {
    const { ing, steps } = F.splitPasted($('#food-paste').value);
    document.querySelector('.fd-editor [name=ings]').value = ing.join('\n');
    document.querySelector('.fd-editor [name=steps]').value = steps.join('\n');
    document.querySelector('.fd-paste').open = false;
    liveEstimate();
    toast(`Sorted: ${ing.length} ingredient lines, ${steps.length} steps. Check them over.`);
  },
  foodDates: () => datesSheet(),
  foodNext: el => {
    F.startNextFortnight(el.dataset.keep === '1');
    ui.week = 1; sessionStorage.setItem('cash.foodWeek', 1);
    closeSheet(); toast('New fortnight started');
  },
};
export const forms = {
  foodExtra: (d, f) => {
    if (!d.t?.trim()) return;
    F.addExtra(week(), d.t.trim());
    document.querySelector('.fd-addx input')?.focus();
  },
  foodRecipe: (d, f) => saveRecipe(f),
};
export const changes = {
  foodWeek: el => { ui.week = +el.value; sessionStorage.setItem('cash.foodWeek', ui.week); rerender(); },
  foodFilter: el => { ui.filter = el.value; $('#food-list').innerHTML = recipeList(); },
  foodActual: el => {
    const s = F.slots().find(x => x.id === el.dataset.slot);
    F.stamp(Object.assign(s, { actual: el.value === '' ? null : Math.round(+el.value * 100) / 100 }));
    S.save();
    toast(el.value === '' ? 'Actual cost cleared' : `Saved: ${money(+el.value)}`);
  },
  foodStart: el => { if (el.value) { F.setStart(el.value); S.save(); } },
};

document.addEventListener('input', e => {
  if (e.target.id === 'food-q') { ui.q = e.target.value; $('#food-list').innerHTML = recipeList(); }
  else if (e.target.name === 'ings' && e.target.closest('.fd-editor')) liveEstimate();
});
// Pasting a whole recipe straight into the ingredients box sorts the method out too.
document.addEventListener('paste', e => {
  if (e.target.name !== 'ings' || !e.target.closest('.fd-editor')) return;
  const text = e.clipboardData?.getData('text') || '';
  if (!/^\s*(method|instructions|directions|steps)\b/im.test(text)) return;
  e.preventDefault();
  const { ing, steps } = F.splitPasted(text);
  e.target.value = ing.join('\n');
  const st = document.querySelector('.fd-editor [name=steps]');
  if (!st.value.trim()) st.value = steps.join('\n');
  liveEstimate();
  toast('Sorted the method into its own box');
});
