// Puts the starter recipes and first fortnight in, the first time C.A.S.H runs
// with the Food tab, and updates them on phones that already have them when the
// starter recipes change. Called from the store's migrate step on every load.
import { SEED_RECIPES, SEED_PLAN, SEED_START, SEED_TS, SEED_VERSION, SEED_V2_TS } from './recipes.js';

// foodShops: shopping receipts, kept apart from C.A.S.H's payments so bank CSVs never double up.
export const FOOD_COLLS = ['foodRecipes', 'foodPlan', 'foodTicks', 'foodExtras', 'foodHistory', 'foodShops'];

export function ensureFood(s) {
  if (!s.foodRecipes) {
    s.foodRecipes = SEED_RECIPES.map(r => ({ ...r, updatedAt: SEED_TS }));
    s.foodPlan = SEED_PLAN.map(p => ({ ...p, updatedAt: SEED_TS }));
    s.settings.foodSeed = SEED_VERSION;
  }
  FOOD_COLLS.forEach(k => { s[k] ||= []; });
  s.settings.foodStart ||= SEED_START;

  // Version 2: the san choy bow (water chestnuts) is replaced by pork bulgogi bowls,
  // wherever it's planned. The change is stamped just newer than the record it
  // replaces (and no earlier than the release), so both phones make the same change
  // and anything edited later still wins.
  if ((s.settings.foodSeed || 1) < 2) {
    const ts = r => Math.max((r.updatedAt || 0) + 1, SEED_V2_TS);
    if (!s.foodRecipes.some(r => r.id === 'porkbulgogi')) {
      s.foodRecipes.push({ ...SEED_RECIPES.find(r => r.id === 'porkbulgogi'), updatedAt: SEED_V2_TS });
    }
    const old = s.foodRecipes.find(r => r.id === 'sanchoy' && !r.deleted);
    if (old) Object.assign(old, { deleted: true, updatedAt: ts(old) });
    s.foodPlan.forEach(p => { if (p.recipeId === 'sanchoy') Object.assign(p, { recipeId: 'porkbulgogi', actual: null, updatedAt: ts(p) }); });
    s.settings.foodSeed = 2;
  }
  return s;
}
