'use strict';
function portionText(id, text, servings, base) {
  if (!text || servings === base || !(servings > 0 && base > 0)) return text;
  const rules = typeof module !== 'undefined' ? require('./data/portion-rules.js') : portionRules;
  const template = rules[id]?.[text];
  if (typeof template !== 'string') return text;
  return template.replace(/\{([^{}]+)}/g, (_, token) => {
    const [amount, one, few, many] = token.split('|');
    const value = Number(amount.replace(',', '.')) * servings / base;
    if (!one) return String(Math.round(value * 1000) / 1000).replace('.', ',');
    const n = Math.max(1, Math.round(value));
    const form = n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14) ? few : many;
    return n + ' ' + form;
  });
}
if (typeof module !== 'undefined') module.exports = portionText;
