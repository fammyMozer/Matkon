// Text helpers: Hebrew normalization, quantities, search and paste parsing.

const NIQQUD = /[\u0591-\u05C7]/g;
const FRACTIONS = '½¼¾⅓⅔⅛⅜⅝⅞';
const QTY_TOKEN = new RegExp(`^[\\d${FRACTIONS}][\\d${FRACTIONS}/.,\\-–]*$|^[${FRACTIONS}]$`);
const HEB_PREFIX = /^[ובהלמשכ]{1,3}$/;

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// A link that is safe to open: http or https only. '' for no link, null for a bad one.
export function safeLink(s) {
  s = String(s ?? '').trim();
  if (!s) return '';
  if (/^https?:\/\/\S+$/i.test(s)) return s;
  if (/^[\p{L}\d-]+(\.[\p{L}\d-]+)+([/?#]\S*)?$/u.test(s)) return 'https://' + s;
  return null;
}

// The links of a recipe: [{name, url}]. Before 1.7.0 there was one link, without a name.
export function linksOf(r) {
  const list = Array.isArray(r.links) && r.links.length ? r.links : r.link ? [{ url: r.link }] : [];
  return list.map(l => ({ name: String(l?.name || '').trim(), url: safeLink(l?.url) || '' })).filter(l => l.url);
}
export const linkLine = l => (l.name ? `${l.name}: ${l.url}` : l.url);

// ---------- quantities ----------

// Fixes quantities typed "backwards" in RTL text, so that the stored order is the
// logical one (1½, 1 3/4, 2-3). Only the start of an ingredient line is touched.
export function fixQuantity(line) {
  let s = String(line).trim();
  // "½1 כוס" or "½ 1 כוס" -> "1½ כוס"
  s = s.replace(new RegExp(`^([${FRACTIONS}])\\s?(\\d+)(?=\\s|$)`), '$2$1');
  // "3/4 1 כוסות" -> "1 3/4 כוסות"
  s = s.replace(/^(\d+\/\d+)\s(\d+)(?=\s)/, '$2 $1');
  // "13/4 כוסות" -> "1 3/4 כוסות" (a mixed number typed without its space)
  s = s.replace(/^([1-9])(\d)\/([2-8])(?=\s|$)/, (m, w, n, d) => (+n < +d ? `${w} ${n}/${d}` : m));
  // "3-2 כפות" -> "2-3 כפות"
  s = s.replace(/^(\d+)-(\d+)(?=\s)/, (m, a, b) => (+a > +b ? `${b}-${a}` : m));
  return s;
}

// Splits a line into its leading quantity and the rest.
export function splitQuantity(line) {
  const parts = String(line).split(/(\s+)/);
  let i = 0;
  const qty = [];
  while (i < parts.length) {
    const p = parts[i];
    if (/^\s+$/.test(p)) { if (qty.length) qty.push(p); i++; continue; }
    if (p && QTY_TOKEN.test(p)) { qty.push(p); i++; continue; }
    break;
  }
  while (qty.length && /^\s+$/.test(qty[qty.length - 1])) qty.pop();
  if (!qty.length) return ['', String(line)];
  return [qty.join(''), parts.slice(i).join('').trimStart()];
}

// HTML for an ingredient: the quantity sits in its own left-to-right island,
// so "1½" shows as written inside Hebrew text.
export function ingredientHtml(line) {
  const [q, rest] = splitQuantity(line);
  if (!q) return esc(line);
  return `<bdi class="qty" dir="ltr">${esc(q)}</bdi> ${esc(rest)}`;
}

// ---------- search ----------

export function normalize(s) {
  return String(s ?? '')
    .replace(NIQQUD, '')
    .replace(/[״"׳'`’]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function searchText(recipe) {
  const ing = (recipe.sections || []).flatMap(s => s.ingredients || []);
  return normalize([recipe.title, ...ing].join(' '));
}

function wordMatches(token, q, partial) {
  if (partial) return token.includes(q);
  if (token === q) return true;
  if (token.length > q.length && token.endsWith(q)) {
    return HEB_PREFIX.test(token.slice(0, token.length - q.length));
  }
  return false;
}

// The word without the letters that attach to its start: "ובצל" -> "בצל".
export function matchesPrefixed(word) {
  const out = [];
  for (let i = 1; i <= 3 && word.length - i >= 2 && HEB_PREFIX.test(word.slice(0, i)); i++) out.push(word.slice(i));
  return out;
}

// A word that is still being typed: "עדש" finds "עדשים" and "והעדשים".
const startsWord = (token, q) => token.startsWith(q) || (q.length > 1 && matchesPrefixed(token).some(t => t.startsWith(q)));

// Every word of the query has to appear, in the name or the ingredients.
// typing: the last word may also be only the beginning of a word.
export function matches(text, query, partial, typing = false) {
  const words = normalize(query).split(' ').filter(Boolean);
  if (!words.length) return true;
  const tokens = text.split(' ');
  return words.every((q, i) => tokens.some(t => wordMatches(t, q, partial) || (typing && i === words.length - 1 && startsWord(t, q))));
}

// ---------- details of a recipe: difficulty, times, tools ----------

export const DETAILS = [
  { key: 'timeNet', label: 'הכנה נטו', field: 'זמן הכנה נטו', hint: 'למשל: 20 דקות', paste: /^(?:זמן )?(?:הכנה נטו|עבודה נטו|עבודה)$/ },
  { key: 'timeTotal', label: 'הכנה כולל', field: 'זמן הכנה כולל', hint: 'למשל: שעה וחצי', paste: /^(?:זמן )?(?:הכנה כולל|כולל|הכנה כוללת)$/ },
  { key: 'difficulty', label: 'קושי', field: 'רמת קושי', about: 'כמה קל להצליח עם התוצאה', options: ['קל', 'בינוני', 'קשה'], paste: /^(?:רמת |דרגת )?קושי$/ },
  { key: 'effort', label: 'מאמץ', field: 'רמת מאמץ', about: 'כמה צריך להשקיע בתהליך', options: ['מעט', 'בינוני', 'הרבה'], paste: /^(?:רמת )?מאמץ$/ },
  { key: 'serve', label: 'הגשה', field: 'איך מגישים', options: ['חם', 'פושר', 'בטמפרטורת החדר', 'קר'], paste: /^(?:איך מגישים|הגשה|טמפרטורת הגשה|טמפרטורה)$/ }
];
export function splitTools(s) {
  return [...new Set(String(s || '').split(/[,،;\n]/).map(x => x.trim().replace(/[.]$/, '')).filter(Boolean))];
}
export const detailLines = r => DETAILS.filter(d => r[d.key]).map(d => `${d.field}: ${r[d.key]}`);

// "רמת קושי: קל" -> ['difficulty', 'קל']
function readDetail(line) {
  const m = line.match(/^([^:]{3,20}):\s*(.+)$/);
  const d = m && DETAILS.find(x => x.paste.test(m[1].trim()));
  if (!d) return null;
  const v = m[2].trim().replace(/[.]$/, '');
  return d.options ? (d.options.includes(v) ? [d.key, v] : null) : v.length <= 40 ? [d.key, v] : null;
}
const TOOLS_LINE = /^(?:מה )?צריך עוד(?:\s*:\s*(.*)|\s+(.+)|)$/;
// Without a colon it may also be an ordinary step: "צריך עוד 10 דקות בתנור".
function readTools(line, inSteps) {
  const m = line.match(TOOLS_LINE);
  if (!m) return null;
  if (m[2] && (inSteps || /[\d.!]|דקות|דקה|שעה|שעות/.test(m[2]))) return null;
  return m[1] || m[2] || '';
}

// ---------- paste parsing ----------

const QTY_WORDS = /^(קורט|מעט|חופן|גרידה|גרידת|גרד|חצי|רבע|שליש|כוס|כוסות|כף|כפות|כפית|כפיות|חב'?|חבילה|חבילת|קופסה|קופסת|קופסא|שקית|צרור|ק"ג|גרם|ליטר|מ"ל|שן|שיני|ביצה|ביצים|מלח|פלפל|לפי הטעם|לקישוט|לציפוי|לטיגון|לפיזור)(\s|$|,)/;
const ING_HEADER = /^(מצרכים|רכיבים|מרכיבים|חומרים)\s*(\((.*)\))?\s*:?\s*(\((.*)\))?$/;
const STEP_HEADER = /^(אופן ה?הכנה|ההכנה|הכנה|הוראות( הכנה)?|שלבי הכנה)\s*:?$/;

function stripStars(s) { return s.replace(/^\*+\s*|\s*\*+$/g, '').trim(); }
function isStarLine(s) { return /^\*[^*].*\*$/.test(s) || /^\*\*.+\*\*$/.test(s); }
// "== מילוי ==" opens a part that has its own ingredients and its own method.
const PART = /^==\s*(.*?)\s*==$/;
// A line with a link, alone or after its name: "סרטון: https://…"
function readLink(s) {
  const m = s.match(/^(?:([^:\d][^:]{0,24}):\s*)?(https?:\/\/\S+)$/i);
  return m && { name: /^(?:מקור|קישור)$/.test((m[1] || '').trim()) ? '' : (m[1] || '').trim(), url: m[2] };
}

export function looksLikeIngredient(s) {
  if (!s) return false;
  if (new RegExp(`^[\\d${FRACTIONS}]`).test(s) && !/^\d+[.)]\s/.test(s)) return true;
  return QTY_WORDS.test(s);
}
function looksLikeStep(s) {
  return /^\d+[.)]\s/.test(s) || /[.!]$/.test(s) || s.length > 55;
}
function isSectionHeader(s) {
  return s.length <= 30 && /:$/.test(s) && !/\d/.test(s) && !STEP_HEADER.test(s);
}

export function parseRecipes(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n').map(l => l.trim());
  const blocks = [];
  let cur = null;
  for (const l of lines) {
    if (isStarLine(l)) { cur = [l]; blocks.push(cur); continue; }
    if (!cur) { if (!l) continue; cur = []; blocks.push(cur); }
    cur.push(l);
  }
  return blocks.map(parseOne).filter(r => r.title);
}

function parseOne(raw) {
  const lines = [...raw];
  while (lines.length && !lines[0]) lines.shift();
  const r = {
    title: stripStars(lines.shift() || ''), source: '', link: '', links: [], yield: '',
    timeNet: '', timeTotal: '', difficulty: '', effort: '', serve: '', tools: [],
    sections: [], notes: '', categories: [], flags: { ingredients: [], steps: [] }
  };
  const rest = [];
  let toolList = false, inSteps = false;
  for (const l of lines) {
    const link = readLink(l);
    if (link) { r.links.push(link); toolList = false; continue; }
    if (STEP_HEADER.test(l)) inSteps = true;
    const detail = readDetail(l);
    if (detail) { r[detail[0]] = detail[1]; toolList = false; continue; }
    const tools = readTools(l, inSteps);
    if (tools !== null) { r.tools.push(...splitTools(tools)); toolList = !tools; continue; }
    // A bare "צריך עוד" heading: the lines under it, until an empty line.
    if (toolList && l && !STEP_HEADER.test(l) && !PART.test(l)) { r.tools.push(...splitTools(l.replace(/^[-•]\s*/, ''))); continue; }
    toolList = false;
    rest.push(l);
  }
  r.tools = [...new Set(r.tools)];
  r.link = r.links[0]?.url || '';

  // Head: description / source lines, until the ingredients start.
  const head = [];
  let i = 0;
  const hasHeader = rest.findIndex(l => ING_HEADER.test(l));
  if (hasHeader >= 0) {
    for (; i < hasHeader; i++) if (rest[i]) head.push(rest[i]);
    const m = rest[hasHeader].match(ING_HEADER);
    r.yield = (m[3] || m[5] || '').trim();
    i = hasHeader + 1;
  } else {
    const firstIng = rest.findIndex(looksLikeIngredient);
    if (firstIng > 0 && firstIng <= 4) {
      for (; i < firstIng; i++) if (rest[i] && !STEP_HEADER.test(rest[i])) head.push(rest[i]);
    }
  }
  r.source = head.join(' · ');

  let sec = { title: '', ingredients: [], steps: [] };
  r.sections.push(sec);
  let phase = 'ing', own = false;
  for (; i < rest.length; i++) {
    const l = rest[i];
    if (!l) {
      if (own) continue;
      if (phase === 'ing' && sec.ingredients.length) {
        const next = rest.slice(i + 1).find(Boolean);
        if (!next) continue;
        if (STEP_HEADER.test(next)) continue;
        if (isSectionHeader(next) || looksLikeIngredient(next)) continue;
        phase = 'steps';
      }
      continue;
    }
    const part = l.match(PART);
    if (part) {
      sec = { title: part[1], ingredients: [], steps: [] };
      own = true;
      r.sections.push(sec);
      phase = 'ing';
      continue;
    }
    if (own && phase === 'ing' && !STEP_HEADER.test(l)) { sec.ingredients.push(fixQuantity(l)); continue; }
    if (STEP_HEADER.test(l)) {
      phase = 'steps';
      if (own) continue;
      // With several ingredient parts, the method belongs to the whole recipe.
      if (r.sections.length > 1 || sec.title) {
        sec = { title: 'אופן ההכנה', ingredients: [], steps: [] };
        r.sections.push(sec);
      }
      continue;
    }
    if (phase === 'ing') {
      if (isSectionHeader(l)) {
        if (sec.ingredients.length || sec.steps.length || sec.title) {
          sec = { title: '', ingredients: [], steps: [] };
          r.sections.push(sec);
        }
        sec.title = l.replace(/:$/, '').trim();
        continue;
      }
      if (sec.ingredients.length && looksLikeStep(l) && !looksLikeIngredient(l)) {
        phase = 'steps';
      } else {
        sec.ingredients.push(fixQuantity(l));
        continue;
      }
    }
    sec.steps.push(l.replace(/^\d+[.)]\s*/, ''));
  }
  r.sections = r.sections.filter(s => s.title || s.ingredients.length || s.steps.length);
  if (!r.sections.length) r.sections.push({ title: '', ingredients: [], steps: [] });

  // Lines we are not sure about, to mark them in the editor.
  r.sections.forEach((s, si) => {
    s.ingredients.forEach((l, li) => {
      if (!looksLikeIngredient(l) && (l.length > 45 || /[.!]$/.test(l))) r.flags.ingredients.push(`${si}:${li}`);
    });
    s.steps.forEach((l, li) => {
      if (looksLikeIngredient(l) && l.length < 40 && !/[.!]$/.test(l)) r.flags.steps.push(`${si}:${li}`);
    });
  });
  return r;
}

export function sortHe(a, b) { return a.localeCompare(b, 'he'); }

// ---------- times written in a step (for timers) ----------

const NUM_WORDS = {
  'אחת': 1, 'אחד': 1, 'שתי': 2, 'שתיים': 2, 'שני': 2, 'שלוש': 3, 'שלושה': 3, 'ארבע': 4, 'ארבעה': 4,
  'חמש': 5, 'חמישה': 5, 'שש': 6, 'שישה': 6, 'שבע': 7, 'שבעה': 7, 'שמונה': 8, 'תשע': 9, 'תשעה': 9,
  'עשר': 10, 'עשרה': 10, 'חמש עשרה': 15, 'עשרים': 20, 'עשרים וחמש': 25, 'שלושים': 30, 'ארבעים': 40,
  'ארבעים וחמש': 45, 'חמישים': 50, 'שישים': 60
};
const NUMW = Object.keys(NUM_WORDS).sort((a, b) => b.length - a.length).join('|');
const UNIT = '(דקות|דקה|דק[\'׳]|שעות|שעה|שניות)';
const TIME_RE = new RegExp(
  '(?<![\\p{L}\\d])(?:[ולבמ]{1,2}(?=כ|\\d|ח|ר|ש|ע|א|ת))?(?:כ[-־]?)?(?:' +
  `(\\d+(?:[.,]\\d+)?)(?:\\s*(?:[-–]|עד)\\s*(\\d+(?:[.,]\\d+)?))?\\s*${UNIT}` +
  `|(${NUMW})(?:\\s*(?:[-–]|עד|או)\\s*(${NUMW}))?\\s+${UNIT}` +
  '|(שלושת רבעי שעה|שעה ושלושת רבעי|שעה וחצי|שעה ורבע|חצי שעה|רבע שעה|שעתיים|שעה|חצי דקה|דקה)' +
  ')(?![\\p{L}])', 'gu');
const WORD_MIN = {
  'שלושת רבעי שעה': 45, 'שעה ושלושת רבעי': 105, 'שעה וחצי': 90, 'שעה ורבע': 75,
  'חצי שעה': 30, 'רבע שעה': 15, 'שעתיים': 120, 'שעה': 60, 'חצי דקה': 0.5, 'דקה': 1
};
const toMin = (n, unit) => {
  if (/^שע/.test(unit)) return n * 60;
  if (/^שנ/.test(unit)) return n / 60;
  return n;
};

// Finds times such as "40 דקות", "25-35 דקות", "חצי שעה", in minutes.
export function findTimes(text) {
  const out = [];
  for (const m of String(text).matchAll(TIME_RE)) {
    let min, max;
    if (m[1]) {
      min = toMin(parseFloat(m[1].replace(',', '.')), m[3]);
      max = m[2] ? toMin(parseFloat(m[2].replace(',', '.')), m[3]) : min;
    } else if (m[4]) {
      min = toMin(NUM_WORDS[m[4]], m[6]);
      max = m[5] ? toMin(NUM_WORDS[m[5]], m[6]) : min;
    } else {
      min = max = WORD_MIN[m[7]];
    }
    if (!min || min <= 0 || min > 24 * 60) continue;
    out.push({ start: m.index, end: m.index + m[0].length, text: m[0], min, max: Math.max(min, max) });
  }
  return out;
}

// Step text as HTML, with the times as buttons that start a timer.
export function stepHtml(text, withTimers) {
  if (!withTimers) return esc(text);
  let html = '', last = 0;
  for (const t of findTimes(text)) {
    html += esc(text.slice(last, t.start)) +
      `<button type="button" class="time-link" data-min="${t.min}" data-max="${t.max}">⏱ ${esc(t.text)}</button>`;
    last = t.end;
  }
  return html + esc(text.slice(last));
}

// ---------- all recipes as one text file ----------

// Written in the paste format, so the file can also be pasted back into the app.
export function recipeToPaste(r) {
  const one = x => String(x ?? '').replace(/\s+/g, ' ').trim();
  const head = [`*${one(r.title)}*`];
  if (one(r.source)) head.push(one(r.source));
  head.push(...detailLines(r).map(one));
  const tools = (r.tools || []).map(one).filter(Boolean);
  const toolsLine = tools.length ? [`צריך עוד: ${tools.join(', ')}`] : [];
  head.push('', one(r.yield) ? `מצרכים (${one(r.yield)})` : 'מצרכים:');
  const secs = (r.sections || []).map(s => ({
    title: one(s.title), ingredients: (s.ingredients || []).map(one).filter(Boolean), steps: (s.steps || []).map(one).filter(Boolean)
  }));
  const links = linksOf(r).map(linkLine).map(one);
  const tail = links.length ? ['', ...links] : [];
  const method = steps => (steps.length ? ['', 'אופן ההכנה:', ...steps.map((x, i) => `${i + 1}. ${x}`)] : []);
  // The simple layout, when it says everything: all the ingredients, then one method.
  const simple = [...head, ...secs.flatMap(s => (s.ingredients.length ? [...(s.title ? [`${s.title}:`] : []), ...s.ingredients] : [])), ...toolsLine,
    ...method(secs.flatMap(s => s.steps)), ...tail].join('\n');
  const back = parseRecipes(simple);
  if (back.length === 1 && JSON.stringify(back[0].sections) === JSON.stringify(secs)) return simple;
  return [...head, ...toolsLine, ...secs.flatMap(s => ['', `== ${s.title} ==`, ...s.ingredients, ...method(s.steps)]), ...tail].join('\n');
}
export const recipesToText = list => list.map(recipeToPaste).join('\n\n\n');
