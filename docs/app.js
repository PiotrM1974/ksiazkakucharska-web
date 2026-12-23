const stepDeviceRules = [
  ['AIR_FRYER', /air[ -]?fryer|frytkown|tefal easy fry/i],
  ['OVEN', /piekarnik|oven/i],
  ['PAN', /pateln|wok|pan/i],
  ['GRILL', /grill/i],
  ['MICROWAVE', /mikrofal|microwave/i],
  ['MULTICOOKER', /multicooker|instant pot/i],
  ['PRESSURE_COOKER', /pressure cooker|szybkowar/i],
  ['STEAMER', /steamer|parowar/i],
  ['NO_COOKING', /bez gotowania|no-cook/i],
];
const deviceLabels = {
  POT:'Garnek', PAN:'Patelnia', OVEN:'Piekarnik', AIR_FRYER:'Airfryer', MULTICOOKER:'Multicooker',
  PRESSURE_COOKER:'Szybkowar', STEAMER:'Parowar', GRILL:'Grill', MICROWAVE:'Kuchenka mikrofalowa',
  NO_COOKING:'Bez gotowania'
};
const deviceKind = variant => stepDeviceRules.find(([,rule])=>rule.test(variant.device))?.[0] ?? 'POT';
const deviceLabel = variant => deviceLabels[deviceKind(variant)];
function stagedCategory(name) {
  const {categories} = window.CATALOG_RULES;
  const key=String(name??'').trim().toLowerCase();
  return categories[key] ?? categories[key.split(' ')[0]] ?? 'Dania główne';
}
function stagedIngredient(item) {
  const {units,sizes,qualifiers}=window.CATALOG_RULES;
  const raw=String(item.unit??'').trim();
  const tokens=raw.toLowerCase().split(/[,;:\s]+/);
  const [first,second]=tokens;
  let unit='', detail=raw;
  if (/^do smaku(?:[,;]|$)/i.test(raw)) {
    unit='do smaku';
    detail=raw.slice(8).replace(/^[,;\s]+/,'');
  } else if (Object.hasOwn(units,first)) {
    unit=units[first];
    detail=raw.slice(first.length).replace(/^[,;:\s]+/,'');
  } else if ((sizes.includes(first)||qualifiers.includes(first)) && Object.hasOwn(units,second)) {
    unit=units[second];
  } else if (sizes.includes(first) && (!second||second==='lub')) unit='szt.';
  return {name:item.name, quantity:item.quantity == null ? null : String(item.quantity), unit,
    preparation:[...new Set([item.preparation,detail].filter(Boolean))].join(', ') || null, optional:Boolean(item.optional)};
}
const stepPhotos = new Map();
for (const photo of window.STEP_PHOTO_ASSIGNMENTS ?? []) {
  const key = [photo.recipeId, photo.deviceKind, photo.stepIndex, photo.variantId ?? ''].join('|');
  const assignments = stepPhotos.get(key) ?? [];
  if (!assignments.some(item => item.path === photo.path)) assignments.push(photo);
  stepPhotos.set(key, assignments);
}
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const STORAGE = {
  favorites: 'ksiazka-kucharska-web:favorites',
  pantry: 'ksiazka-kucharska-web:pantry',
  shopping: 'ksiazka-kucharska-web:shopping',
};
const readStorage = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};
const saveStorage = (key, value) => localStorage.setItem(key, JSON.stringify(value));
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const fmt = value => Number(value).toLocaleString('pl-PL');

let recipes = [];
let favorites = new Set(readStorage(STORAGE.favorites, []));
let pantry = readStorage(STORAGE.pantry, []);
let matchServings = 2;
let pantryScroll = 0;
let savedRemoval = null;
let stockDraft = {name:'',quantity:'',editing:null};
let shopping = pantryMatcher.shoppingList(readStorage(STORAGE.shopping, []));
let view = 'recipes';
let selectedId = null;
let selectedVariantId = null;
let servings = null;
let detailOpen = false;
let detailHistoryState = false;
let ingredientWeights = {};
let cookRecipe = null;
let cookVariant = null;
let cookStepIndex = 0;
let timerInterval = null;
const clock = new KitchenClock();

const totalMinutes = recipe => recipe.preparationMinutes + recipe.cookingMinutes;
const currentRecipe = () => recipes.find(recipe => recipe.id === selectedId) ?? recipes[0];
const selectedVariant = recipe => recipe?.preparationVariants.find(item => item.id === selectedVariantId) ?? recipe?.preparationVariants[0];

function uniqueSorted(values) { return [...new Set(values)].sort((a, b) => a.localeCompare(b, 'pl')); }
function recipePhoto(recipe) {
  const path = recipe.mediaSources?.find(media => media.localPath)?.localPath;
  return path && /^recipes\/[a-z0-9-]+\.(?:png|jpe?g|webp)$/i.test(path) ? `assets/${path}` : null;
}
function fillSelect(id, values) {
  const select = $(id);
  for (const value of uniqueSorted(values)) {
    const option = document.createElement('option'); option.value = value; option.textContent = value; select.append(option);
  }
}
function forCatalog(recipe) {
  recipe = withCatalogCalories(recipe);
  if (recipe.id === 'bonus-airfryer-lemon-drizzle-cake') {
    recipe = {...recipe, preparationVariants:[...recipe.preparationVariants].sort((a,b)=>a.temperatureCelsius-b.temperatureCelsius)};
  }
  const air = recipe.preparationVariants.filter(v => stepDeviceRules[0][1].test(v.device));
  if (recipe.id === 'polish-pierogi-ruskie-01') {
    return {...recipe, cuisines: [...new Set([...recipe.cuisines, 'Ukraińska'])]};
  }
  if (!air.length) return recipe;
  return {...recipe,
    description: recipe.description.replace(/(?: dla urządzenia)? EY8328E0/g, ''),
    preparationVariants: recipe.preparationVariants.map(v => air.includes(v) ? {
      ...v, device: 'Airfryer', deviceModel: null,
      title: air.length > 1 && v.temperatureCelsius ? `Airfryer · ${v.temperatureCelsius}°C` : 'Airfryer'
    } : v)
  };
}
function timeLabel(recipe) {
  const batch = recipe.preparationVariants.some(v=>v.settings?.some(x=>x.name==='Kolejna partia'));
  return totalMinutes(recipe)+' min'+(batch?' · 1 partia':'');
}
function yolkHint(item,scale) {
  if (Math.abs((Number(item.quantity)*scale)%1-0.5)>=1e-6 || !Number(item.quantity)) return '';
  if (/żółtk/i.test(item.name)) return ' Roztrzep ostatnie żółtko i odmierz połowę.';
  return /^(jajka|jaja|jajko)$/i.test(item.name) ? ' Roztrzep ostatnie jajko i odmierz połowę.' : '';
}
function variantLabel(v,recipe) {
  if (recipe?.id === 'bonus-airfryer-lemon-drizzle-cake')
    return v.temperatureCelsius === 150 ? 'Airfryer · 150°C · 2 partie po 35 min' : 'Airfryer · 160°C · 1 forma · 60–70 min';
  return v.device === 'Airfryer' || v.title === v.device ? v.title : `${v.title} · ${v.device}`;
}
function timeNote(recipe, variant) {
  if (variant?.device !== 'Airfryer') return 'Czas pochodzi z wybranego wariantu. Przy zmianie masy lub grubości sprawdź stopień wypieczenia według wskazówek urządzenia.';
  const weighed = recipe.ingredients.some((item, index) => item.unit === 'szt.' && Number(ingredientWeights[index]) > 0);
  const poultry = recipe.ingredients.some(item => /kurczak|dr[oó]b/i.test(item.name));
  return 'Nazwy programów i czas pieczenia zależą od modelu. Sprawdź potrawę przed końcem podanego czasu.' +
    (weighed ? ' Waga sztuki nie zmienia czasu automatycznie.' : '') +
    (poultry ? ' Drób sprawdź termometrem – co najmniej 74°C.' : '');
}
function initFilters() {
  fillSelect('#cuisine-filter', recipes.flatMap(r => r.cuisines));
  fillSelect('#category-filter', recipes.map(r => r.category));
  fillSelect('#device-filter', recipes.flatMap(r => r.preparationVariants.map(deviceLabel)));
}
const symbols = {
  Camera:"M3 6H7L9 3H15L17 6H21Q22 6 22 8V19Q22 21 20 21H4Q2 21 2 19V8Q2 6 3 6 M16 13A4 4 0 1 1 8 13A4 4 0 1 1 16 13",
  Filter:"M2 4H22L15 12V19L9 22V12Z",
  Bowl:"M2 11H22Q21 19 14 20H10Q3 19 2 11 M8 21H16 M7 8Q9 6 7 3 M12 8Q14 6 12 3 M17 8Q19 6 17 3",
  Cake:"M3 11H21V21H3Z M3 15Q6 18 9 15Q12 18 15 15Q18 18 21 15 M12 11V7 M12 2Q16 6 12 7Q8 6 12 2",
  Leaf:"M5 19Q-2 5 21 3Q22 23 5 19 M3 22L15 10 M9 16V10 M9 16H15",
  Sun:"M2 17H22 M6 21H18 M6 17A6 6 0 0 1 18 17 M12 3V7 M4 7L6 9 M20 7L18 9 M1 12L3 13 M23 12L21 13",
  Moon:"M20.5 14.5A9 9 0 0 1 9.5 3.5A9 9 0 1 0 20.5 14.5Z M17 3V9 M14 6H20",
  Skewer:"M3 21L6 18 M18 6L21 3 M4 15L9 10L14 15L9 20Z M10 9L15 4L20 9L15 14Z",
  "Pot": "M3 10H21V16Q21 20 17 20H7Q3 20 3 16Z M1 10H23 M5 7H19 M9 4H15 M1 13H3 M21 13H23",
  "Home": "M3 10L12 3L21 10V21H15V14H9V21H3Z",
  "Book": "M12 6Q8 3 2 5V20Q8 18 12 21Q16 18 22 20V5Q16 3 12 6V21",
  "Jar": "M6 3H18V6H6Z M7 6Q7 8 5 10V19Q5 21 7 21H17Q19 21 19 19V10Q17 8 17 6 M5 12H19 M5 17H19",
  "Cart": "M2 5H5L8 16H19L22 8H6 M10 20A1 1 0 1 1 8 20A1 1 0 1 1 10 20 M19 20A1 1 0 1 1 17 20A1 1 0 1 1 19 20",
  "Settings": "M3 6H7 M11 6H21 M3 18H14 M18 18H21 M11 6A2 2 0 1 1 7 6A2 2 0 1 1 11 6 M18 18A2 2 0 1 1 14 18A2 2 0 1 1 18 18",
  "Heart": "M12 21L3.8 12.6C-1 7 6 0 12 6.4C18 0 25 7 20.2 12.6Z",
  "Search": "M17 10A7 7 0 1 1 3 10A7 7 0 1 1 17 10 M15 15L21 21",
  "Back": "M20 12H4 M11 5L4 12L11 19",
  "Next": "M4 12H20 M13 5L20 12L13 19",
  "Clock": "M21 12A9 9 0 1 1 3 12A9 9 0 1 1 21 12 M12 6V12L16 14",
  "People": "M12 8A4 4 0 1 1 4 8A4 4 0 1 1 12 8 M2 21V19Q2 15 8 15Q14 15 14 19V21 M16 4Q22 8 16 12 M17 15Q22 16 22 21",
  "Star": "M12 2L15 9L22 10L17 15L18 22L12 18L6 22L7 15L2 10L9 9Z",
  "Close": "M5 5L19 19 M19 5L5 19",
  "Fire": "M9 3Q17 6 16 13L19 9Q25 21 12 22Q1 21 5 11Q10 8 9 3Z",
};
function icon(name) {
  return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${symbols[name]}"/></svg>`;
}
$$('[data-icon]').forEach(node => node.innerHTML = icon(node.dataset.icon));
const ideas = ['japanese-souffle-pancakes-01','italian-spaghetti-carbonara-01','greek-salad','japanese-cheats-ramen-01',
  'italian-tiramisu-classic-01','italian-tomato-bruschetta-01','bbc-real-tomato-soup','italian-pizza-margherita-01'];
