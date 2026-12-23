const test = require('node:test');
const assert = require('node:assert/strict');
const {rank, parseStock, shoppingList, calculateList, removeItems} = require('../docs/pantry.js');

const ingredient = (name, quantity, unit, optional = false) => ({name, quantity, unit, optional});
const dish = (id, ...ingredients) => ({id, title:id, servings:2, ingredients});
const recipe = dish('Naleśniki',
  ingredient('Jajka', 4, 'szt.'), ingredient('Mąka pszenna', 300, 'g'),
  ingredient('Mleko', 250, 'ml'), ingredient('Sól', null, 'do smaku'), ingredient('Dżem', 100, 'g', true));
const second = dish('Chleb', ingredient('Mąka', 0.5, 'kg'), ingredient('Mleko', 0.5, 'l'));
const pantry = [{name:'jajko', quantity:'3 szt.'}, {name:'mąki', quantity:'0,4 kg'}, {name:'Mleko', quantity:'250ml'}, {name:'sol'}];
const select = (r, servings = r.servings) => ({recipeId:r.id, servings});
const add = (list, r, count) => calculateList(list, [recipe, second], pantry, select(r,count));
const needs = list => list.items.map(i=>[i.name, i.quantity, i.unit]);

test('one serving can use everything from the pantry without spending stock twice', () => {
  const list = add(shoppingList(), recipe, 1);
  assert.deepEqual(list.items, []);
  assert.deepEqual(list.selections, [select(recipe,1)]);
  assert.equal(rank([recipe], pantry, 1)[0].tier, 0);
  assert.deepEqual(needs(add(list, second)), [['Mąka pszenna',250,'g'],['Mleko',375,'ml']]);
});
test('trzy jajka lepiej pasują do dania z czterech niż do dania z dziesięciu', () => {
  const eggs = n => dish(String(n), ingredient('jajka',n,'szt.'));
  const rows = rank([eggs(10), eggs(4)], [{name:'jajko',quantity:'3 szt.'}], 2);
  assert.deepEqual(rows.map(x=>x.recipe.id), ['4','10']);
  assert.equal(rows[0].score, .75);
});
test('actual scrambled eggs recipe subtracts available eggs and respects portion count', () => {
  const eggs = require('../docs/data/recipes.json').find(r=>r.title === 'Jajecznica ze szczypiorkiem');
  const list = calculateList(shoppingList(), [eggs], pantry, select(eggs, 1));
  assert.deepEqual(needs(list), [['Masło',5,'g'],['Szczypiorek',5,'g']]);
  assert.deepEqual(needs(calculateList(list,[eggs],pantry,select(eggs,2)))[0], ['Jajka',1,'szt.']);
});
test('adding twice replaces servings and preserves checked rows when need is unchanged', () => {
  const list = add(shoppingList(),recipe);
  assert.deepEqual(needs(list), [['Jajka',1,'szt.']]);
  list.items[0].done = true;
  assert.deepEqual(add(list,recipe),list);
  const more = add(list,recipe,4);
  assert.equal(more.selections.length,1);
  assert.deepEqual(needs(more), [['Jajka',5,'szt.'],['Mąka pszenna',200,'g'],['Mleko',250,'ml']]);
  assert.equal(more.items[0].done,false);
});
test('quantities aggregate before stock deductions including spoon units and repeated ingredients', () => {
  const soup = dish('Zupa',ingredient('Oliwa',2,'łyżki'),ingredient('Oliwa z oliwek',1,'łyżeczka'));
  const jars = [{name:'Oliwa',quantity:'15 ml'},{name:'Oliwa',quantity:'5 ml'}];
  assert.deepEqual(needs(calculateList(shoppingList(),[soup],jars,select(soup))), [['Oliwa',1,'łyżki']]);
});
test('unknown quantities and mass versus volume need checking, optional ingredients are excluded', () => {
  const stock = [{name:'Mleko',quantity:'250 g'},{name:'mąka',quantity:''}];
  const list = calculateList(shoppingList(),[recipe],stock,select(recipe));
  assert.deepEqual(list.items.filter(i=>i.check).map(i=>i.name), ['Mąka pszenna','Mleko']);
  assert.equal(list.items.length,4);
  assert.deepEqual(rank([recipe],stock,2)[0].checks, ['Mąka pszenna (300 g)','Mleko (250 ml)']);
  assert.equal(rank([recipe],[],2).length,0);
  assert.equal(rank([recipe],[{name:'Dżem'}],2).length,0);
});
test('old and handwritten items survive recipe changes, removal of bought items, and reload', () => {
  const old = [{id:'old',name:'Sałata',from:'Inne danie',done:false},{id:'manual-1',name:'Chleb',done:false}];
  const list = add(shoppingList(old),recipe);
  list.items.at(-1).done = true;
  const clean = removeItems(list, item=>item.done);
  assert.deepEqual(clean.items,old);
  const loaded = shoppingList(JSON.parse(JSON.stringify(clean)));
  const next = add(loaded, second);
  assert.deepEqual(next.items.slice(0,2),old);
  assert.ok(!next.items.some(i=>i.name==='Jajka'));
  assert.ok(add(next, recipe).items.some(i=>i.name==='Jajka'));
});
test('full clear and removal of the final item reset selections and suppression', () => {
  const original = add(shoppingList(),recipe);
  const cleared = removeItems(original,(_,index)=>index===0);
  assert.deepEqual(cleared, {items:[],selections:[],omitted:[]});
  assert.deepEqual(needs(add(cleared,second)), [['Mąka',0.1,'kg'],['Mleko',0.25,'l']]);
});
test('editing stock recalculates the plan with no loss of manual items', () => {
  const handwritten = {name:'Papier',id:'manual-1',done:true};
  const initial = add(shoppingList([handwritten]),recipe);
  const stocked = calculateList(initial,[recipe],[...pantry,{name:'jajko',quantity:'1 szt.'}]);
  assert.deepEqual(stocked.items,[handwritten]);
  assert.deepEqual(calculateList(stocked,[recipe],pantry),initial);
});
test('stock parser accepts Polish decimals and rejects invalid quantities', () => {
  assert.equal(parseStock({quantity:'0,5kg'}).quantity,0.5);
  assert.equal(parseStock({quantity:'2,3,4 kg'}).quantity,null);
  assert.equal(parseStock({quantity:'3 koty'}).measure,undefined);
  assert.equal(parseStock({quantity:'3 kg mąki'}).quantity,null);
});

