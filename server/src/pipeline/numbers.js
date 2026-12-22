const SMALL = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11,
  twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const SCALE = { thousand: 1000, thousands: 1000, hazar: 1000, k: 1000, lakh: 100000, lakhs: 100000, lac: 100000, million: 1000000, crore: 10000000 };

export const PHONE_RE = /(?:\+92|0092|\b0)[\s-]?3\d{2}[\s-]?\d{3}[\s-]?\d{4}\b|\b3\d{2}[\s-]\d{7}\b/g;

/** Rewrites "12 thousand", "five hundred", "1,500" as plain digits. Phone numbers are left alone. */
export function normalizeNumbers(input) {
  const phones = [];
  const text = String(input)
    .replace(PHONE_RE, (m) => ` __P${phones.push(m.replace(/[\s-]/g, '')) - 1}__ `)
    .replace(/(\d),(?=\d{2,3}\b)/g, '$1');
  const tokens = text.match(/__P\d+__|\d+(?:\.\d+)?|[A-Za-z]+|\s+|[^\sA-Za-z0-9]/g) || [];
  const out = [];
  let i = 0;
  const word = (j) => tokens[j]?.toLowerCase();
  const nextIndex = (j) => { let k = j + 1; while (/^[\s-]+$/.test(tokens[k] || '')) k++; return k; };
  const isNumberStart = (j) => /^\d/.test(tokens[j] || '') || word(j) in SMALL || word(j) === 'hundred' || (word(j) !== 'k' && word(j) in SCALE)
    || (word(j) === 'a' && ['hundred', 'thousand', 'lakh', 'million'].includes(word(nextIndex(j))));
  while (i < tokens.length) {
    if (!isNumberStart(i)) { out.push(tokens[i++]); continue; }
    let total = 0, current = 0, last = null, end = i, j = i;
    while (j < tokens.length) {
      const w = word(j);
      if (/^\d/.test(w)) {
        if (last === 'digit' || last === 'small') break;
        current += Number(w); last = 'digit';
      } else if (w in SMALL) {
        const tensThenUnit = last === 'small' && current % 100 >= 20 && current % 10 === 0 && SMALL[w] < 10;
        if ((last === 'small' && !tensThenUnit) || last === 'digit') break;
        current += SMALL[w]; last = 'small';
      } else if (w === 'a' && !last) { current = 1; last = 'a'; }
      else if (w === 'hundred') { current = (current || 1) * 100; last = 'scale'; }
      else if (w in SCALE && (last || w !== 'k')) { total += (current || 1) * SCALE[w]; current = 0; last = 'scale'; }
      else if (w === 'and' && last === 'scale' && word(nextIndex(j)) in SMALL) { j = nextIndex(j); continue; }
      else break;
      end = j;
      j = nextIndex(j);
    }
    out.push(String(total + current));
    i = end + 1;
  }
  return out.join('').replace(/__P(\d+)__/g, (_, n) => phones[n]).replace(/\s+/g, ' ').trim();
}

export function extractNumbers(text) {
  const t = normalizeNumbers(text).replace(PHONE_RE, ' ').replace(/\b0\d{9,}\b/g, ' ');
  return (t.match(/\d+(?:\.\d+)?/g) || []).map(Number);
}
export const extractPhone = (text) => normalizeNumbers(text).match(/(?:\+92|0092|0)?3\d{9}\b/)?.[0];