let slide = 0;
function renderFeature() {
  const picks = ['italian-spaghetti-puttanesca-01','italian-potato-frittata-01','american-pancakes']
      .map(id => recipes.find(r => r.id === id)).filter(Boolean);
  if (!picks.length) { $('#intro').hidden = true; return; }
  slide = (slide + picks.length) % picks.length;
  const r = picks[slide];
  $('#feature').innerHTML = `<img class="feature-photo" src="${recipePhoto(r)}" alt="" fetchpriority="high">
    <div class="feature-copy"><div class="feature-label">${icon('Star')} Polecamy</div>
    <h1>${escapeHTML(r.title)}</h1>
    <div class="feature-meta">${icon('Clock')} ${timeLabel(r)} ${icon('People')} Porcje: ${r.servings}</div>
    <button class="primary-button" data-recipe="${escapeHTML(r.id)}">Zobacz przepis ${icon('Next')}</button></div>`;
  $('#feature-dots').innerHTML = picks.map((_,i) => `<i class="${i===slide?'current':''}"></i>`).join('');
}
function updateFilters() {
  const marks = {'Śniadania':'Sun','Zupy':'Bowl','Sałatki':'Leaf','Dania główne':'Pot','Kolacje':'Moon','Przekąski':'Skewer','Desery':'Cake','Wypieki':'Cake'};
  const category = $('#category-filter').value;
  const options = ['','Śniadania','Zupy','Dania główne','Kolacje','Sałatki','Desery','Przekąski','Wypieki','Dodatki','Napoje','Przetwory'];
  if (!options.includes(category)) options.push(category);
  $('#category-tabs').innerHTML = options.filter(s => !s || recipes.some(r => r.category===s)).map(s =>
    `<button data-category="${escapeHTML(s)}" aria-pressed="${s===category}">${marks[s] ? icon(marks[s]) : ''}${escapeHTML(s || 'Wszystkie')}</button>`).join('');
  const count = $$('#filters select').filter(s=>s.value).length;
  $('#filter-toggle').classList.toggle('has-filter', count>0);
  $('#filter-toggle').lastChild.textContent = count ? 'Filtry ('+count+')' : 'Filtry';
  $('#clear-filters').hidden = !count && !$('#search').value;
}
function toggleFilters(show) {
  $('#filters').classList.toggle('hidden', !show);
  $('#filter-toggle').setAttribute('aria-expanded', String(show));
}
$('#filter-toggle').onclick = () => {
  const show = $('#filters').classList.contains('hidden');
  toggleFilters(show);
  if (show) $('#section-heading').scrollIntoView({block:'start'});
};
$('#show-results').onclick = () => {
  toggleFilters(false);
  $('#filter-toggle').focus({preventScroll:true});
  $('#section-heading').scrollIntoView({block:'start'});
};
$('#category-tabs').onclick = e => {
  const button = e.target.closest('[data-category]');
  if (!button) return;
  $('#category-filter').value = button.dataset.category;
  renderRecipes();
};
function setView(next) {
  $('#shortcuts').hidden = next !== 'recipes';
  detailOpen = false;
  detailHistoryState = false;
  document.body.classList.remove('recipe-detail-open');
  view = next;
  $$('.nav-item').forEach(button => button.classList.toggle('active', button.dataset.view === next));
  toggleFilters(false);
  $('#section-heading').classList.remove('hidden');
  $('#category-tabs').classList.toggle('hidden', next === 'pantry' || next === 'shopping');

  $('#intro').classList.toggle('hidden', next !== 'recipes');
  $('#workspace').classList.toggle('utility-mode', next === 'pantry' || next === 'shopping');
  $('#recipe-tools').classList.toggle('hidden', next === 'pantry' || next === 'shopping');
  $('#recipe-content').classList.toggle('hidden', next === 'pantry' || next === 'shopping');
  $('#utility-view').classList.toggle('hidden', next !== 'pantry' && next !== 'shopping');

  $('#view-title').textContent = next === 'favorites' ? 'Ulubione przepisy' : next === 'pantry' ? 'Spiżarnia' : next === 'shopping' ? 'Lista zakupów' : 'Co dziś gotujemy?';

  if (next === 'pantry' || next === 'shopping') renderUtility(); else renderRecipes();
  window.scrollTo({top:0, behavior:'smooth'});
}
const searchKey = text => text.toLocaleLowerCase('pl').replaceAll('ł','l').normalize('NFD').replace(/\p{Mn}+/gu,'').replace(/air[ -]+fryer/g,'airfryer').trim();
const searchWords = new WeakMap();
const mealKeywords = {'Śniadania':'śniadanie','Dania główne':'obiady','Kolacje':'kolacja kolację','Przekąski':'przekąska przekąskę'};
function matchesNutrition(recipe, {protein, energy, daily}) {
  if ((protein || energy || daily) && recipe.needsNutritionReview) return false;
  const {kcalPerServing:kcal, proteinPerServing:grams} = recipe;
  if (daily && !(kcal > 0 && kcal <= Math.floor(Number(daily)/3))) return false;
  if (energy) {
    if (!(kcal > 0) || energy !== (kcal <= 400 ? 'light' : kcal <= 600 ? 'medium' : 'large')) return false;
  }
  if (!protein) return true;
  if (!(grams > 0) || !Number.isFinite(grams) || (kcal != null && grams * 4 > kcal)) return false;
  if (protein === 'grams25') return grams >= 25;
  return kcal > 0 && grams * 400 >= kcal * (protein === 'high' ? 20 : 12);
}
function recipeMatches(recipe, tokens, filters) {
  const {cuisine, category, device, time:maxTime} = filters;
  if (!searchWords.has(recipe)) searchWords.set(recipe,searchKey([recipe.title, recipe.category, mealKeywords[recipe.category], recipe.description, ...recipe.cuisines, ...recipe.preparationVariants.map(deviceLabel), ...recipe.ingredients.map(i=>i.name)].join(' ')));
  return matchesNutrition(recipe,filters) && tokens.every(token=>searchWords.get(recipe).includes(token)) &&
    (!cuisine || recipe.cuisines.includes(cuisine)) && (!category || recipe.category === category) &&
    (!device || recipe.preparationVariants.some(v => deviceLabel(v) === device)) && (!maxTime || totalMinutes(recipe) <= maxTime);
}
function renderRecipes() {
  updateFilters();
  const collection = recipes.filter(recipe => view !== 'favorites' || favorites.has(recipe.id));
  const tokens = searchKey($('#search').value).split(/\s+/);
  const controls = $$('#filters select');
  const filters = Object.fromEntries(controls.map(c => [c.id.split('-')[0],c.value]));
  const list = collection.filter(recipe => recipeMatches(recipe,tokens,filters));
  if (filters.daily) list.sort((a,b)=>b.kcalPerServing-a.kcalPerServing);
  $('#daily-help').textContent = filters.daily
    ? 'Do '+Math.floor(Number(filters.daily)/3)+' kcal na posiłek. Najbliższe limitowi dania są na początku listy.'
    : 'Każdy posiłek ma do jednej trzeciej dziennego limitu.';
  for (const select of controls) {
    const key = select.id.split('-')[0];
    for (const option of select.options) {
      if (!option.value) continue;
      option.value = option.value;
      option.dataset.label ??= option.textContent;
      const next = {...filters,[key]:option.value};
      const count = collection.filter(recipe=>recipeMatches(recipe,tokens,next)).length;
      option.textContent = option.dataset.label+' ('+count+')';
      option.disabled = !count && !option.selected;
    }
  }

  $('#favorite-count').textContent = favorites.size;
  $('#shopping-count').textContent = shopping.items.filter(item => !item.done).length;
  const activeFilters = controls.filter(s=>s.value).map(s=>s.selectedOptions[0].dataset.label);
  $('#result-count').textContent = activeFilters.length ? activeFilters.join(' · ')+' ('+list.length+')' : 'Wyniki: ' + list.length;
  $('#show-results').textContent = 'Pokaż wyniki (' + list.length + ')';
  $('#recipe-list').innerHTML = list.length ? list.map(recipe => recipeCard(recipe, filters.protein)).join('') : `<div class="utility-empty">Nie znaleziono dań. Zmień filtry albo wpisz inną nazwę składnika.</div>`;
  if (!detailOpen && !list.some(recipe => recipe.id === selectedId)) selectedId = null;
  if (detailOpen && selectedId) renderDetail(currentRecipe()); else $('#detail-panel').innerHTML = '<div class="detail-loading">Wybierz inny filtr, aby zobaczyć przepisy.</div>';
  syncDetailLayout();
}
function syncDetailLayout() {
  $('#shortcuts').hidden = detailOpen || view !== 'recipes';
  const utility = view === 'pantry' || view === 'shopping';
  $('#utility-view').classList.toggle('hidden', detailOpen || !utility);
  $('#recipe-content').classList.toggle('hidden', !detailOpen && utility);
  document.body.classList.toggle('recipe-detail-open', detailOpen);
  $('#intro').classList.toggle('hidden', detailOpen || view !== 'recipes' || !$('#clear-filters').hidden);
  $('#section-heading').classList.toggle('hidden', detailOpen);
  $('#category-tabs').classList.toggle('hidden', detailOpen || view === 'pantry' || view === 'shopping');
  if (detailOpen) toggleFilters(false);
  $('#recipe-tools').classList.toggle('hidden', detailOpen || view === 'pantry' || view === 'shopping');
  $('#recipe-content').classList.toggle('detail-fullscreen', detailOpen);

}
const readyIngredients = new Set();
let showWeights = false;
function openRecipe(id) {
  readyIngredients.clear();
  showWeights = false;
  const recipe = recipes.find(item => item.id === id);
  if (!recipe) return;
  selectedId = id;
  selectedVariantId = recipe.preparationVariants.find(v => deviceLabel(v) === $('#device-filter').value)?.id ?? null;
  if (view === 'pantry') pantryScroll = window.scrollY;
  servings = view === 'pantry' ? matchServings : recipe.servings; ingredientWeights = {};
  detailOpen = true;
  try { history.pushState({cookbookDetail:true}, '', `#przepis=${encodeURIComponent(id)}`); detailHistoryState = true; } catch { detailHistoryState = false; }
  renderDetail(recipe); syncDetailLayout(); window.scrollTo({top:0,behavior:'smooth'});
}
function closeRecipe() {
  if (!detailOpen) return;
  if (detailHistoryState && history.state?.cookbookDetail) { history.back(); return; }
  detailOpen = false; detailHistoryState = false; syncDetailLayout(); window.scrollTo({top:view === 'pantry' ? pantryScroll : 0,behavior:'smooth'});
}
window.addEventListener('popstate', () => {
  if (!$('#cook-modal').classList.contains('hidden')) {
    if (detailHistoryState) history.pushState({cookbookDetail:true}, '', '#przepis='+encodeURIComponent(selectedId));
    closeCookMode();
    return;
  }
  if (detailOpen) { detailOpen = false; detailHistoryState = false; syncDetailLayout(); }
});
function recipeCard(recipe, showProtein) {
  const protein = showProtein ? '<span>≈ '+Math.round(recipe.proteinPerServing)+' g białka</span>' : '';
  const initial = recipe.title.trim().charAt(0);
  const photo = recipePhoto(recipe);
  const liveTotal = estimateLiveCalories(recipe, 1, {});
  const kcal = liveTotal != null ? `≈ ${fmt(Math.round(liveTotal / recipe.servings))} kcal / porcję` : recipe.sourceKcalPerServing != null ? `≈ ${fmt(recipe.sourceKcalPerServing)} kcal / porcję · źródło` : sourceEnergy(recipe) || 'uzupełnij masę';
  const cuisines = recipe.cuisines.join(', ');
  return `<article class="recipe-card">
    <button class="open-card" data-recipe="${escapeHTML(recipe.id)}" aria-label="Otwórz przepis ${escapeHTML(recipe.title)}">
      <span class="recipe-art">${photo ? `<img src="${photo}" alt="" loading="lazy">` : escapeHTML(initial)}</span>
      <span class="recipe-card-copy"><span class="recipe-meta">${escapeHTML(cuisines)} · ${escapeHTML(recipe.category)}</span>
      <strong>${escapeHTML(recipe.title)}</strong>
      <span class="recipe-mini-stats"><span>${icon('Clock')}${timeLabel(recipe)}</span><span>${icon('Fire')}${kcal}</span>${protein}</span></span>
    </button>
    <button class="favorite-button ${favorites.has(recipe.id) ? 'active' : ''}" data-favorite="${escapeHTML(recipe.id)}" aria-label="${favorites.has(recipe.id) ? 'Usuń z' : 'Dodaj do'} ulubionych" aria-pressed="${favorites.has(recipe.id)}">${icon('Heart')}</button>
  </article>`;
}
function sourceEnergy(recipe) {
  return recipe.sourceKcalPer100g ? fmt(recipe.sourceKcalPer100g) + ' kcal / 100 g' : '';
}
function qtyText(ingredient, multiplier) {
  const quantity = ingredient.quantity;
  if (quantity == null) return ingredient.unit ? `— ${ingredient.unit}` : '';
  const scaled = Number(quantity) * multiplier;
  const amount = Number.isInteger(scaled) ? fmt(scaled) : fmt(Math.round(scaled * 1000) / 1000);
  return `${amount}${ingredient.unit ? ` ${ingredient.unit}` : ''}`;
}
function renderDetail(recipe) {
  if (!recipe) return;
  selectedId = recipe.id;
  if (!recipe.preparationVariants.some(v => v.id === selectedVariantId)) selectedVariantId = recipe.preparationVariants[0]?.id;
  const variant = selectedVariant(recipe);
  const scale = (servings || recipe.servings) / recipe.servings;
  const energy = detailEnergy(recipe,scale,ingredientWeights);
  const stages = variant?.settings?.some(x=>x.name==='Etapy pieczenia');
  const batch = variant?.settings?.some(x=>x.name==='Kolejna partia');
  const verification = variant?.verification ?? 'Niezweryfikowane';
  const weightTimeNote = timeNote(recipe, variant);
  const cake = recipe.id === 'bonus-airfryer-lemon-drizzle-cake';
  const cookDuration = cake ? (variant.temperatureCelsius === 150 ? '2 × 35' : '60–70') : recipe.cookingMinutes;
  const baseDuration = cake ? (variant.temperatureCelsius === 150 ? 70 + recipe.preparationMinutes :
    (60+recipe.preparationMinutes)+'–'+(70+recipe.preparationMinutes)) : totalMinutes(recipe);
  const ingredients = recipe.ingredients.map((item, index) => {
    const weight = ingredientWeights[index] ?? '';
    const quantity = qtyText(item, scale);
    const perPiece = item.unit === 'szt.';
    return `<li class="${item.optional ? 'optional' : ''}"><label class="ingredient-check"><input type="checkbox" data-ready="${index}" ${readyIngredients.has(index) ? "checked" : ""}><span>${escapeHTML(item.name)}${item.preparation ? `, ${escapeHTML(portionText(recipe.id,item.preparation,servings,recipe.servings))}` : ''}${item.optional ? ' (opcjonalnie)' : ''}${yolkHint(item,scale)}<small class="weight-hint">${perPiece ? 'Wpisz masę jadalnej części jednej sztuki (bez kości i opakowania).' : 'Wpisz łączną masę jadalną składnika w gramach.'}</small></span></label><label class="ingredient-amount"><strong>${escapeHTML(quantity)}</strong><span>${perPiece ? 'g / szt.:' : 'g:'}</span><input inputmode="decimal" type="number" min="0" step="1" value="${escapeHTML(weight)}" data-ingredient-weight="${index}" aria-label="Masa ${perPiece ? 'jadalnej części jednej sztuki' : 'łączna masa jadalna'} składnika ${escapeHTML(item.name)} w gramach" placeholder="masa"></label></li>`;
  }).join('');
  const steps = (variant?.steps ?? []).map(step => `<li><span class="step-number">${step.order}</span><span>${escapeHTML(portionText(recipe.id,step.instruction,servings,recipe.servings))} <small>${escapeHTML(clock.options(step.instruction,step.durationMinutes).map(timerLabel).join(" · "))}</small>${step.tip ? `<br><em>Wskazówka: ${escapeHTML(step.tip)}</em>` : ''}</span></li>`).join('');
  const sources = [...(recipe.sources ?? []), ...(variant?.source ? [variant.source] : [])];
  const sourceHtml = sources.map(source => source.url ? `<a href="${escapeHTML(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(source.title)} ↗</a>` : `<span>${escapeHTML(source.title)}</span>`).join('');
  const photo = recipePhoto(recipe);
  const dishPhoto = recipe.mediaSources?.find(media => media.localPath);
  const photoNote = dishPhoto?.usageNote;
  const photoAttribution = dishPhoto
    ? [dishPhoto.publisher, dishPhoto.license].filter(Boolean).map(escapeHTML).join(' · ')
    : '';
  const photoSourceHtml = dishPhoto?.url
    ? `<a href="${escapeHTML(dishPhoto.url)}" target="_blank" rel="noopener noreferrer">Źródło zdjęcia ↗</a>`
    : '';
  const recipeNotes = recipe.notes ? `<section class="detail-section"><h4>Uwagi do przepisu</h4><p class="weight-note">${escapeHTML(recipe.notes)}</p></section>` : '';
  $('#detail-panel').innerHTML = `<div class="detail-cover" aria-hidden="true">${photo ? `<img src="${photo}" alt="">` : ''}</div><div class="detail-body">
    <button class="back-button" data-action="back-to-recipes">← ${view === 'pantry' ? 'Wróć do dopasowań' : view === 'favorites' ? 'Wróć do ulubionych' : 'Wróć do katalogu'}</button>
    <div class="detail-label">${escapeHTML(recipe.cuisines.join(' · '))} &nbsp; / &nbsp; ${escapeHTML(recipe.category)}</div>
    <div class="detail-title-row"><h3 class="detail-title">${escapeHTML(recipe.title)}</h3><button class="detail-fav ${favorites.has(recipe.id) ? 'active' : ''}" data-favorite="${escapeHTML(recipe.id)}" aria-label="${favorites.has(recipe.id) ? 'Usuń z' : 'Dodaj do'} ulubionych">${icon('Heart')}</button></div>
    <section class="detail-section recipe-controls"><div class="variant-row"><label class="control-field"><span>URZĄDZENIE / SPOSÓB</span><select class="variant-select" id="variant-select" aria-label="Wybierz urządzenie">${recipe.preparationVariants.map(v => `<option value="${escapeHTML(v.id)}" ${v.id === variant?.id ? 'selected' : ''}>${escapeHTML(variantLabel(v,recipe))}</option>`).join('')}</select></label><label class="control-field"><span>LICZBA OSÓB</span><input class="variant-select servings-select" id="servings-select" aria-label="Liczba osób" type="number" min="1" max="99" step="1" value="${servings || recipe.servings}"></label></div>
    <div class="detail-actions"><button class="primary-button" data-action="cook">${icon('Pot')} Zacznij gotować</button><button class="secondary-button" data-action="add-shopping">${icon('Cart')} Dodaj do zakupów</button></div>
    <div class="verification">${escapeHTML(verification)}${variant?.deviceModel ? ` · ${escapeHTML(variant.deviceModel)}` : ''}</div>${variant?.temperatureCelsius && !stages ? `<strong class="device-temperature">Ustaw ${Number(variant.temperatureCelsius)}°C</strong>` : ''}${variant?.settings?.length ? `<div class="setting-list">${variant.settings.map(s => `<span>${escapeHTML(s.name)}: <b>${escapeHTML(s.value)}</b></span>`).join('')}</div>` : ''}<p class="weight-note" id="weight-time-note">${escapeHTML(weightTimeNote)}</p></section>
    ${recipe.id==='pl50-42' ? '<p class="weight-note">Około 190 min łącznie · pieczenie 2 × 25 min · studzenie budyniu 60 min · chłodzenie ciasta 30 min</p>' : ''}
    <div class="stat-strip"><div class="stat"><strong>${servings || recipe.servings}</strong><span>OSOBY</span></div><div class="stat"><strong>${recipe.id==='pl50-42'?140:recipe.preparationMinutes} min</strong><span>${recipe.id==='pl50-42'?'POZA PIECZENIEM':'PRZYGOT.'}</span></div><div class="stat"><strong>${recipe.id==='pl50-42'?'2 × 25':cookDuration} min</strong><span>${recipe.id==='pl50-42'?'PIECZENIE':batch?'NA PARTIĘ':'GOTOWANIE*'}</span></div><div class="stat"><strong>${baseDuration} min</strong><span>${batch?'Z 1 PARTIĄ':'BAZOWO'}</span></div></div>
    <div class="calorie-note"><strong>${escapeHTML(energy.label)}</strong><small>${escapeHTML(energy.note)}</small><div id="macro-panel">${macroPanel(recipe, scale, ingredientWeights, energy.perServing)}</div></div>
    <section class="detail-section"><h4>Składniki <small class="serving-caption">· liczba porcji ${servings || recipe.servings}</small></h4><p class="weight-note">Zaznacz przygotowane produkty. Zakupy uwzględniają zapasy ze spiżarni, niezależnie od zaznaczeń.</p><label class="toggle-weight"><input type="checkbox" id="toggle-weights" ${showWeights ? "checked" : ""}>Chcę wpisać dokładne masy</label><p class="weight-note">Dla składnika na sztuki wpisz masę jadalnej części jednej sztuki, bez kości i opakowania. Dla pozostałych podaj łączną masę jadalną w gramach.${recipe.ingredients.some(x=>x.preparation?.includes('smażenia'))?' Dla oleju do smażenia podaj tylko ilość wchłoniętą przez potrawę.':''}</p><ul class="ingredient-list">${ingredients}</ul></section>
    <section class="detail-section"><h4>Przygotowanie</h4><ol class="step-list">${steps}</ol></section>
    <details class="recipe-more"><summary>Uwagi i źródła</summary>
    <p class="detail-description">${escapeHTML(recipe.description)}</p>${photoNote && /pogląd|dodatk|nie ilustruje/i.test(photoNote) ? `<p class="weight-note">${escapeHTML(photoNote)}</p>` : ''}${photoAttribution ? `<p class="weight-note">Autor / licencja: ${photoAttribution}${photoSourceHtml ? ` · ${photoSourceHtml}` : ''}</p>` : ''}
    ${recipeNotes}
    ${sources.length ? `<section class="detail-section"><h4>Źródła i status</h4><div class="source-list">${sourceHtml}</div></section>` : ''}
    </details>
  </div>`;
}

