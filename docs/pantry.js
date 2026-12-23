// Same ingredient groups as RecipeMatcher.kt. Only explicit aliases count as stock.
const pantryMatcher = (() => {
  const fold = text => String(text).toLowerCase().trim().replaceAll('ł','l').normalize('NFD').replace(/\p{Mn}+/gu,'').replace(/\s+/g,' ');
  // Both entry points consume the aliases generated from the Kotlin catalog.
  const rules = typeof window !== 'undefined' ? window.CATALOG_RULES : JSON.parse(
    require('node:fs').readFileSync(require.resolve('./data/nutrition.js'), 'utf8')
      .split('window.CATALOG_RULES = ')[1].trim().replace(/;$/, '')
  );
  const aliases = new Map(Object.entries(rules.aliases));
  const key = name => aliases.get(fold(name)) ?? fold(name);
  const amounts = new Intl.NumberFormat('pl-PL', {maximumFractionDigits:3});
  const measures = new Map(Object.entries({
    g:['mass',1], kg:['mass',1000], ml:['volume',1], l:['volume',1000],
    'łyżeczka':['volume',5], 'łyżka':['volume',15], 'szt.':['count',1],
    szczypta:['pinch',1],
  }));
  const units = new Map();
  for (const [name, label] of Object.entries(rules.units)) {
    // A clove, a head and a generic piece are independent units, even for the same product.
    const [family,multiplier] = measures.get(label) ?? [fold(label),1];
    units.set(fold(name),{family,multiplier});
  }
  const sizes = new Set(rules.sizes.map(fold));
  const qualifiers = new Set([...sizes,...rules.qualifiers.map(fold)]);
  function unit(text) {
    const [first,second] = fold(text).split(/[,;:\s]+/);
    if (units.has(first)) return units.get(first);
    if (qualifiers.has(first) && units.has(second)) return units.get(second);
    if (sizes.has(first) && (!second || second==='lub')) return units.get('szt.');
  }
  function broader(name) {
    if (name.endsWith(' kurczaka') || name.startsWith('udka kurczaka ')) return 'kurczak';
    if (name.startsWith('makaron ') || ['spaghetti','penne','tagliatelle','fusilli'].includes(name)) return 'makaron';
    if (name.startsWith('ser ') || ['parmezan','mozzarella','cheddar','feta'].includes(name)) return 'ser';
    if (name.startsWith('ryz ')) return 'ryz';
  }
  function group(items) {
    const groups = new Map();
    for (const item of items) {
      const name = key(item.name);
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(item);
    }
    return groups;
  }
  function parseStock(item) {
    const match = String(item.quantity ?? '').trim().match(/^([+-]?\d+(?:[.,]\d+)?)\s*([\p{L}.]*)$/u);
    const quantity = match ? Number(match[1].replace(',','.')) : null;
    return {name:item.name, quantity, measure:unit(item.unit || match?.[2] || '')};
  }
  function stockIndex(pantry) {
    return group(pantry.map(parseStock).filter(x=>x.quantity == null || x.quantity > 0));
  }
  function compareStock(supply, family, required) {
    let remaining = required;
    let uncertain = false;
    for (const item of supply) {
      if (item.quantity == null || !family || item.measure?.family !== family) uncertain = true;
      else remaining -= item.measure.multiplier * item.quantity;
    }
    return {remaining:remaining > 1e-9 ? remaining : 0, uncertain};
  }
  function rank(recipes, pantry, servings) {
    const stock = stockIndex(pantry);
    if (!stock.size) return [];
    const results = [];
    for (const recipe of recipes) {
      const groups = group(recipe.ingredients.filter(i=>!i.optional));
      const available=[], checks=[], missing=[];
      let partial=0;
      for (const [name, items] of groups) {
        const label = items[0].name;
        const supply = stock.get(name);
        const measured = items.filter(i=>i.quantity != null);
        const first = measured[0];
        const base = first && unit(first.unit);
        const compatible = base && measured.every(i=>unit(i.unit)?.family === base.family);
        const needed = compatible ? measured.reduce((n,i)=>n+Number(i.quantity)*unit(i.unit).multiplier,0)*servings/recipe.servings : 0;
        const describe = amount => amount > 0 ? label+' ('+amounts.format(amount)+' '+first.unit+')' : label;
        const full = describe(compatible ? needed/base.multiplier : 0);
        if (!supply) {
          if (stock.has(broader(name))) checks.push(label+' – sprawdź rodzaj');
          else missing.push(full);
        } else if (!measured.length) available.push(label);
        else if (!compatible) checks.push(label+' – sprawdź jednostkę');
        else {
          const {remaining, uncertain} = compareStock(supply, base.family, needed);
          if (!remaining) available.push(label);
          else if (uncertain) checks.push(describe(remaining/base.multiplier));
          else {
            partial += needed > 0 ? Math.max(0, 1 - remaining/needed) : 0;
            missing.push(describe(remaining/base.multiplier));
          }
        }
      }
      const score = (available.length + checks.length*0.75 + partial)/groups.size;
      if (!(score > 0)) continue;
      const tier = missing.length ? (missing.length <= 2 ? 2 : 3) : (checks.length ? 1 : 0);
      results.push({recipe, available, checks, missing, score, tier, count:groups.size});
    }
    return results.sort((a,b)=>a.tier-b.tier || b.score-a.score || a.missing.length-b.missing.length ||
      b.available.length-a.available.length || (a.recipe.preparationMinutes+a.recipe.cookingMinutes)-(b.recipe.preparationMinutes+b.recipe.cookingMinutes));
  }
  // Keep the original ingredient amounts in the catalog. Only a recipe ID and
  // its portion count are needed to recompute the whole list after a change.
  function shoppingList(saved = []) {
    // Older rows had no link to a recipe ID. Preserve them like handwritten items.
    const items = Array.isArray(saved) ? saved : saved.items;
    return {
      items: Array.isArray(items) ? items : [],
      selections: Array.isArray(saved.selections) ? saved.selections : [],
      omitted: Array.isArray(saved.omitted) ? saved.omitted : [],
    };
  }
  function removeItems(list, shouldRemove) {
    const removed = list.items.filter(shouldRemove);
    const items = list.items.filter(row => !removed.includes(row));
    if (!items.length) return shoppingList();
    const omitted = [...list.omitted];
    for (const row of removed) {
      for (const id of row.recipeIds ?? []) omitted.push({recipeId:id, itemId:row.id});
    }
    return {...list, items, omitted};
  }
  function calculateList(list, recipes, pantry, selection) {
    const selected = new Map(list.selections.map(s=>[s.recipeId,s]));
    if (selection) selected.set(selection.recipeId, selection);
    const selections = [...selected.values()];
    const omitted = list.omitted.filter(x=>x.recipeId !== selection?.recipeId);
    const stock = stockIndex(pantry);
    const requests = new Map();
    for (const {recipeId, servings} of selections) {
      const recipe = recipes.find(r=>r.id === recipeId);
      if (!recipe) continue;
      for (const [index,ingredient] of recipe.ingredients.entries()) {
        if (ingredient.optional) continue;
        const canonical = key(ingredient.name);
        const measured = ingredient.quantity != null;
        const base = measured && unit(ingredient.unit);
        const family = measured ? (base?.family ?? ['custom',recipeId,index]) : ['unmeasured',ingredient.unit];
        const id = JSON.stringify([canonical, family]);
        // Keep dismissals from lists created before individual units were distinguished.
        const legacyFamily = !measured ? 'unmeasured' : family === 'zabek' ? 'count' : 'custom:' + fold(ingredient.unit);
        const legacyId = JSON.stringify([canonical,legacyFamily]);
        if (omitted.some(x=>(x.itemId === id || x.itemId === legacyId) && x.recipeId === recipeId)) continue;
        if (!requests.has(id)) requests.set(id, {
          id, canonical, base, name:ingredient.name, unit:ingredient.unit || ingredient.preparation || '', sources:new Map(), required:measured ? 0 : null
        });
        const request = requests.get(id);
        request.sources.set(recipeId, recipe.title);
        if (measured) request.required += Number(ingredient.quantity) * servings / recipe.servings * (base?.multiplier ?? 1);
      }
    }
    // Subtract the stock once per unit family, even if several recipes use it.
    const items = list.items.filter(row=>!row.recipeIds);
    const previous = new Map(list.items.map(row=>[row.id,row]));
    for (const {id, canonical, base, name, unit, sources, required} of requests.values()) {
      const supply = stock.get(canonical) ?? [];
      let quantity = null;
      let check = false;
      if (required == null) {
        if (supply.length) continue;
      } else {
        const {remaining, uncertain} = compareStock(supply, base?.family, required);
        if (!remaining) continue;
        quantity = remaining / (base?.multiplier ?? 1);
        check = uncertain;
      }
      const old = previous.get(id);
      const done = Boolean(old?.done && (quantity == null || quantity <= old.quantity + 1e-9 && unit === old.unit));
      items.push({id, name, unit, quantity, check, done, recipeIds:[...sources.keys()], from:[...sources.values()].join(', ')});
    }
    return {items, selections, omitted};
  }
  return {key, rank, parseStock, shoppingList, calculateList, removeItems};
})();

if (typeof module !== 'undefined') module.exports = pantryMatcher;
