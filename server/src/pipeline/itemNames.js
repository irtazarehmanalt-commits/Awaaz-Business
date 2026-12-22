// The owner's own word for an item. When a stock command is spoken in Urdu (or another
// Perso-Arabic language), the item keeps the spoken name ("چائے") instead of the English
// translation ("tea"). The English word is kept beside it as an alias, so the same item is
// found whichever way the translator renders it next time ("sugar" / "Chinese" for "چینی").

const words = (s) => new Set(s.split(/\s+/).filter(Boolean));

// Number words 1-100 and the usual large and fractional ones.
const NUMBERS = words(`
  صفر ایک دو تین چار پانچ چھ چھے سات آٹھ نو دس گیارہ بارہ تیرہ چودہ پندرہ سولہ سترہ اٹھارہ انیس بیس
  اکیس بائیس تئیس چوبیس پچیس چھبیس ستائیس اٹھائیس انتیس تیس اکتیس بتیس تینتیس چونتیس پینتیس چھتیس سینتیس
  اڑتیس انتالیس چالیس اکتالیس بیالیس تینتالیس چوالیس پینتالیس چھیالیس سینتالیس اڑتالیس انچاس پچاس اکاون
  باون ترپن چون پچپن چھپن ستاون اٹھاون انسٹھ ساٹھ اکسٹھ باسٹھ ترسٹھ چونسٹھ پینسٹھ چھیاسٹھ سڑسٹھ اڑسٹھ
  انہتر ستر اکہتر بہتر تہتر چوہتر پچھتر چھہتر ستتر اٹھہتر اناسی اسی اکیاسی بیاسی تراسی چوراسی پچاسی
  چھیاسی ستاسی اٹھاسی نواسی نوے اکانوے بانوے ترانوے چورانوے پچانوے چھیانوے ستانوے اٹھانوے ننانوے
  سو سینکڑہ ہزار لاکھ کروڑ ڈیڑھ ڈھائی ساڑھے سوا پونے آدھا آدھی آدھے درجن
`);

// Units and packaging.
const UNITS = words(`
  پیکٹ پیکٹس پیکٹوں کلو کلوگرام گرام لیٹر تھیلا تھیلے تھیلی تھیلیاں تھیلوں بوری بوریاں بوریوں ڈبہ ڈبا ڈبے
  ڈبوں ڈبی ڈبیا ڈبیاں ریل ریلیں ریلوں بنڈل کارٹن پیٹی پیٹیاں بوتل بوتلیں بوتلوں عدد پیس گز میٹر ٹکڑے
  دانے بکس کریٹ رول جوڑے جوڑا من
`);

// Stock verbs, particles and money words: everything in a stock sentence that is not the item.
const FILLER = words(`
  سٹاک اسٹاک سامان مال میں سے کے کی کا کو اور نے ہے ہیں تھا تھی تھے آئے آئی آیا آئیں آ گئے گئی گیا گئیں
  ہو ہوا ہوئی ہوئے ہوگیا ہوگئی ہوگئے ڈال ڈالو ڈالیں ڈالنا دو دیں دے دیا دیئے دیے کر کرو کردو کریں کرنا
  نکال نکالو نکالیں نکالنا والے والی والا روپے روپیہ روپیے روپئے روپ قیمت ریٹ نئی نیا نئے اب کتنی کتنا
  کتنے بچی بچا بچے بچ باقی کیا خراب استعمال لے لو لیں لگا لگاؤ لگا دو رکھ رکھو رکھیں بیچ بیچنی بیچنا فی
  ٹوٹ ٹوٹے ٹوٹ گئے ضائع گم شامل جمع ہمارے میرے میری میرا ابھی آج کل یہ وہ جی ذرا پلیز براہ کرم
`);

const ARABIC = /[\u0600-\u06FF]/;
const PUNCT = /[،؛؟۔!?.,:;"'()\[\]{}«»\-–—]/g;
const DIGITS = /^[\d\u06F0-\u06F9\u0660-\u0669]+([.,][\d\u06F0-\u06F9\u0660-\u0669]+)?$/;

/**
 * The item's name as spoken, or null when it cannot be picked out with confidence:
 * not Perso-Arabic, no leftover word, more than one separate leftover group, or a long phrase.
 */
export function spokenItemName(transcript = '') {
  const text = String(transcript);
  if (!ARABIC.test(text)) return null;
  const tokens = text.replace(PUNCT, ' ').split(/\s+/).filter(Boolean);
  const groups = [];
  let current = null;
  for (const t of tokens) {
    const skip = NUMBERS.has(t) || UNITS.has(t) || FILLER.has(t) || DIGITS.test(t) || !ARABIC.test(t);
    if (skip) { current = null; continue; }
    if (!current) groups.push((current = []));
    current.push(t);
  }
  if (groups.length !== 1 || groups[0].length > 3) return null;
  return groups[0].join(' ');
}

const STOCK_INTENTS = new Set(['add_stock', 'remove_stock', 'set_price', 'query_stock']);

/**
 * Puts the spoken name on a single stock action and keeps the English one as its alias.
 * Several actions in one sentence are left alone: one leftover word cannot be told apart between them.
 */
export function useSpokenItemNames(actions, transcript) {
  const stock = actions.filter((a) => STOCK_INTENTS.has(a.intent) && a.params?.itemName);
  if (stock.length !== 1 || actions.length !== 1) return actions;
  const spoken = spokenItemName(transcript);
  if (!spoken) return actions;
  const [a] = stock;
  if (a.params.itemName === spoken) return actions;
  return [{ ...a, params: { ...a.params, itemName: spoken, alias: a.params.itemName } }];
}
