// The product glossary: every name a product goes by, so that "תפו״א" and
// "תפוחי אדמה" are found as one product. It is used only for searching.
// A line is: name | other names | a kind of (searching the wider product finds it too).
// Longer names win, so "אבקת מרק בצל" is never taken for "בצל".
import { normalize, matches, matchesPrefixed } from './text.js';

const DEFAULTS = `
בצל | בצלים
בצל ירוק | בצלים ירוקים
בצל שאלוט | שאלוט | בצל
אבקת בצל | בצל מיובש טחון, בצל טחון
שום
אבקת שום
תפוח אדמה | תפוחי אדמה, תפו"א, תפוד, תפודים
פירה | | תפוח אדמה
בטטה | בטטות
קישוא | קישואים, קישורים
גזר | גזרים
עגבנייה | עגבניה, עגבניות
רסק עגבניות | רסק
רוטב עגבניות | רוטב פסטה, רוטב עגבניות לפסטה, רוטב פיצה
חציל | חצילים
דלעת
דלורית
כרובית | כרוביות
כרוב
ברוקולי
כרישה | כרישות, קרת
סלק | סלקים
פטריות | פטרייה, פטריה, שמפיניון
אבקת שיטאקי | אבקת פטריות שיטאקי, שיטאקי טחון
פלפל שחור | פלפל, פלפל גרוס, פלפל שחור גרוס, גרגירי פלפל, גרגרי פלפל, גרגירי פלפל שחור, גרגרי פלפל שחור
פלפל מתוק | פלפלים, פלפלים מתוקים, פלפל אדום, פלפלים אדומים, פלפל ירוק, פלפלים ירוקים, פלפל צהוב, פלפלים צהובים, גמבה, גמבות
פלפל חריף | פלפלים חריפים, פלפל ירוק חריף, פלפלים ירוקים חריפים, פלפל אדום חריף, פלפלים אדומים חריפים
מלפפון | מלפפונים
מלפפון חמוץ | מלפפונים חמוצים
תירס
סירופ תירס
במיה
אפונה
תרד
חסה
סלרי | כרפס, עלי כרפס, עלי סלרי
פטרוזיליה | פטרוזליה
כוסברה | כוזברה
נענע
שמיר
בזיליקום | בזיל
עירית
אבוקדו
תפוח עץ | תפוחי עץ, תפוח, תפוחים
רסק תפוחים | רסק תפוחי עץ
אגס | אגסים
בננה | בננות
לימון | לימונים
מלח לימון
תפוז | תפוזים
תמרים | תמר, ממרח תמרים
צימוקים | צימוק
חמוציות
אוכמניות
זיתים | זית, זיתי, זיתי קלמנטה
קוקוס
חלב קוקוס
אורז
עדשים
חומוס | גרגירי חומוס, גרגרי חומוס
שעועית
גריסים | גריסי פנינה, גריסי
בורגול
חיטה | גרגירי חיטה
סולת
קוסקוס
שיבולת שועל | קוואקר
פסטה
ספגטי | | פסטה
מקרוני | | פסטה
אטריות | איטריות | פסטה
עלי לזניה | לזניה | פסטה
בשר
בשר בקר | בקר | בשר
בשר טחון | בשר בקר טחון | בשר בקר
עוף
חזה עוף | חזות עוף | עוף
תבלין עוף | גריל עוף, תבלין גריל עוף
אבקת מרק
אבקת מרק עוף | מרק עוף | אבקת מרק
אבקת מרק בצל | מרק בצל | אבקת מרק
אבקת מרק פטריות | מרק פטריות | אבקת מרק
סייטן
דג | דגים
טונה
סלמון
רוטב סויה | סויה
שניצל סויה | שניצלוני סויה
ביצה | ביצים
חלבון | חלבונים | ביצה
חלמון | חלמונים | ביצה
חלב
ריבת חלב
גבינה | גבינות
גבינה צהובה | גבינות צהובות, קשקבל | גבינה
גבינה מלוחה | גבינה בולגרית, בולגרית | גבינה
גבינה לבנה | | גבינה
גבינת שמנת | | גבינה
גבינת חמד | חמד | גבינה
קוטג' | גבינת קוטג' | גבינה
מוצרלה | גבינת מוצרלה | גבינה
שמנת מתוקה | שמנת להקצפה
שמנת חמוצה
יוגורט
אשל
חמאה
מרגרינה
שמן
שמן זית | | שמן
שמן תירס | | שמן
שמן שומשום | | שמן
קמח
קמח תופח | קמח תפוח | קמח
קמח מלא | | קמח
קמח כוסמין | כוסמין | קמח
קמח תפוחי אדמה | קמח תפו"א
קמח מצה | קמח מצות
מצה | מצות
קורנפלור | עמילן, קמח עמילן, עמילן תירס
פירורי לחם
שמרים | שמרית
אבקת אפייה | אבקת אפיה, שקית אפיה, שקית אפייה
סודה לשתייה | סודה לשתיה, אבקת סודה לשתיה, אבקת סודה לשתייה, אבקת סודה
סוכר
סוכר חום | דמררה, סוכר דמררה | סוכר
אבקת סוכר | | סוכר
וניל | תמצית וניל, סוכר וניל, אבקת סוכר וניל, אבקת וניל, שקית וניל
אינסטנט פודינג | אינסטנט פודינג וניל, אינסטנט וניל, אינסטנט, אינסטנט פודינג שוקולד
דבש
סילאן
מייפל | סירופ מייפל
ריבה | ריבת
שוקולד
שוקולד מריר | | שוקולד
שוקולד צ'יפס | פצפוצי שוקולד | שוקולד
ממרח שוקולד | שוקולד השחר, שוקולד למריחה
מעדן שוקולד | מעדני שוקולד
קקאו | אבקת קקאו
שוקולית | אבקת שוקולית
ביסקוויטים | ביסקוויט, ביסקווטים, בסקוויט, פתי בר, פתי-בר
ג'לטין
אגוזים | אגוז, אגוזי
אגוזי מלך | אגוזי המלך | אגוזים
פקאן | פקאנים, אגוזי פקאן | אגוזים
אגוז מוסקט | מוסקט
שקדים | שקד
בוטנים | בוטן
צנובר | צנוברים
שומשום
טחינה | טחינה גולמית
פרג
מלח
כמון
כורכום
פפריקה
חוואג' | חוואיג'
הל
קינמון | קנמון
ציפורן
זנגביל | זנגוויל, ג'ינג'ר
קארי
אורגנו
צ'ילי
רוטב צ'ילי מתוק | צ'ילי מתוק, רוטב צ'ילי
חרדל
מיונז
קטשופ
חומץ
חומץ בלסמי | בלסמי | חומץ
יין
קוניאק | ברנדי
רום | תמצית רום
קפה | נס קפה, נסקפה
`;

