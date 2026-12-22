// The bill is drawn on a canvas, so the browser shapes Urdu, Pashto and Sindhi correctly (PDF text
// libraries do not), and that picture is wrapped in a one-page A4 PDF. No network, no extra packages.
import { translate, rupees } from './i18n.js';

const fullDay = (d) => new Date(d).toLocaleDateString('en-GB');

const W = 1240, H = 1754, M = 80; // A4 at 150 dpi
const RTL_FONT = { ur: 'Noto Nastaliq Urdu', pa: 'Noto Nastaliq Urdu', skr: 'Noto Nastaliq Urdu', ps: 'Noto Naskh Arabic', sd: 'Noto Naskh Arabic' };
const family = (lang) => `Inter, '${RTL_FONT[lang] || 'Noto Naskh Arabic'}', sans-serif`;

/** Call when the screen opens: drawing has to be instant later, or the browser blocks sharing. */
export function loadBillFonts(lang) {
  const sample = 'بل ₨ Aa1';
  return Promise.all([400, 700].map((w) => document.fonts.load(`${w} 30px ${family(lang)}`, sample))).catch(() => {});
}

function draw(invoice, customer, business, lang) {
  const t = (key) => translate(lang, key);
  const rtl = lang !== 'en';
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d');
  const brand = business.color || '#0f9d77';

  // `start` is the reading side (right in Urdu), `end` the other one.
  const start = rtl ? W - M : M, end = rtl ? M : W - M;
  const at = (offset) => (rtl ? W - M - offset : M + offset);
  function text(value, x, y, { size = 30, bold = false, color = '#10231d', align = 'start', max = W - 2 * M } = {}) {
    c.font = `${bold ? 700 : 400} ${size}px ${family(lang)}`;
    c.fillStyle = color;
    // Amounts, numbers and dates always read left to right ("₨ 700"); only the side they hang from follows the language.
    const latin = /^[-+\s\d₨,./#]+$/.test(value);
    c.direction = rtl && !latin ? 'rtl' : 'ltr';
    c.textAlign = align === 'center' ? 'center' : (align === 'start') === rtl ? 'right' : 'left';
    c.fillText(String(value), x, y, max);
  }
  const box = (x, y, w, h, color, radius = 0) => { c.fillStyle = color; c.beginPath(); c.roundRect(x, y, w, h, radius); c.fill(); };

  box(0, 0, W, H, '#fff');
  box(0, 0, W, 290, brand);
  text(business.name, start, 125, { size: 60, bold: true, color: '#fff', max: 720 });
  text([business.ownerName, business.city].filter(Boolean).join(' · '), start, 195, { color: '#e6fcf5', max: 720 });
  text((business.phone || '').replace('+92', '0'), start, 250, { color: '#e6fcf5' });
  text(t('bills'), end, 140, { size: 80, bold: true, color: '#fff', align: 'end' });
  text(`#${invoice.number}`, end, 205, { size: 40, color: '#fff', align: 'end' });
  text(fullDay(invoice.date), end, 250, { color: '#e6fcf5', align: 'end' });

  box(M, 340, W - 2 * M, 170, '#f3f7f5', 24);
  text(t('customerName'), at(36), 400, { size: 26, color: '#5f716b' });
  text(customer.name, at(36), 465, { size: 44, bold: true, max: 620 });
  text((customer.phone || customer.email || '').replace('+92', '0'), rtl ? M + 36 : W - M - 36, 465, { align: 'end', color: '#5f716b' });

  // Items table: name, quantity, price, amount.
  const cols = [30, 560, 740, W - 2 * M - 30];
  box(M, 560, W - 2 * M, 80, brand, 16);
  const head = { bold: true, color: '#fff', size: 28 };
  text(t('itemName'), at(cols[0]), 612, head);
  text(t('quantity'), at(cols[1]), 612, { ...head, align: 'center' });
  text(t('price'), at(cols[2]), 612, { ...head, align: 'center' });
  text(t('amount'), at(cols[3]), 612, { ...head, align: 'end' });
  const items = invoice.items.slice(0, 8); // the catalogue allows 20; the rest are summed in one row below
  const rest = invoice.items.slice(8);
  const rows = rest.length
    ? [...items, { name: `+ ${rest.length}`, quantity: 1, unitPrice: rest.reduce((s, l) => s + l.quantity * l.unitPrice, 0) }]
    : items;
  let y = 640;
  rows.forEach((l, n) => {
    if (n % 2) box(M, y, W - 2 * M, 70, '#f8faf9');
    text(l.name === 'goods' ? t('goods') : l.name, at(cols[0]), y + 46, { max: 440 });
    text(l.quantity, at(cols[1]), y + 46, { align: 'center' });
    text(rupees(l.unitPrice), at(cols[2]), y + 46, { align: 'center', max: 190 });
    text(rupees(l.quantity * l.unitPrice), at(cols[3]), y + 46, { align: 'end', max: 220 });
    y += 70;
  });
  box(M, y, W - 2 * M, 3, brand);

  const sum = (label, value, options = {}) => {
    y += 66;
    text(label, at(560), y, options);
    text(value, at(cols[3]), y, { ...options, align: 'end' });
  };
  sum(t('total'), rupees(invoice.total));
  if (invoice.discount) sum(t('discount'), `- ${rupees(invoice.discount)}`);
  const paid = invoice.total - invoice.discount - invoice.balance;
  if (paid > 0) sum(t('paid'), `- ${rupees(paid)}`);
  y += 50;
  box(M, y, W - 2 * M, 130, '#fff6e0', 24);
  text(t('due'), at(36), y + 85, { size: 44, bold: true });
  text(rupees(invoice.balance), at(cols[3]), y + 88, { size: 60, bold: true, align: 'end', color: '#8f4a00' });
  text(t(invoice.status), W / 2, y + 85, { size: 36, bold: true, align: 'center', color: invoice.status === 'paid' ? '#1b6e2e' : '#a51d1d' });

  box(M, H - 190, W - 2 * M, 2, '#e3ece8');
  text(t('thanks'), W / 2, H - 110, { size: 40, bold: true, align: 'center', color: brand });
  text('Awaaz Business', W / 2, H - 45, { size: 22, align: 'center', color: '#8a9c96' });
  return canvas;
}

function pdfFromJpeg(jpeg) {
  const bytes = (s) => new TextEncoder().encode(s);
  const content = 'q 595 0 0 842 0 0 cm /Bill Do Q';
  const objects = [
    ['<< /Type /Catalog /Pages 2 0 R >>'],
    ['<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    ['<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Bill 4 0 R >> >> /Contents 5 0 R >>'],
    [`<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, '\nendstream'],
    [`<< /Length ${content.length} >>\nstream\n${content}\nendstream`],
  ];
  const parts = [];
  let size = 0;
  const add = (part) => { const b = typeof part === 'string' ? bytes(part) : part; parts.push(b); size += b.length; };
  add('%PDF-1.4\n');
  const offsets = objects.map((body, i) => {
    const offset = size;
    add(`${i + 1} 0 obj\n`);
    body.forEach(add);
    add('\nendobj\n');
    return offset;
  });
  const xref = size;
  add(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
  add(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return parts;
}

export function billFile(invoice, customer, business, lang) {
  const data = atob(draw(invoice, customer, business, lang).toDataURL('image/jpeg', 0.92).split(',')[1]);
  const jpeg = Uint8Array.from(data, (ch) => ch.charCodeAt(0));
  return new File(pdfFromJpeg(jpeg), `bill-${invoice.number}.pdf`, { type: 'application/pdf' });
}

export function download(file) {
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'), { href: url, download: file.name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