const nutritionKeys = Object.keys(window.CATALOG_RULES.refs).sort((a,b)=>b.length-a.length);
function ingredientKey(name) {
  return name.trim().toLowerCase().replace(/ł/g,'l').normalize('NFD').replace(/\p{Mn}/gu,'').replace(/\s+/g,' ');
}
function sourceProteinPerServing(recipe) {
  const match = /^.+?: (?:szacunkowo )?(\d+) kcal na [^.;\n]{1,60}?[,;] (?:z |w tym |autor podaje )?(\d+(?:[,.]\d+)?) g białka\b/u.exec(recipe.calorieBasis || '');
  if (!match || Number(match[1]) !== recipe.sourceKcalPerServing) return null;
  const grams = Number(match[2].replace(',','.'));
  return grams > 0 ? grams : null;
}
function needsNutritionReview(recipe) {
  return /przeliczenia przed użyciem|przeliczyć z masy odsączonej/.test(recipe.calorieBasis);
}
function estimateMacros(recipe, scale = 1, weights = {}, missingNames = []) {
  const {foods, aliases, measures, edible, adjustments} = window.CATALOG_RULES.macros;
  const sum = [0,0,0];
  let counted = 0, missing = 0;
  const manual = Object.values(weights).some(value => Number(value)>0);
  for (const [index,item] of recipe.ingredients.entries()) {
    if (item.optional) continue;
    const name = ingredientKey(item.name);
    const id = aliases[name];
    let food = foods[id];
    const override = Number(weights[index]);
    const weighed = Number.isFinite(override) && override > 0;
    const raw = Number(item.quantity);
    const qty = item.quantity == null ? null : raw * scale;
    const unit = item.unit;
    const units = measures[name] || {};
    const adjustment = !recipe.isUserCreated && adjustments[recipe.id]?.[name];
    let mass = null;
    if (weighed) mass = override * (unit === 'szt.' ? qty ?? 1 : 1);
    else if (adjustment && raw === adjustment[0] && unit === adjustment[1]) {
      mass = adjustment[2] * scale;
      if (adjustment[3]) food = foods[adjustment[3]];
    }
    else if (qty > 0) {
      const density = units.ml ?? 1;
      if (unit === 'g') mass = qty * (edible[name] ?? 1);
      else if (unit === 'kg') mass = qty * 1000 * (edible[name] ?? 1);
      else if ((unit === 'ml' || unit === 'l') && (!recipe.isUserCreated || units.ml != null)) mass = qty * density * (unit === 'l' ? 1000 : 1);
      else if (unit === 'łyżka') mass = qty * (units[unit] ?? 15*density);
      else if (unit === 'łyżeczka') mass = qty * (units[unit] ?? 5*density);
      else if (unit === 'szczypta' || unit === 'gałązka' || unit === 'liść') mass = qty * (units[unit] ?? 0.5);
      else if (units[unit] != null || (!unit && !recipe.isUserCreated && units['szt.'] != null)) mass = qty * (units[unit || 'szt.']);
    }
    if (!food || mass == null || !Number.isFinite(mass)) {
      if (raw > 0 || weighed || (recipe.isUserCreated && unit !== 'do smaku')) {
        missing++;
        missingNames.push(item.name);
      }
      continue;
    }
    counted++;
    for (let i=0;i<3;i++) sum[i] += mass * food[i] / 100;
  }
  if (!counted || !(recipe.servings * scale > 0)) return null;
  const [protein,fat,carbs] = sum.map(n => n / (recipe.servings * scale));
  const source = manual ? null : sourceProteinPerServing(recipe);
  return {protein:source ?? protein, fat, carbs, missing, source:source != null};
}
function estimateProtein(recipe, scale = 1, weights = {}) {
  if (needsNutritionReview(recipe)) return null;
  const grams = estimateMacros(recipe,scale,weights)?.protein;
  return grams > 0 ? grams : null;
}
function macroPanel(recipe, scale, weights, kcal) {
  const m = estimateMacros(recipe,scale,weights);
  if (!m) return 'Brak danych do obliczenia makroskładników.';
  const energy = Math.round(4 * (m.protein + m.carbs) + 9 * m.fat);
  let note = 'Szacunek bez błonnika i opcjonalnych dodatków.';
  if (m.source) note += ' Białko według źródła.';
  if (m.missing) note += ' Pominięte składniki z podaną ilością – '+m.missing+'.';
  if (kcal != null && Math.abs(energy-kcal)>kcal*0.2) {
    note += ' Z makroskładników wynika ok. '+energy+' kcal. Katalog przyjmuje inne wartości dla porcji.';
  }
  const stat = (name,grams) => '<div>'+name+'<b>'+(Math.round(grams*10)/10).toFixed(1).replace('.',',')+' g</b></div>';
  return '<h4>Makroskładniki na porcję</h4><div class="macro-values">'+stat('Białko',m.protein)+stat('Tłuszcz',m.fat)+
    stat('Węglowodany',m.carbs)+'</div><small>'+note+'</small>';
}
function detailEnergy(recipe, scale, weights) {
  const count = Math.round(recipe.servings * scale);
  let total = estimateLiveCalories(recipe, scale, weights);
  let note = 'Szacunek z typowych wartości i mas składników.';
  const manual = Object.values(weights).some(x => Number.isFinite(Number(x)) && Number(x)>0);
  if (total == null && manual) {
    const missing = [];
    const m = estimateMacros(recipe, scale, weights, missing);
    if (recipe.isUserCreated && recipe.ingredients.some(x => !x.optional && x.preparation === 'do głębokiego smażenia')) {
      note = 'Ilość oleju wchłoniętego podczas smażenia jest nieznana.';
    } else if (m && !m.missing) {
      total = Math.round(4 * (m.protein + m.carbs) + 9 * m.fat) * count;
      note = 'Szacunek z makroskładników po zmianie masy.';
    } else {
      const partial = m ? `Suma częściowa na porcję ≈ ${Math.round(4*(m.protein+m.carbs)+9*m.fat)} kcal. ` : '';
      note = missing.length ? partial + 'Brak danych do obliczeń dla ' + [...new Set(missing)].join(', ') : 'Brak danych o składnikach.';
    }
  } else if (total == null && recipe.sourceKcalPerServing != null) {
    total = recipe.sourceKcalPerServing * count;
    note = recipe.calorieBasis || 'Wartość orientacyjna z katalogu.';
  } else if (total == null) {
    note = recipe.calorieBasis || 'Brak kompletnych danych o składnikach.';
  }
  const perServing = total == null ? null : Math.round(total/count);
  const label = total == null ? sourceEnergy(recipe) || 'Brak danych do oszacowania kalorii' :
    `≈ ${fmt(perServing)} kcal / osobę · ${fmt(Math.round(total))} kcal łącznie`;
  return {label, note, perServing};
}
function withCatalogCalories(recipe) {
  const live = estimateLiveCalories(recipe, 1, {});
  const fallback = recipe.sourceKcalPerServing;
  return {...recipe, needsNutritionReview:live == null && needsNutritionReview(recipe), proteinPerServing:estimateProtein(recipe), kcalPerServing:live == null ? fallback : Math.round(live/recipe.servings),
    totalKcal:live == null ? (fallback == null ? null : fallback * recipe.servings) : Math.round(live)};
}
function estimateLiveCalories(recipe, scale, weights = ingredientWeights) {
  const {refs,aliases} = window.CATALOG_RULES;
  let total=0, included=false;
  for (const [index,item] of recipe.ingredients.entries()) {
    if (item.optional) continue;
    if (item.preparation === 'do głębokiego smażenia') return null;
    const folded = ingredientKey(item.name);
    const name=(Object.hasOwn(aliases,folded) ? aliases[folded] : folded).replace(/,/g,' ');
    const ref=refs[nutritionKeys.find(key=>(' '+name+' ').includes(' '+key+' '))];
    if (!ref) return null;
    const override=Number(weights[index]);
    const weighed=Number.isFinite(override) && override>0;
    const unit=weighed ? 'g' : item.unit;
    const scaled=item.quantity==null ? null : Number(item.quantity)*scale;
    const qty=weighed ? override * (item.unit==='szt.' ? scaled ?? 1 : 1) : scaled;
    let value;
    if (unit==='do smaku' && /sol|pieprz|galka muszkatolowa/.test(name)) value=0;
    else if (unit==='szczypta' && ref.kcalPerPinch!=null) value=ref.kcalPerPinch;
    else if (unit==='szczypta' && /sol|pieprz/.test(name)) value=0;
    else if (qty==null) return null;
    else if (unit==='g' || unit==='kg') value=ref.kcalPer100g*qty*(unit==='kg'?10:0.01);
    else if (unit==='ml' || unit==='l') value=ref.kcalPer100ml*qty*(unit==='l'?10:0.01);
    else if ((unit==='ząbek' && name==='czosnek') || (unit==='kromka' && name.includes('chleb'))) value=ref.kcalPerPiece*qty;
    else {
      const key={'szt.':'Piece','łyżeczka':'Teaspoon','łyżka':'Tablespoon','szczypta':'Pinch'}[unit];
      if (!key) return null;
      value=(ref['kcalPer'+key] ?? ref['gramsPer'+key]*ref.kcalPer100g/100)*qty;
    }
    if (!Number.isFinite(value)) return null;
    total+=Math.round((value+1e-10)*1e4);
    included=true;
  }
  return included ? total/1e4 : null;
}