export const DEFAULT_PRODUCTS = Object.fromEntries(DEFAULTS.trim().split('\n').map(l => {
  const [name, names = '', of = ''] = l.split('|').map(x => x.trim());
  return [name, { names: splitNames(names), of }];
}));

export function splitNames(s) {
  return [...new Set(String(s || '').split(/[,،;\n]/).map(x => x.trim()).filter(Boolean))];
}

// changes: { name: {names, of} } for added or edited products, { name: {off: true} } for removed ones.
export function buildGlossary(changes = {}) {
  const products = {};
  for (const [name, p] of Object.entries({ ...DEFAULT_PRODUCTS, ...changes })) {
    if (p && !p.off) products[name] = { names: Array.isArray(p.names) ? p.names : [], of: p.of || '' };
  }
  const byName = new Map();       // normalized name -> product
  const byFirst = new Map();      // first word -> its names, longest first
  const add = (n, product) => {
    const key = normalize(n);
    if (key && !byName.has(key)) byName.set(key, product);
  };
  Object.keys(products).forEach(name => add(name, name));
  Object.entries(products).forEach(([name, p]) => p.names.forEach(n => add(n, name)));
  for (const [key, product] of byName) {
    const words = key.split(' ');
    if (!byFirst.has(words[0])) byFirst.set(words[0], []);
    byFirst.get(words[0]).push({ words, product });
  }
  byFirst.forEach(l => l.sort((a, b) => b.words.length - a.words.length));
  // A product together with everything that is a kind of it.
  const family = name => {
    const out = new Set([name]);
    for (const x of out) for (const [n, p] of Object.entries(products)) if (p.of === x) out.add(n);
    return out;
  };
  return { products, byName, byFirst, family, cache: new WeakMap() };
}

