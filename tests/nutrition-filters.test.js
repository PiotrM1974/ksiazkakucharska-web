const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const read = file => fs.readFileSync(__dirname + '/../docs/' + file, 'utf8');
const app = read('app.js');
const slice = (a,b) => app.slice(app.indexOf(a), app.indexOf(b,app.indexOf(a)));
const env = {window:{}};
vm.runInNewContext([
  read('data/nutrition.js'), read('data/staged-recipes.js'),
  slice('const stepDeviceRules =','const stepPhotos ='),
  slice('const nutritionKeys =','function saveList('),
  slice('const searchKey =','function renderRecipes()'),
  slice('function normalizeStagedRecipe(','const existingRecipes ='),
  slice('function forCatalog(','function variantLabel(')
].join('\n'),env);
const catalog = [...JSON.parse(read('data/recipes.json')), ...env.window.STAGED_RECIPES.map(env.normalizeStagedRecipe)].map(env.forCatalog);
const find = (filters, words=[]) => catalog.filter(r => env.recipeMatches(r, words, filters)).map(r=>r.id);

test('nutrition boundaries, missing energy and impossibly high protein', () => {
  const match = (protein, proteinPerServing, kcalPerServing) =>
    env.matchesNutrition({proteinPerServing,kcalPerServing},{protein});
  assert.equal(match('high',20,400), true);
  assert.equal(match('high',19.99,400), false);
  assert.equal(match('source',12,400), true);
  assert.equal(match('source',11.99,400), false);
  assert.equal(match('high',25,null), false);
  assert.equal(match('grams25',25,null), true);
  assert.equal(match('grams25',25,70), false);
  assert.equal(match('source',null,100), false);
  for (const [kcalPerServing,expected] of [[400,'light'],[401,'medium'],[600,'medium'],[601,'large'],[null,null],[0,null]]) {
    assert.deepEqual(['light','medium','large'].filter(energy=>env.matchesNutrition({kcalPerServing},{energy})),expected?[expected]:[]);
  }
});

test('protein measurements use broth values and exclude extras and incompatible units', () => {
  const r={servings:2,isUserCreated:true,ingredients:[
    {name:'PIERS Z KURCZAKA',unit:'kg',quantity:0.2},
    {name:'Jajka',unit:'szt.',quantity:2},
    {name:'Bulion wołowy',unit:'g',quantity:500},
    {name:'Wołowina',unit:'l',quantity:1},
    {name:'Ser feta',unit:'g',quantity:200,optional:true}
  ]};
  assert.equal(env.estimateProtein(r),29.35);
  assert.equal(env.estimateProtein(r,2),29.35);
  assert.equal(env.estimateProtein(r,1,{1:60}),30.6);
  assert.equal(env.estimateProtein({...r,ingredients:r.ingredients.slice(3)}),null);
});

test('daily target splits into three portions with no rounding over budget', () => {
  for (const [daily,limit] of Object.entries({1800:600,2000:666,2200:733,2400:800})) {
    assert.equal(env.matchesNutrition({kcalPerServing:limit},{daily}),true);
    assert.equal(env.matchesNutrition({kcalPerServing:limit+1},{daily}),false);
    assert.equal(env.matchesNutrition({kcalPerServing:null},{daily}),false);
    assert.equal(env.matchesNutrition({kcalPerServing:200,needsNutritionReview:true},{daily}),false);
  }
  assert.deepEqual(find({daily:'1800',energy:'large'}),[]);
  assert.ok(find({daily:'2000',energy:'large',protein:'high'}).length);
});

test('each recipe has per-serving macros, with weight changes and frying accounted for', () => {
  for (const r of catalog) {
    const m=env.estimateMacros(r);
    assert.ok(m && !m.missing,r.id);
    assert.ok([m.protein,m.fat,m.carbs].every(n=>Number.isFinite(n) && n>=0),r.id);
    assert.deepEqual(env.estimateMacros(r,2),m,r.id);
    assert.match(env.macroPanel(r,1,{},r.kcalPerServing),/Białko.*Tłuszcz.*Węglowodany/,r.id);
  }
  assert.ok(env.estimateMacros(catalog.find(r=>r.id==='pl50-47')).fat<40);
  const egg={servings:1,ingredients:[{name:'Jajko',unit:'szt.',quantity:1}]};
  const m=env.estimateMacros(egg,1,{0:100});
  assert.equal(m.protein,12.5);
  assert.equal(m.carbs,0.72);
  assert.equal(m.fat,9.51);
});