function saveList(next, redraw = true) {
  saveStorage(STORAGE.shopping, next);
  shopping = next;
  updateBadges();
  if (redraw) renderUtility();
}
function savePantry(next, removal = null, keepDraft = false) {
  try {
    const list = shopping.selections.length ? pantryMatcher.calculateList(shopping,recipes,next) : null;
    saveStorage(STORAGE.pantry,next);
    try { if (list) saveList(list,false); }
    catch (error) { saveStorage(STORAGE.pantry,pantry); throw error; }
  } catch {
    $('#stock-status').textContent = 'Nie udało się zapisać. Wpis pozostał w formularzu. Spróbuj ponownie.';
    return false;
  }
  pantry = next;
  savedRemoval = removal;
  if (!keepDraft) stockDraft = {name:'',quantity:'',editing:null};
  renderUtility();
  return true;
}
function showMatches() {
  const section = $('.match-list');
  section?.focus({preventScroll:true});
  section?.scrollIntoView({block:'start'});
}
function updateStockForm() {
  const form = $('#pantry-form');
  const editing = stockDraft.editing !== null;
  const started = Boolean(stockDraft.name.trim() || stockDraft.quantity.trim());
  $('.primary-button',form).textContent = editing ? 'Zapisz' : 'Dodaj produkt';
  $('[data-action="cancel-stock"]',form).hidden = !editing;
  const match = $('[data-action="match"]');
  match.textContent = started ? 'Dodaj i dopasuj' : 'Dopasuj';
  match.hidden = editing;
  match.disabled = !started && !pantry.length;
  for (const button of $$('[data-remove-pantry],[data-edit-pantry],[data-action="undo-stock"]'))
    button.disabled = editing;
}
function addToShopping(recipe) {
  const selection = {recipeId:recipe.id, servings:servings || recipe.servings};
  const updated = shopping.selections.some(s => s.recipeId === recipe.id);
  const next = pantryMatcher.calculateList(shopping, recipes, pantry, selection);
  saveList(next, false);
  const needed = next.items.some(row=>row.recipeIds?.includes(recipe.id));
  return !needed ? 'Wszystko masz w spiżarni' : updated ? 'Lista zaktualizowana' : 'Dodano do zakupów';
}
function updateBadges() {
  $('#favorite-count').textContent = favorites.size;
  $('#shopping-count').textContent = shopping.items.filter(item => !item.done).length;
}
function renderMatches() {
  const matches = pantryMatcher.rank(recipes,pantry,matchServings);
  const groups = ['Masz wszystko','Sprawdź zapasy','Brakuje 1–2 składników','Brakuje co najmniej 3 składników'];
  function matchCard({recipe,available,count,checks,missing}) {
      const photo = recipePhoto(recipe);
      const kcal = recipe.kcalPerServing ?? recipe.sourceKcalPerServing;
      return `<button type="button" class="match-card" data-recipe="${escapeHTML(recipe.id)}">
        ${photo ? `<img loading="lazy" src="${photo}" alt="">` : ''}
        <span><strong>${escapeHTML(recipe.title)}</strong>
          <small>${timeLabel(recipe)}${kcal != null ? ' · ≈ '+fmt(kcal)+' kcal / porcję' : ''}</small>
          ${available.length ? `<span class="stock-ok">Masz (${available.length}/${count}): ${escapeHTML(available.join(', '))}</span>` : ''}
          ${checks.length ? `<span>Sprawdź: ${escapeHTML(checks.join(', '))}</span>` : ''}
          ${missing.length ? `<span>Brakuje: ${escapeHTML(missing.join(', '))}</span>` : ''}
        </span></button>`;
  }
  const results = $('#match-results');
  results.replaceChildren();
  if (matches.length) {
    const summary = document.createElement('h3');
    const count = tier => matches.filter(m => m.tier === tier).length;
    summary.textContent = 'Możesz zrobić teraz · ' + count(0) + '   |   Sprawdź ilości · ' + count(1) + '   |   Po zakupach · ' + (count(2)+count(3));
    results.append(summary);
  }
  if (!matches.length) results.innerHTML = '<p class="utility-empty">Brak pasujących dań. Sprawdź nazwy produktów lub dodaj kolejny składnik.</p>';
  groups.forEach((heading,tier)=>{
    const rows = matches.filter(m=>m.tier === tier);
    if (!rows.length) return;
    const section = document.createElement('section');
    const batch = 6;
    section.innerHTML = `<h4>${heading} (${rows.length})</h4>` + rows.slice(0,batch).map(matchCard).join('');
    results.append(section);
    if (rows.length <= batch) return;
    let visible = batch;
    const more = document.createElement('button');
    more.className = 'secondary-button match-more';
    more.textContent = 'Pokaż więcej dań';
    more.addEventListener('click', () => {
      more.insertAdjacentHTML('beforebegin',rows.slice(visible,visible + batch).map(matchCard).join(''));
      section.children[visible + 1].focus({preventScroll:true});
      visible += batch;
      if (visible >= rows.length) more.remove();
    });
    section.append(more);
  });
  $('#match-portions').textContent = matchServings;
  $('[data-step-portions="-1"]').disabled = matchServings <= 1;
  $('[data-step-portions="1"]').disabled = matchServings >= 99;
}
function renderUtility() {
  const root = $('#utility-view');
  if (view === 'pantry') {
    const pantryRows = pantry.map((item, index) => `<div class="utility-row"><span>${escapeHTML(item.name)}${item.quantity ? ` · ${escapeHTML(item.quantity)}` : ''}</span><button class="stock-edit" data-edit-pantry="${index}" aria-label="Edytuj ${escapeHTML(item.name)}">Edytuj</button><button data-remove-pantry="${index}" aria-label="Usuń ${escapeHTML(item.name)}">×</button></div>`).join('');
    root.innerHTML = `<h3>Co masz pod ręką?</h3>
      <p class="utility-copy">Wpisz nazwę produktu. Jeśli podasz też ilość, odejmę zapas od zakupów.</p>
      <form class="utility-form" id="pantry-form"><input id="pantry-name" required placeholder="Np. jajka" aria-label="Nazwa produktu">
      <input id="pantry-quantity" placeholder="Np. 4 szt. lub 250 g" aria-label="Ilość"><button class="primary-button">Dodaj produkt</button><button type="button" class="secondary-button" data-action="cancel-stock" hidden>Anuluj</button></form>
      <button type="button" class="secondary-button" data-action="match">Dopasuj</button>
      <div id="stock-status" role="status">${savedRemoval ? `Usunięto produkt „${escapeHTML(savedRemoval.item.name)}”. <button class="secondary-button" data-action="undo-stock">Cofnij</button>` : ''}</div>
      <div class="utility-list">${pantryRows || '<div class="utility-empty">Spiżarnia jest pusta. Dodaj produkt, aby zobaczyć pasujące dania.</div>'}</div>
      ${pantry.length ? `<section class="match-list" tabindex="-1"><div class="match-heading"><h3>Gotuj ze spiżarni</h3>
        <div>Porcje <button data-step-portions="-1" aria-label="Mniej porcji">−</button><strong id="match-portions"></strong><button data-step-portions="1" aria-label="Więcej porcji">+</button></div></div>
        <div id="match-results"></div></section>` : ''}`;
    $('#pantry-name').value = stockDraft.name;
    $('#pantry-quantity').value = stockDraft.quantity;
    $('#pantry-form').oninput = () => {
      stockDraft.name = $('#pantry-name').value;
      stockDraft.quantity = $('#pantry-quantity').value;
      $('#pantry-name').setCustomValidity('');
      $('#pantry-quantity').setCustomValidity('');
      updateStockForm();
    };
    updateStockForm();
    if (pantry.length) renderMatches();
  } else {
    const rows = shopping.items.map((item,index) => `<div class="utility-row">
      <input type="checkbox" id="buy-${index}" data-shopping-check="${index}" ${item.done ? 'checked' : ''}>
      <label for="buy-${index}">${escapeHTML(item.name)}${item.quantity != null ? ` · ${escapeHTML(fmt(item.quantity))} ${escapeHTML(item.unit ?? '')}` : ''}
        ${item.check ? '<small class="stock-check">Sprawdź, ile masz w domu</small>' : ''}
        ${item.from ? `<small title="${escapeHTML(item.from)}">${escapeHTML(item.from.length > 64 ? item.from.slice(0,61)+'…' : item.from)}</small>` : ''}</label>
      <button data-remove-shopping="${index}" aria-label="Usuń ${escapeHTML(item.name)}">×</button></div>`).join('');
    const plan = shopping.selections.map(({recipeId,servings},i) => {
      const recipe = recipes.find(r=>r.id===recipeId);
      if (!recipe) return '';
      return `<div class="utility-row"><span>${escapeHTML(recipe.title)} · porcje ${servings}</span>
        <button data-remove-dish="${i}" aria-label="Usuń z zakupów ${escapeHTML(recipe.title)}">×</button></div>`;
    }).join('');
    root.innerHTML = `${plan ? `<details class="shopping-plan"><summary>Wybrane dania (${shopping.selections.length})</summary>${plan}</details>
      <p class="utility-copy">Lista uwzględnia zapasy. Dodaj danie ponownie, żeby zmienić liczbę porcji.</p>` : ''}
      ${shopping.items.length || plan ? `<div class="shopping-actions"><button class="clear-filters" data-action="clear-done" ${shopping.items.some(i=>i.done) ? '' : 'disabled'}>Usuń kupione pozycje</button><button class="secondary-button" data-action="clear-shopping">Wyczyść całą listę</button></div>` : ''}
      <form class="utility-form" id="shopping-form"><input id="shopping-name" required placeholder="Dodaj własny produkt" aria-label="Produkt do kupienia"><button class="primary-button">Dodaj</button></form>
      <div class="utility-list">${rows || `<div class="utility-empty">${plan ? 'Wszystkie potrzebne składniki masz już w spiżarni.' : 'Lista jest pusta. Dodaj składniki z przepisu albo wpisz produkt ręcznie.'}</div>`}</div>`;
  }
}
function openCookMode() {
  showingIngredients = false;
  cookRecipe = currentRecipe(); cookVariant = selectedVariant(cookRecipe); cookStepIndex = 0;
  $('#cook-modal').classList.remove('hidden'); $('.app-shell').inert = true;
  renderCookStep(); $('#close-cook').focus();
}
function renderCookStep() {
  if (!cookVariant) return;
  const steps = cookVariant.steps;
  readingPage = 0;
  ingredientPage = 0;
  photoStart = 0;
  $('#cook-title').textContent = cookRecipe.title;
  $('#cook-progress').style.width = `${((cookStepIndex + 1) / steps.length) * 100}%`;
  $('.cook-progress').style.setProperty('--steps', steps.length <= 12 ? steps.length : 1);
  $('#cook-step-count').textContent = `Krok ${cookStepIndex + 1} z ${steps.length}`;
  const scale = (servings || cookRecipe.servings) / cookRecipe.servings;
  const amounts = cookRecipe.ingredients.map(i => {
    const qty = Number(i.quantity) > 0 ? qtyText(i,scale) : i.unit;
    return '•  ' + i.name + (qty ? ' · ' + qty : '') + (i.optional ? ' (opcjonalnie)' : '') + yolkHint(i,scale);
  });
  ingredientText = amounts.map((amount,index) => {
    const note = portionText(cookRecipe.id,cookRecipe.ingredients[index].preparation,servings,cookRecipe.servings);
    return amount + (note ? ' — ' + note : '');
  }).join('\n');
  const step = steps[cookStepIndex];
  directionText = portionText(cookRecipe.id,step.instruction,servings,cookRecipe.servings);
  if (step.temperatureCelsius && !directionText.includes(step.temperatureCelsius+'°')) directionText += ' Ustaw '+step.temperatureCelsius+'°C.';
  if (step.tip) directionText += '\nWskazówka: '+step.tip;
  const manufacturer = cookRecipe.id.startsWith('ey8328-') && deviceKind(cookVariant)==='AIR_FRYER';
  $('#cook-reference').textContent = (variantLabel(cookVariant,cookRecipe) || deviceLabel(cookVariant)) + (scale === 1 ? '' :
    (manufacturer ? '  '+amounts[0]+' · Dane producenta' : ' · Czas bazowy') + ' dla '+cookRecipe.servings+' porcji');
  const kind = deviceKind(cookVariant);
  const genericAssignments = stepPhotos.get([cookRecipe.id, kind, cookStepIndex, ''].join('|')) ?? [];
  const variantAssignments = stepPhotos.get([cookRecipe.id, kind, cookStepIndex, cookVariant.id].join('|')) ?? [];
  const seenPaths = new Set();
  const assignments = [...genericAssignments, ...variantAssignments].filter(assignment => {
    if (seenPaths.has(assignment.path)) return false;
    seenPaths.add(assignment.path);
    return true;
  });
  const gallery = $('#cook-visual-gallery');
  gallery.replaceChildren();
  assignments.forEach((frame,i) => {
    const image = document.createElement('img');
    image.onload = () => image.style.setProperty('--ratio', image.naturalWidth / image.naturalHeight);
    image.src = 'assets/'+frame.path;
    image.alt = 'Ilustracja '+(i+1)+' z '+assignments.length+'. '+(frame.label || '');
    gallery.append(image);
  });
  renderTimer();
  layoutCook();
}