// Splits words into known products and other words.
function scan(g, text) {
  const words = normalize(text).split(' ').filter(Boolean);
  const out = [];
  for (let i = 0; i < words.length;) {
    let best = null;
    for (const first of [words[i], ...matchesPrefixed(words[i])]) {
      for (const c of g.byFirst.get(first) || []) {
        if (best && c.words.length <= best.words.length) break;
        if (c.words.every((w, k) => k === 0 || words[i + k] === w)) { best = c; break; }
      }
    }
    const n = best ? best.words.length : 1;
    out.push({ text: words.slice(i, i + n).join(' '), product: best ? best.product : null });
    i += n;
  }
  return out;
}

export function productsOf(g, recipe) {
  let set = g.cache.get(recipe);
  if (!set) {
    const lines = [recipe.title, ...(recipe.sections || []).flatMap(s => s.ingredients || [])];
    set = new Set(lines.flatMap(l => scan(g, l)).map(x => x.product).filter(Boolean));
    g.cache.set(recipe, set);
  }
  return set;
}

// What was typed in the search box. "a, b וג" is a list of ingredients;
// anything else is words that all have to appear.
export function parseQuery(g, query) {
  const q = splitQuery(g, query), last = q.parts[q.parts.length - 1];
  // The last word is still being typed, unless it is a known product or something follows it.
  if (last && !last.product && /[\p{L}\p{N}]["׳״']?$/u.test(query)) last.typing = true;
  return q;
}
function splitQuery(g, query) {
  const known = s => g.byName.get(normalize(s));
  const part = s => { const product = known(s) || null; return { label: s, text: s, product, family: product && g.family(product) }; };
  const pieces = String(query || '').split(/[,،\n]/).map(s => s.trim()).filter(Boolean);
  const splitAnd = (s, need) => {
    const bits = s.split(/\s+ו[-־]?(?=\S)/).filter(Boolean);
    return bits.length > 1 && bits[need](b => known(b)) ? bits : [s];
  };
  const comma = /[,،\n]/.test(query || '');
  const list = comma
    ? pieces.flatMap((s, i) => splitAnd(s.replace(/^ו(?=\S+$)/, m => (i && known(s.slice(1)) ? '' : m)), 'some'))
    : pieces.flatMap(s => splitAnd(s, 'every'));
  if (list.length > 1) {
    const seen = new Set();
    return { list: true, parts: list.map(part).filter(p => { const k = p.product || normalize(p.text); return k && !seen.has(k) && seen.add(k); }) };
  }
  return { list: false, parts: scan(g, list[0] || '').map(x => ({ label: x.text, text: x.text, product: x.product, family: x.product && g.family(x.product) })) };
}

export function partMatches(g, recipe, p, partial) {
  if (p.family) {
    const has = productsOf(g, recipe);
    for (const x of p.family) if (has.has(x)) return true;
    return matches(normalize(recipe.title), p.text, partial) || (partial && matches(recipe._search, p.text, true));
  }
  return matches(recipe._search, p.text, partial, p.typing);
}
