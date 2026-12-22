// Small visual helpers shared by the lists.
const AVATAR = ['#0f9d77', '#1c7ed6', '#ae3ec9', '#e8590c', '#2f9e44', '#c2255c', '#3b5bdb', '#9c6b00'];

/** The same name always gets the same avatar colour. */
export function avatarColor(name = '') {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return AVATAR[h % AVATAR.length];
}

/** "14:05" for today, "Yesterday"-style day otherwise: like a chat list. */
export function when(at) {
  if (!at) return '';
  const d = new Date(at);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
}

export const initial = (name = '') => name.trim().charAt(0).toUpperCase() || '؟';