let readingPage = 0, ingredientPage = 0, showingIngredients = false;
let directionText = '', ingredientText = '', pageCount = 1, photoStart = 0, photoGroup = 1;

function layoutGallery() {
  const visual = $('#cook-visual'), images = Array.from($('#cook-visual-gallery').children);
  visual.hidden = showingIngredients || !images.length;
  if (visual.hidden) return;
  photoGroup = visual.clientWidth < 610 ? 1 : (visual.clientWidth < 870 || images.length === 4 ? 2 : 3);
  const start = Math.floor(photoStart / photoGroup) * photoGroup;
  const end = Math.min(start + photoGroup,images.length);
  images.forEach((image,i) => image.hidden = i < start || i >= end);
  for (const id of ['#prev-photo','#next-photo','#photo-position']) $(id).hidden = images.length <= photoGroup;
  $('#prev-photo').disabled = start === 0;
  $('#next-photo').disabled = end === images.length;
  $('#photo-position').textContent = (end > start+1 ? 'Zdjęcia ' : 'Zdjęcie ')+(start+1)+(end > start+1 ? '–'+end : '')+' z '+images.length;
}
$('#prev-photo').onclick = () => { photoStart = Math.max(0,photoStart - photoGroup); layoutGallery(); };
$('#next-photo').onclick = () => {
  photoStart = Math.min($('#cook-visual-gallery').children.length-1,photoStart+photoGroup);
  layoutGallery();
};

