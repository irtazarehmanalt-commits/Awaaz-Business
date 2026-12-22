// Pakistani mobile numbers in any common spelling -> +923XXXXXXXXX
export function normalizePhone(input) {
  let d = String(input ?? '').replace(/[^\d+]/g, '');
  if (d.startsWith('+92')) d = d.slice(3);
  else if (d.startsWith('0092')) d = d.slice(4);
  else if (d.startsWith('92') && d.length === 12) d = d.slice(2);
  else if (d.startsWith('0')) d = d.slice(1);
  return /^3\d{9}$/.test(d) ? `+92${d}` : null;
}
