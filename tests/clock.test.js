const test = require('node:test');
const assert = require('node:assert/strict');
const Clock = require('../docs/clock.js');

test('minutnik rozpoznaje czynność po przygotowaniu składników', () => {
  const clock = new Clock();
  assert.equal(clock.options('Zagnieć ciasto. Schłodź przez 20 minut.')[0].action, 'Schłodź');
  assert.equal(clock.options('Dociśnij i podpiecz w 160°C przez 3 minuty.')[0].action, 'Podpiecz');
  assert.equal(clock.options('Strąki obgotuj przez 3 minuty.')[0].action, 'Obgotuj');
});

test('odliczanie pozostaje przy pierwotnym kroku po zmianie widoku', () => {
  const clock = new Clock();
  assert.ok(clock.start(2, 10, 1000));
  assert.equal(clock.start(3, 5, 2000), false);
  assert.equal(clock.step, 2);
  assert.equal(clock.remaining(21000), 580000);
  clock.toggle(21234);
  assert.equal(clock.remaining(990000), 579766);
  clock.toggle(990000);
  assert.equal(clock.remaining(1569765), 1);
  assert.equal(clock.remaining(1569766), 0);
  clock.reset();
  assert.equal(clock.step, null);
});
test('czas wymaga poprawnego wyboru', () => {
  const clock = new Clock();
  for (const n of [0, -1, 1500, 0.1, NaN]) assert.equal(clock.start(1,n), false);
  assert.deepEqual(clock.range('10–15 minut'), [10,15]);
  assert.equal(clock.range('8–10 kawałków, piecz 15 minut'), null);
});
test('pieczenie przed dopiekaniem w obu wariantach', () => {
  const clock = new Clock();
  const fs = require('node:fs');
  const vm = require('node:vm');
  const ctx = {window:{}};
  vm.runInNewContext(fs.readFileSync(__dirname+'/../docs/data/staged-recipes.js','utf8'),ctx);
  const cake = ctx.window.STAGED_RECIPES.find(r=>r.id.endsWith('lemon-drizzle-cake'));
  const step = temp=>cake.variants.find(v=>v.temperatureCelsius===temp).steps[2];
  assert.deepEqual(clock.options(step(150)),[{action:'Piecz',min:35,max:35},{action:'Dopiecz',min:3,max:5}]);
  assert.deepEqual(clock.range(step(160)),[60,70]);
  assert.equal(clock.range(step(150)),null);
});
test('połowa czasu uwzględnia pauzę i podpowiedź w następnym kroku', () => {
  const clock = new Clock();
  const reminder = clock.halfway('Piecz 15 minut.', 'W połowie potrząśnij koszem.');
  assert.equal(reminder,'Potrząśnij koszem');
  clock.start(3,15,0,reminder);
  clock.toggle(12345); clock.toggle(22345);
  assert.equal(clock.reminderDue(459999),false);
  assert.equal(clock.reminderDue(460000),true);
  assert.equal(clock.reminderDue(910000),false);
});