// Use the browser's real line wrapping, including font scaling. Never discard an instruction.
function fitDirections(node,text,limit,sizes) {
  node.textContent = text;
  for (const size of sizes) {
    node.style.fontSize = size+'px';
    if (node.offsetHeight <= limit) return [text];
  }
  const pages = [];
  let rest = text;
  while (rest.length) {
    let low = 1, high = rest.length;
    while (low < high) {
      const mid = Math.ceil((low+high)/2);
      node.textContent = rest.slice(0,mid);
      if (node.offsetHeight <= limit) low = mid;
      else high = mid-1;
    }
    let cut = low;
    if (low < rest.length) {
      const line = rest.lastIndexOf('\n',low), sentence = rest.lastIndexOf('. ',low), word = rest.lastIndexOf(' ',low);
      if (line > 0) cut = line;
      else if (sentence >= low/2 && sentence < low) cut = sentence + 1;
      else if (word > 0) cut = word;
    }
    pages.push(rest.slice(0,cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  return pages;
}
function layoutCook() {
  if ($('#cook-modal').classList.contains('hidden')) return;
  const box = $('.cook-body'), node = $('#cook-instruction');
  const close = $('#close-cook');
  close.setAttribute('aria-label',showingIngredients ? 'Wróć do kroku' : 'Wyjdź z gotowania');
  close.innerHTML = icon(showingIngredients ? 'Back' : 'Close');
  $('#cook-title').textContent = showingIngredients ? 'Składniki · porcji '+servings : cookRecipe.title;
  $('#cook-reference').hidden = showingIngredients;
  const amounts = $('#cook-amounts');
  if (showingIngredients && document.activeElement === amounts) close.focus({preventScroll:true});
  amounts.hidden = showingIngredients;
  amounts.textContent = 'Składniki · '+servings;
  amounts.setAttribute('aria-pressed',String(showingIngredients));
  amounts.setAttribute('aria-label','Składniki, liczba porcji '+servings);
  layoutGallery();
  const limit = $('#cook-visual').hidden ? box.clientHeight : Math.floor(box.clientHeight * 0.55);
  const compact = box.clientWidth < 520 || box.clientHeight < 280;
  const pages = fitDirections(node,showingIngredients ? ingredientText : directionText,limit,
    showingIngredients ? [20,18] : compact ? [21,19,17] : [26,24,22,20,19]);
  pageCount = pages.length;
  const current = Math.min(showingIngredients ? ingredientPage : readingPage,pageCount-1);
  if (showingIngredients) ingredientPage = current; else readingPage = current;
  node.textContent = pages[current];
  $('#prev-step').disabled = current === 0 && (showingIngredients || cookStepIndex === 0);
  const next = $('#next-step');
  next.textContent = current < pageCount-1 ? 'Czytaj dalej' :
    showingIngredients ? 'Wróć do kroku' : cookStepIndex === cookVariant.steps.length-1 ? 'Zakończ' : 'Następny krok';
  if (pageCount > 1) {
    const position = document.createElement('small');
    position.textContent = 'Część '+(current+1)+' z '+pageCount;
    next.append(position);
  }
}
new ResizeObserver(layoutCook).observe($('.cook-body'));
function toggleIngredients() {
  showingIngredients = !showingIngredients;
  ingredientPage = 0;
  layoutCook();
}
$('#cook-amounts').onclick = toggleIngredients;
function timerLabel(option) {
  return option ? option.action+' '+option.min+(option.max===option.min ? '' : '–'+option.max)+(option.inSeconds?' s':' min') : 'Ustaw minutnik';
}
function timerChoices() {
  const step = cookVariant.steps[cookStepIndex];
  const options = clock.options(step.instruction,step.durationMinutes);
  const reminder = clock.halfway(step.instruction,options.length ? cookVariant.steps[cookStepIndex+1]?.instruction : '');
  return {options,reminder};
}
function renderTimer() {
  const active = clock.step !== null;
  $('#timer-stop').hidden = !active;
  if (active) { updateTimer(); return; }
  $('#timer-display').textContent = '';
  const label = timerLabel(timerChoices().options[0]);
  $('#timer-button').innerHTML = icon('Clock')+' '+escapeHTML(label);
  $('#timer-button').setAttribute('aria-label',/minutnik/i.test(label) ? label : 'Minutnik. '+label);
}
function setupTimer() {
  const {options,reminder} = timerChoices();
  const stages = $('#timer-stages'), presets = $('#timer-presets'), minutes = $('#timer-minutes');
  function choose(index) {
    const option = options[index];
    minutes.max = option?.inSeconds ? '86400' : '1440';
    $('#timer-length span').textContent = option?.inSeconds ? 'Sekundy' : 'Minuty';
    minutes.value = option?.min ?? '';
    minutes.setCustomValidity('');
    $('#timer-half').hidden = !reminder || index !== 0;
    $('#half-check').checked = !$('#timer-half').hidden;
    $('#timer-half span').textContent = 'W połowie przypomnij mi o czynności „'+reminder+'”';
    stages.querySelectorAll('button').forEach((btn,i)=>btn.setAttribute('aria-pressed',String(i===index)));
    presets.replaceChildren();
    if (!option || option.min === option.max) return;
    for (const n of new Set([option.min, Math.round((option.min+option.max)/2), option.max])) {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'secondary-button'; btn.textContent = n+(option.inSeconds?' s':' min');
      btn.onclick = () => { minutes.value = n; minutes.setCustomValidity(''); };
      presets.append(btn);
    }
  }
  stages.replaceChildren();
  options.forEach((option,index)=>{
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'secondary-button'; btn.textContent = timerLabel(option);
    btn.onclick = () => choose(index);
    stages.append(btn);
  });
  choose(0);
  $('#timer-setup').showModal();
}
$('#timer-cancel').onclick = () => $('#timer-setup').close();
$('#timer-minutes').oninput = event => event.target.setCustomValidity('');
$('#timer-minutes').oninvalid = event => event.target.setCustomValidity(event.target.max==='86400' ? 'Podaj od 1 do 86400 sekund.' : 'Podaj pełną liczbę minut od 1 do 1440.');
$('#timer-form').onsubmit = event => {
  event.preventDefault();
  const reminder = $('#half-check').checked ? timerChoices().reminder : null;
  const input = $('#timer-minutes');
  if (!clock.startSeconds(cookStepIndex+1,input.valueAsNumber * (input.max === '86400' ? 1 : 60),Date.now(),reminder)) return;
  $('#timer-setup').close();
  timerInterval = setInterval(updateTimer,250);
  renderTimer();
};
function finishCook() {
  $('#cook-modal').classList.add('hidden');
  $('.app-shell').inert = false;
  $('[data-action="cook"]')?.focus({preventScroll:true});
}
function confirmStop(exit) {
  const dialog = $('#timer-confirm');
  dialog.returnValue = 'cancel';
  dialog.dataset.exit = String(exit);
  $('button[value="cancel"]',dialog).textContent = exit ? 'Gotuj dalej' : 'Anuluj';
  $('#timer-question').textContent = exit ? 'Zatrzymać minutnik i wyjść?' : 'Zatrzymać minutnik?';
  if (!dialog.open) dialog.showModal();
}
function closeCookMode() {
  if (showingIngredients) { toggleIngredients(); return; }
  if (clock.step !== null) confirmStop(true);
  else finishCook();
}
function resetTimer() {
  clearInterval(timerInterval);
  timerInterval = null;
  clock.reset();
  renderTimer();
}
$('#timer-confirm').addEventListener('close', event => {
  if (event.target.returnValue !== 'stop') return;
  resetTimer();
  if (event.target.dataset.exit === 'true') finishCook();
});
$('#timer-stop').onclick = () => confirmStop(false);
function guardExit(event) {
  if (clock.step !== null) { event.preventDefault(); event.returnValue = true; }
}
window.addEventListener('beforeunload', guardExit);
function updateTimer() {
  if (clock.step === null) return;
  const seconds = Math.ceil(clock.remaining()/1000);
  $('#timer-display').textContent = 'Krok '+clock.step+' · '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
  $('#timer-button').removeAttribute('aria-label');
  $('#timer-button').textContent = clock.deadline === null ? 'Wznów' : 'Pauza';
  if (clock.deadline !== null && clock.reminderDue() && !$('dialog[open]')) {
    $('#reminder-title').textContent = clock.reminder+' · krok '+clock.step;
    clock.reminder = null;
    $('#timer-reminder').showModal();
  }
  if (!seconds) {
    $('#timer-reminder').close();
    $('#timer-alert').textContent = 'Czas minął · krok '+clock.step;
    $('#timer-confirm').close('cancel');
    const step = clock.step, secondsToRepeat = clock.halfwayMs / 500;
    resetTimer();
    $('#timer-again').onclick = () => {
      if (!clock.startSeconds(step,secondsToRepeat)) return;
      $('#timer-finished').close();
      timerInterval = setInterval(updateTimer,250);
      renderTimer();
    };
    $('#timer-finished').showModal();
  }
}
document.addEventListener('visibilitychange', updateTimer);

document.addEventListener('click', event => {
  const arrow = event.target.closest('[data-slide]');
  if (arrow) { slide += Number(arrow.dataset.slide); renderFeature(); return; }
  const nav = event.target.closest('[data-view]');
  if (nav) { event.preventDefault(); setView(nav.dataset.view); return; }
  const favorite = event.target.closest('[data-favorite]');
  if (favorite) {
    const id = favorite.dataset.favorite;
    favorites.has(id) ? favorites.delete(id) : favorites.add(id);
    saveStorage(STORAGE.favorites, [...favorites]); updateBadges(); renderRecipes(); return;
  }
  const card = event.target.closest('[data-recipe]');
  if (card && !event.target.closest('[data-favorite]')) { openRecipe(card.dataset.recipe); return; }
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (action === 'back-to-recipes') { closeRecipe(); return; }
  if (action === 'cook') openCookMode();
  if (action === 'add-shopping') event.target.closest('button').textContent = addToShopping(currentRecipe());
  if (action === 'clear-done') saveList(pantryMatcher.removeItems(shopping, item=>item.done));
  if (action === 'clear-shopping') {
    const dialog = $('#clear-shopping');
    dialog.returnValue = '';
    $('#clear-title').textContent = 'Wyczyścić całą listę zakupów ('+shopping.items.length+')?';
    dialog.showModal();
  }
  const change = event.target.closest('[data-step-portions]');
  if (change) {
    matchServings = Math.max(1, Math.min(99, matchServings + Number(change.dataset.stepPortions)));
    renderMatches();
  }
  if (action === 'match') {
    if (stockDraft.name.trim() || stockDraft.quantity.trim()) {
      const form = $('#pantry-form');
      form.dataset.match = 'true';
      try { form.requestSubmit(); } finally { delete form.dataset.match; }
    } else showMatches();
  }
  const editStock = event.target.closest('[data-edit-pantry]');
  if (editStock) {
    const index = Number(editStock.dataset.editPantry);
    stockDraft = {name:pantry[index].name,quantity:pantry[index].quantity ?? '',editing:index};
    renderUtility();
    $('#pantry-form').scrollIntoView({block:'center'});
    $('#pantry-quantity').select();
  }
  if (action === 'cancel-stock') {
    stockDraft = {name:'',quantity:'',editing:null};
    renderUtility();
  }
  const removePantry = event.target.closest('[data-remove-pantry]');
  if (removePantry) {
    const index = Number(removePantry.dataset.removePantry);
    const next = pantry.slice();
    const [item] = next.splice(index,1);
    if (savePantry(next,{index,item},true)) $('[data-action="undo-stock"]').focus();
  }
  if (action === 'undo-stock' && savedRemoval) {
    const next = pantry.slice();
    next.splice(savedRemoval.index,0,savedRemoval.item);
    if (savePantry(next,null,true)) $('#stock-status').textContent = 'Produkt przywrócony.';
  }
  const removeShopping = event.target.closest('[data-remove-shopping]');
  if (removeShopping) saveList(pantryMatcher.removeItems(shopping, (_,index)=>index === Number(removeShopping.dataset.removeShopping)));
  const removeDish = event.target.closest('[data-remove-dish]');
  if (removeDish) {
    const recipeId = shopping.selections[Number(removeDish.dataset.removeDish)].recipeId;
    const selections = shopping.selections.filter(s=>s.recipeId !== recipeId);
    const omitted = shopping.omitted.filter(s=>s.recipeId !== recipeId);
    saveList(pantryMatcher.calculateList({...shopping,selections,omitted},recipes,pantry));
  }
});
document.addEventListener('keydown', event => {
  if ($('dialog[open]')) return;
  if (event.key === 'Escape') { if (!$('#cook-modal').classList.contains('hidden')) closeCookMode(); else closeRecipe(); }
});
$('#search').addEventListener('input', renderRecipes);
$$('#filters select').forEach(select => select.addEventListener('change', renderRecipes));
$('#clear-filters').addEventListener('click', () => { $('#search').value=''; $$('#filters select').forEach(select => select.value=''); renderRecipes(); });
$('#browse-button').addEventListener('click', () => {
  if (detailOpen || view !== 'recipes') setView('recipes');
  $('#workspace').scrollIntoView();
  $('#search').focus({preventScroll:true});
});
$('#detail-panel').addEventListener('change', event => {
  if (event.target.id === 'toggle-weights') showWeights = event.target.checked;
  if (event.target.matches('[data-ready]')) {
    const index = Number(event.target.dataset.ready);
    if (event.target.checked) readyIngredients.add(index); else readyIngredients.delete(index);
  }
  if (event.target.id === 'variant-select') { selectedVariantId = event.target.value; renderDetail(currentRecipe()); }
  if (event.target.id === 'servings-select') { const value = Number(event.target.value); if (Number.isInteger(value) && value >= 1 && value <= 99) { servings = value; readyIngredients.clear(); renderDetail(currentRecipe()); } else event.target.value = servings || currentRecipe().servings; }
  if (event.target.matches('[data-ingredient-weight]')) { ingredientWeights[event.target.dataset.ingredientWeight] = event.target.value; updateCalorieNote(); }
});
$('#detail-panel').addEventListener('input', event => {
  if (event.target.matches('[data-ingredient-weight]')) { ingredientWeights[event.target.dataset.ingredientWeight] = event.target.value; updateCalorieNote(); }
});
function updateCalorieNote() {
  const recipe=currentRecipe(); if(!recipe) return;
  const scale=(servings||recipe.servings)/recipe.servings;
  const energy=detailEnergy(recipe,scale,ingredientWeights);
  $('.calorie-note strong').textContent=energy.label;
  $('.calorie-note small').textContent=energy.note;
  $('#macro-panel').innerHTML=macroPanel(recipe,scale,ingredientWeights,energy.perServing);
  const note=$('#weight-time-note');
  if (note) note.textContent = timeNote(recipe, selectedVariant(recipe));
}
$('#clear-shopping').addEventListener('close', event => {
  if (event.target.returnValue !== 'clear') return;
  saveList(pantryMatcher.shoppingList());
  $('#shopping-name')?.focus();
});
$('#utility-view').addEventListener('submit', event => {
  event.preventDefault();
  if (event.target.id === 'pantry-form') {
    const name = $('#pantry-name').value.trim(); const quantity = $('#pantry-quantity').value.trim();
    const field = $('#pantry-quantity');
    const stock = pantryMatcher.parseStock({name, quantity});
    if (quantity && (!(stock.quantity > 0) || !Number.isFinite(stock.quantity) || !stock.measure)) {
      field.setCustomValidity('Podaj ilość z jednostką, np. 2 szt., 250 g, 0,5 kg lub 1 l. Możesz też zostawić puste pole.');
      field.oninput = () => field.setCustomValidity('');
      field.reportValidity(); return;
    }
    const input = $('#pantry-name');
    if (!name) { input.setCustomValidity('Podaj nazwę produktu.'); input.reportValidity(); return; }
    const match = event.target.dataset.match === 'true';
    const index = stockDraft.editing;
    const duplicate = pantry.find((item,i)=> i !== index && pantryMatcher.key(item.name) === pantryMatcher.key(name) &&
      (!quantity || !item.quantity || pantryMatcher.parseStock(item).measure?.family === stock.measure?.family));
    if (duplicate) {
      const old = pantryMatcher.parseStock(duplicate);
      if (match && (!quantity || old.quantity * old.measure?.multiplier === stock.quantity * stock.measure?.multiplier)) {
        stockDraft = {name:'',quantity:'',editing:null};
        renderUtility(); showMatches(); return;
      }
      input.setCustomValidity('Ten produkt jest już w spiżarni. Wybierz „Edytuj”, żeby zmienić ilość.');
      input.reportValidity(); return;
    }
    const next = pantry.slice();
    next[index ?? pantry.length] = {name,quantity};
    if (savePantry(next)) {
      if (match) showMatches(); else $('#pantry-name').focus();
    }
  }
  if (event.target.id === 'shopping-form') {
    const name = $('#shopping-name').value.trim();
    if (name) {
      const item = {id:`manual-${Date.now()}`,name,quantity:null,unit:'',done:false,from:''};
      saveList({...shopping, items:[...shopping.items,item]});
      $('#shopping-name').focus();
    }
  }
});
$('#utility-view').addEventListener('change', event => {
  const shoppingIndex = event.target.dataset.shoppingCheck;
  if (shoppingIndex != null) {
    shopping.items[Number(shoppingIndex)].done = event.target.checked;
    saveList(shopping, false);
    $('[data-action="clear-done"]').disabled = !shopping.items.some(i=>i.done);
  }
});
$('#close-cook').addEventListener('click',closeCookMode);
$('#cook-modal').addEventListener('click',event=>{if(event.target.id==='cook-modal')closeCookMode();});
$('#prev-step').onclick = () => {
  if (showingIngredients) { ingredientPage = Math.max(0,ingredientPage-1); layoutCook(); }
  else if (readingPage) { readingPage--; layoutCook(); }
  else if (cookStepIndex > 0) { cookStepIndex--; renderCookStep(); }
};
$('#next-step').onclick = () => {
  if (showingIngredients) {
    if (ingredientPage < pageCount-1) { ingredientPage++; layoutCook(); } else toggleIngredients();
  } else if (readingPage < pageCount-1) { readingPage++; layoutCook(); }
  else if (cookStepIndex < cookVariant.steps.length-1) { cookStepIndex++; renderCookStep(); }
  else closeCookMode();
};
$('#timer-button').onclick = () => {
  if (clock.step === null) setupTimer();
  else { clock.toggle(); renderTimer(); }
};

function normalizeStagedRecipe(source) {
  const timeSource = source.sourceTimesMinutes ?? {};
  const minimum = Number(timeSource.cookingMin ?? timeSource.cooking ?? 0);
  const maximum = Number(timeSource.cookingMax ?? timeSource.cooking ?? minimum);
  const sourceCalories = source.nutrition?.kcalPerServingSource ?? source.nutrition?.kcalPerServingEstimate ?? null;
  const variants = source.variants ?? source.deviceVariants ?? [];
  const times = variants.map(variant=>{
    const time=variant.timeMinutes;
    return time!=null && typeof time!=='object' ? Math.trunc(Number(time)) :
      Math.floor((Number(time?.min ?? minimum)+Number(time?.max ?? maximum))/2);
  });
  const photo = source.media?.dishPhoto;
  const mediaSources = photo?.path ? [{
    id: `${source.id}-dish-photo`, title: source.title, localPath: `recipes/${photo.path.split('/').pop()}`,
    url: photo.source ?? null, publisher: photo.author ?? null, license: photo.license ?? null,
    permissionStatus: photo.permissionStatus ?? 'PERMISSION_CONFIRMED', usageNote: photo.usage ?? null,
  }] : [];
  return {
    id: source.id, title: source.title, description: `Przepis źródłowy · ${source.sources?.[0]?.publisher ?? 'szczegóły w źródłach'}`,
    category: stagedCategory(source.category), cuisines: [source.cuisine ?? 'Inna'], servings: Number(source.servings ?? 1),
    preparationMinutes: Number(timeSource.preparation ?? 0), cookingMinutes: maximum > 0 ? Math.floor((minimum + maximum) / 2) : times[0] ?? 0,
    ingredients: (source.ingredients ?? []).map(stagedIngredient),
    preparationVariants: variants.map((variant,index) => {
      const time = variant.timeMinutes;
      const settings = [];
      if (variant.program) settings.push({name:'Program',value:String(variant.program)});
      if (variant.heatingSchedule) settings.push({name:'Etapy pieczenia',value:String(variant.heatingSchedule)});
      if (variant.extraBatchTime) settings.push({name:'Kolejna partia',value:String(variant.extraBatchTime)});
      if (variant.batchMassGrams) settings.push({name:'Masa partii',value:`${variant.batchMassGrams.min ?? ''}–${variant.batchMassGrams.max ?? ''} g`});
      return {id:`${source.id}-${index+1}-${variant.id ?? 'method'}`, device:variant.device ?? 'Garnek', title:variant.program ?? variant.device ?? 'Przygotowanie', totalMinutes:times[index], minimumMinutes:time?.min ?? null, maximumMinutes:time?.max ?? null, temperatureCelsius:variant.temperatureCelsius ?? null, deviceModel:variant.deviceModel ?? null, verification:variant.verification ?? variant.status ?? 'Niezweryfikowane', settings, steps:(variant.steps ?? []).map((instruction,stepIndex) => ({order:stepIndex+1,instruction:String(instruction),durationMinutes:variant.stepTimersMinutes?.[stepIndex+1] ?? null,temperatureCelsius:null,tip:null})), source:null};
    }),
    sources:(source.sources ?? []).map(item => ({title:item.title,url:item.url ?? null,publisher:item.publisher ?? null,accessDate:item.accessDate ?? null,verificationNote:(item.usedFor ?? []).join('; ')})),
    mediaSources, sourceKcalPer100g:source.nutrition?.kcalPer100gSource, sourceKcalPerServing:sourceCalories == null ? null : Math.trunc(Number(sourceCalories)), calorieBasis:source.nutrition?.basis ?? source.nutrition?.status ?? null,
    notes:[source.yield ? `Wydajność: ${source.yield.quantity} ${source.yield.unit}.` : null,source.nutrition?.basis,source.nutrition?.status,...(source.coverageGaps ?? [])].filter(Boolean).join('\n'),
    kcalPerServing:sourceCalories == null ? null : Math.trunc(Number(sourceCalories)), totalKcal:sourceCalories == null ? null : Math.trunc(Number(sourceCalories))*Number(source.servings ?? 1),
  };
}
const existingRecipes = Array.isArray(window.COOKBOOK_RECIPES) ? window.COOKBOOK_RECIPES : [];
const existingIds = new Set(existingRecipes.map(recipe => recipe.id));
recipes = [...existingRecipes, ...(Array.isArray(window.STAGED_RECIPES) ? window.STAGED_RECIPES : []).filter(recipe => !existingIds.has(recipe.id)).map(normalizeStagedRecipe)].map(forCatalog);
if (recipes.length) {
  recipes = [...ideas.map(id => recipes.find(r=>r.id===id)).filter(Boolean), ...recipes.filter(r => !ideas.includes(r.id))];
  initFilters(); renderFeature();
  selectedId = recipes[0]?.id ?? null;

  renderRecipes(); updateBadges();
} else {
  $('#result-count').textContent = 'Błąd katalogu';
  $('#recipe-list').innerHTML = '<div class="utility-empty">Nie wczytano katalogu przepisów. Odśwież stronę po połączeniu z internetem.</div>';
}
