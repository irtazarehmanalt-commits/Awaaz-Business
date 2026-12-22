const HONORIFICS = /\b(mr|mrs|ms|miss|mister|sir|sahib|sahab|saab|sb|bhai|jan|ji|chacha|uncle|madam|bibi)\b\.?/gi;

export const cleanName = (s = '') => String(s).replace(HONORIFICS, ' ').replace(/[^\p{L}\p{M}\p{N} '-]/gu, ' ').replace(/\s+/g, ' ').trim();
export const nameKey = (s) => cleanName(s).toLowerCase();

// Folds common spelling variants produced by translation (Ahmad/Ahmed, Mohammad/Muhammad).
export const soundKey = (s) => nameKey(s)
  .replace(/\bm(o|u)h?am+[ae]d\b/g, 'muhammad')
  .replace(/ph/g, 'f').replace(/ee/g, 'i').replace(/oo/g, 'u')
  .replace(/(.)\1+/g, '$1')
  .replace(/e(?=d\b)/g, 'a');

export function singular(s) {
  const k = nameKey(s);
  return k.length > 3 && k.endsWith('s') && !k.endsWith('ss') ? k.slice(0, -1) : k;
}

/** Translation often changes vowels (Bilal / Balal). Such names are only suggested, never chosen for the owner. */
const skeleton = (s) => soundKey(s).replace(/(?!^)[aeiouy]/g, '');
export function similarCustomers(spoken, customers) {
  const key = skeleton(spoken);
  return key.length < 2 ? [] : customers.filter((c) => soundKey(c.name).split(' ').some((w) => skeleton(w) === key)).slice(0, 4);
}

/** Exact full-name matches win; otherwise any customer sharing all spoken name words. */
export function matchCustomers(spoken, customers) {
  const key = soundKey(spoken);
  if (!key) return [];
  const exact = customers.filter((c) => soundKey(c.name) === key);
  const words = key.split(' ');
  const partial = customers.filter((c) => {
    const have = soundKey(c.name).split(' ');
    return words.every((w) => have.includes(w));
  });
  // "Ahmed" with both "Ahmed" and "Ahmed Khan" saved is ambiguous: ask the owner.
  return words.length === 1 ? partial : exact.length ? exact : partial;
}
