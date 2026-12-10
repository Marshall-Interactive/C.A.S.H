// Puts the starter recipes and first fortnight in, the first time C.A.S.H runs
// with the Food tab. Called from the store's migrate step.
import { SEED_RECIPES, SEED_PLAN, SEED_START, SEED_TS } from './recipes.js';

export const FOOD_COLLS = ['foodRecipes', 'foodPlan', 'foodTicks', 'foodExtras', 'foodHistory'];

export function ensureFood(s) {
  if (!s.foodRecipes) {
    s.foodRecipes = SEED_RECIPES.map(r => ({ ...r, updatedAt: SEED_TS }));
    s.foodPlan = SEED_PLAN.map(p => ({ ...p, updatedAt: SEED_TS }));
  }
  FOOD_COLLS.forEach(k => { s[k] ||= []; });
  s.settings.foodStart ||= SEED_START;
  return s;
}