test('catalog results respect active filters and source data', () => {
  const filters = {category:'Śniadania', cuisine:'Polska', protein:'high', energy:'light'};
  assert.deepEqual(find(filters,['twarozek']),['pl20-11']);
  assert.deepEqual(find({...filters,protein:'grams25'},['twarozek']),[]);
  const high = find({protein:'high'});
  const source = new Set(find({protein:'source'}));
  assert.ok(high.length > 0 && high.every(id=>source.has(id)));
  assert.equal(catalog.find(r=>r.id==='american-chicken-gumbo-01').proteinPerServing,48);
  for (const id of ['japanese-souffle-pancakes-01','bonus-airfryer-crispy-chickpeas']) assert.ok(!high.includes(id));
  assert.deepEqual(find({}),catalog.map(r=>r.id));
});

test('Polska • 20 nowych dań łączy filtr Airfryera z kategorią i pełnym makro', () => {
  const dishes = catalog.filter(r => r.id.startsWith('pla20-'));
  assert.equal(dishes.length, 20);
  const polishAir = find({cuisine:'Polska',device:'Airfryer'});
  const names = new Set(catalog.filter(r => !r.id.startsWith('pla20-')).map(r => env.ingredientKey(r.title)));
  for (const r of dishes) {
    const title = env.ingredientKey(r.title);
    assert.ok(!names.has(title), r.title);
    names.add(title);
    assert.equal(polishAir.filter(id => id === r.id).length, 1, r.title);
    assert.ok(env.recipeMatches(r, [], {cuisine:'Polska', category:r.category, device:'Airfryer'}), r.id);
    assert.ok(!env.recipeMatches(r, [], {device:'Piekarnik'}), r.id);
    const m = env.estimateMacros(r);
    assert.ok(m && !m.missing && [m.protein,m.fat,m.carbs].every(v => Number.isFinite(v) && v >= 0), r.id);
    assert.ok(r.kcalPerServing > 0 && r.servings > 0, r.title);
  }
});

test('Ręczne masy • wartość na porcję pozostaje dostępna, także po wyczyszczeniu pól', () => {
  env.fmt=String;
  vm.runInContext(slice('function sourceEnergy(', 'function qtyText('),env);
  for (const recipe of catalog) {
    const manual=env.detailEnergy(recipe,1,{0:100});
    assert.ok(Number.isFinite(manual.perServing),recipe.id);
    if (recipe.id.startsWith('pla20-')) {
      const weights=Object.fromEntries(recipe.ingredients.map((item,i)=>[i,10]));
      const m=env.estimateMacros(recipe,1,weights);
      assert.equal(env.detailEnergy(recipe,1,weights).perServing,Math.round(4*(m.protein+m.carbs)+9*m.fat),recipe.id);
    }
  }
  const duck=catalog.find(x=>x.id==='pla20-04');
  for(const weights of [{0:175},{0:175,1:150,2:2,3:3,4:1}]) {
    assert.equal(env.detailEnergy(duck,1,weights).perServing,385);
  }
  assert.equal(env.detailEnergy(duck,1,{0:''}).perServing,735);
  assert.equal(env.detailEnergy(duck,2,{0:350}).perServing,385);
  const own={...duck,isUserCreated:true,ingredients:[...duck.ingredients,{name:'Mieszanka własna',quantity:1,unit:'g'}]};
  const partial=env.detailEnergy(own,1,{0:175});
  assert.equal(partial.perServing,null);
  assert.match(partial.note,/Mieszanka własna/);
});
test('Airfryer • etapy i czas kolejnej partii są dostępne po imporcie',()=>{
  const variant = n=>catalog.find(r=>r.id==='pla20-'+n).preparationVariants[0];
  for(const [n,t] of [['03','160°C przez 30 min → 180°C przez 10–15 min'],['04','200°C przez 8 min → 160°C przez 10–15 min'],['19','Spód 160°C przez 3 min → masa 150°C przez 12 min']]){
    assert.equal(variant(n).settings.find(x=>x.name==='Etapy pieczenia').value,t);
  }
  for(const n of [10,12,13,15,17,18]) assert.match(variant(n).settings.find(x=>x.name==='Kolejna partia').value,/min/);
});
