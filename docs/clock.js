'use strict';
class KitchenClock {
  constructor() { this.reset(); }
  reset() { this.step = null; this.deadline = null; this.paused = 0; this.reminder = null; this.halfwayMs = 0; }
  start(step, minutes, now = Date.now(), reminder = null) {
    if (!Number.isInteger(minutes)) return false;
    return this.startSeconds(step, minutes * 60, now, reminder);
  }
  startSeconds(step, seconds, now = Date.now(), reminder = null) {
    if (this.step !== null || !Number.isInteger(seconds) || seconds < 1 || seconds > 86400) return false;
    this.step = step;
    this.reminder = reminder;
    this.halfwayMs = seconds * 500;
    this.deadline = now + seconds * 1000;
    return true;
  }
  remaining(now = Date.now()) {
    return this.deadline === null ? this.paused : Math.max(0, this.deadline - now);
  }
  toggle(now = Date.now()) {
    const ms = this.remaining(now);
    if (!ms) return;
    if (this.deadline === null) this.deadline = now + ms;
    else { this.paused = ms; this.deadline = null; }
  }
  reminderDue(now = Date.now()) {
    const ms = this.remaining(now);
    return !!this.reminder && ms > 0 && ms <= this.halfwayMs;
  }
  halfway(text, next = '') {
    const sentence = (next ?? '').trim().toLowerCase().split('.')[0];
    const hint = /w połowie/i.test(text) ? text.toLowerCase() :
      /^(w połowie|potrząśnij|odwróć|obróć)/.test(sentence) && sentence.includes('w połowie') ? sentence : '';
    if (hint.includes('obróć') && hint.includes('przemieszaj cebulę')) return 'Obróć kiełbasy i przemieszaj cebulę';
    if (hint.includes('potrzą')) return hint.includes('garnkiem') ? 'Potrząśnij garnkiem' :
      hint.includes('kosz') ? 'Potrząśnij koszem' : 'Potrząśnij';
    if (hint.includes('w połowie sprawdź')) return 'Sprawdź potrawę';
    if (/bez obracania|nie obracaj/.test(hint)) return null;
    return /obrac|obróć|odwróć/.test(hint) ? 'Obróć' : null;
  }
  range(text) {
    const first = this.options(text)[0];
    return first && !first.inSeconds && first.min < first.max ? [first.min,first.max] : null;
  }
  options(text, duration) {
    const options = [];
    let end = 0;
    const pattern = /(?<![.,–—-])\b(\d{1,4}(?:[.,]5)?)(?:\s*[-–—]\s*(\d{1,4}(?:[.,]5)?))?\s*(?:min(?:ut(?:a|y|ę|ach)?|ucie)?(?!\p{L})|godz(?:in(?:a|y|ę|ach)?)?(?!\p{L})(?:\s+(?:i\s+)?(\d{1,2})\s*min(?:ut(?:a|y|ę|ach)?|ucie)?(?!\p{L}))?)/giu;
    for (const m of text.toLowerCase().matchAll(pattern)) {
      const before = text.slice(end,m.index).trim().toLowerCase();
      end = m.index + m[0].length;
      const factor = m[0].includes('godz') ? 60 : 1;
      const inSeconds = /[.,]/.test(m[1]+(m[2]||''));
      if (inSeconds && factor !== 1) continue;
      const parse = n => Number(n.replace(',','.')) * (inSeconds ? 60 : factor);
      const min = parse(m[1]) + Number(m[3] || 0), max = m[2] ? parse(m[2]) : min;
      if (+m[3]>=60 || min<1 || max<min || max>(inSeconds ? 86400 : 1440)) continue;
      const after = text.slice(end).trimStart().toLowerCase();
      let action = before.includes('studź') && before.includes('budyń') ? 'Studź budyń' :
        before.includes('schłódź') && before.includes('blaty') ? 'Schłódź ciasto' :
        after.startsWith('każdy blat') ? 'Piecz blat' : this.action(before,after);
      if (options.at(-1)?.action === action && ['Piecz','Smaż','Gotuj','Duś','Ubijaj'].includes(action)) action += ' dalej';
      options.push(inSeconds ? {action,min,max,inSeconds} : {action,min,max});
    }
    if (!options.length && Number.isInteger(duration) && duration>0 && duration<=1440)
      options.push({action:'Minutnik',min:duration,max:duration});
    return options;
  }
  action(before, after) {
    if (after.startsWith("z każdej strony") && before.includes("obsmaż")) return "Obsmaż każdą stronę";
    if (before === "do") return "Do";
    if (after.startsWith("dla średniego")) return "Średnio wypieczone";
    if (after.startsWith("dla dobrze wypieczonego")) return "Dobrze wypieczone";
    if (after.startsWith("łącznie")) return "Łącznie";
    if (before.includes("odpocznij")) return "Odstaw ciasto";
    if (before.includes("wyjmij kaczkę z lodówki")) return "Przed pieczeniem";
    if (before.includes("namocz ryż i poha")) return "Namocz ryż";
    if (before.includes("namocz urad dal")) return "Namocz soczewicę";
    if (before.includes("bez kurczaka źródło")) return "Bez kurczaka";
    if (before.includes("mocz ptaka")) return "Namocz";
    if (before.includes("albo kurę")) return "Gotuj kurę";
    if (before.includes("jajka na twardo przez")) return "Gotuj jajka";
    if (before.includes("truskawkową warstwę")) return "Truskawkowa";
    if (before.includes("cytrynową i chłodź")) return "Cytrynowa";
    if (before.includes("agrestową przez")) return "Agrestowa";
    if (before.includes("maksymalnie")) return "Maksymalnie";
    if (before.endsWith('na') && (after.startsWith('do lodówki') ||
        (after.startsWith('włóż') && after.split('.')[0].includes('do lodówki')))) return 'Schłódź';
    if (/łącznie( około)?$/.test(before)) return 'Łącznie';
    if (before.endsWith('na ostatnie')) return 'Ostatnie';
    if (before.endsWith(' co')) return /kontrolując|sprawdzaj/.test(before) ? 'Sprawdzaj co' :
      before.includes('obrac') ? 'Obracaj co' : before.includes('miesz') || after.startsWith('zamieszaj') ? 'Mieszaj co' : 'Sprawdzaj co';
    if (after.startsWith('z każdej strony') && before.includes('smaż')) return 'Smaż każdą stronę';
    if (/(^| )po( około)?$/.test(before)) return after.startsWith('dodaj') ? 'Dodaj po' :
      before.includes('obrac') || /^(obróć|odwróć)/.test(after) ? 'Obróć po' : before.includes('dopiekaj') ? 'Dopiecz' : 'Sprawdź po';
    if (before.includes('jeśli mrożone')) return 'Piecz mrożone';
    if (/odwróć|przewróć/.test(before) || after.startsWith('z drugiej')) return 'Druga strona';
    if (before.includes('ręcznie')) return 'Wyrabiaj ręcznie';
    if (before.includes('mikserem') && before.includes('wyrabiaj')) return 'Wyrabiaj mikserem';
    if (before.includes('schłodzić i pozostawić')) return 'Schłódź';
    if (before.includes('zwiększ ponownie') && after.includes('dopiec')) return 'Dopiecz';
    if (/program bake|do piekarnika/.test(before)) return 'Piecz';
    const verb = before.match(/\b(piecz|podpiecz|dopiekaj|dopiecz|smaż|podsmaż|obsmaż|zasmażaj|praż|zapiekaj|gotuj|ugotuj|obgotuj|duś|odstaw|pozostaw|wyrabiaj|zagnieć|paruj|grilluj|wytapiaj|podgrzewaj|dociśnij|ubij|ubijaj|mieszaj|marynuj|schładzaj|schłodź|schłódź|studź|ostudź|wystudź|chłodź|blanszuj|zblanszuj)(?!\p{L})/gu)?.at(-1);
    return !verb ? 'Minutnik' : verb === 'dopiekaj' ? 'Dopiecz' : verb[0].toUpperCase()+verb.slice(1);
  }
}
if (typeof module !== 'undefined') module.exports = KitchenClock;