test('ząbki, główki i sztuki czosnku mają niezależne zapasy', () => {
  const dishWithGarlic = dish('Sos', ingredient('Czosnek', 3, 'ząbki'));
  const stock = [{name:'czosnek',quantity:'2 główki'}, {name:'czosnek',quantity:'4 szt.'}];
  assert.equal(rank([dishWithGarlic],stock,2)[0].tier,1);
  stock.push({name:'czosnek',quantity:'2 zabki'});
  const plan = calculateList(shoppingList(),[dishWithGarlic],stock,select(dishWithGarlic));
  assert.deepEqual(needs(plan),[['Czosnek',1,'ząbki']]);
  stock.push({name:'czosnek',quantity:'1 ząbek'});
  assert.equal(rank([dishWithGarlic],stock,2)[0].tier,0);
  assert.deepEqual(calculateList(plan,[dishWithGarlic],stock).items,[]);
});

test('jednostki opisowe mają własne grupy i rozpoznają odmiany w spiżarni', () => {
  const pairs = [['kromka','kromki'], ['plaster','plasterków'], ['ząbek','ząbków'],
    ['główka','główki'], ['gałązka','gałązek'], ['łodyga','łodygi'], ['pęczek','pęczków'],
    ['liść','liście'], ['arkusz','arkuszy'], ['strąk','strąków'], ['opakowanie','opakowań']];
  const families = new Set();
  for (const [label,inflected] of pairs) {
    const stock = parseStock({quantity:'2 '+ inflected});
    assert.ok(stock.measure);
    families.add(stock.measure.family);
    assert.deepEqual(stock.measure,parseStock({quantity:'1 '+label}).measure);
  }
  assert.equal(families.size, pairs.length);
  assert.notDeepEqual(parseStock({quantity:'1 szt.'}).measure,parseStock({quantity:'1 ząbek'}).measure);
  const snack = dish('Kanapki', ingredient('Chleb',2,'grube kromki'));
  assert.equal(rank([snack],[{name:'chleb',quantity:'2 kromki'}],2)[0].tier,0);
});

test('nieznane jednostki nie są sumowane do jednej pozycji', () => {
  const soup = dish('Zupa', {...ingredient('Bulion',2,''),preparation:'kostki'},
    {...ingredient('Bulion',1,''),preparation:'szklanka'});
  assert.deepEqual(needs(calculateList(shoppingList(),[soup],[],select(soup))),
    [['Bulion',2,'kostki'],['Bulion',1,'szklanka']]);
});
