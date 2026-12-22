import { useCallback, useEffect, useState } from 'react';
import { LogOut, RefreshCw, Store, User, MessageCircle, ReceiptText, Search, ShieldCheck } from 'lucide-react';
import { useT } from '../lib/i18n.js';
import { api } from '../lib/api.js';
import { avatarColor, initial, when } from '../lib/look.js';

const local = (phone = '') => phone.replace('+92', '0');

/** One shop and everyone it saved, drawn as a tree. Contacts it has talked to come first and stand out. */
function ShopTree({ shop, open, onToggle }) {
  const t = useT();
  return (
    <li className="tree-shop" data-testid="admin-shop">
      <button className="tree-head" onClick={onToggle} aria-expanded={open}>
        <span className="avatar round" style={{ background: shop.color || avatarColor(shop.name) }}>{initial(shop.name)}</span>
        <span className="grow">
          <b dir="auto">{shop.name || '—'}</b>
          <small><span dir="ltr">{local(shop.phone)}</span>{shop.ownerName && <> · <bdi>{shop.ownerName}</bdi></>}{shop.city && <> · <bdi>{shop.city}</bdi></>}</small>
        </span>
        <span className="pill"><MessageCircle size={14} /> {shop.talkedTo}/{shop.contacts.length}</span>
      </button>
      {open && (
        <ul className="tree">
          {!shop.contacts.length && <li className="muted">{t('empty')}</li>}
          {shop.contacts.map((c, i) => (
            <li key={i} className={c.messages ? 'talked' : 'quiet'} data-testid="admin-contact">
              <span className="avatar round sm" style={{ background: avatarColor(c.name) }}>{c.isShop ? <Store size={14} /> : initial(c.name)}</span>
              <span className="grow">
                <bdi><b>{c.name}</b></bdi>
                <small dir="ltr">{local(c.phone) || '—'}</small>
              </span>
              {c.isShop && <span className="pill shop"><Store size={12} /> <bdi>{c.shopName}</bdi></span>}
              <span className={`pill ${c.joined ? 'ok' : ''}`}>{t(c.joined ? 'hasAccount' : 'noAccount')}</span>
              {c.messages > 0 && <span className="pill talk"><MessageCircle size={12} /> {c.messages} · <span dir="ltr">{when(c.lastMessageAt)}</span></span>}
              {c.bills > 0 && <span className="pill"><ReceiptText size={12} /> {c.bills}</span>}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export default function Admin({ onLogout }) {
  const t = useT();
  const [data, setData] = useState(null);
  const [query, setQuery] = useState('');
  const [closed, setClosed] = useState(new Set());
  const [view, setView] = useState('tree');
  const load = useCallback(() => api('/admin/overview').then(setData).catch(() => {}), []);
  useEffect(() => {
    load();
    const timer = setInterval(load, 15_000); // read on demand: the admin view is not pushed
    return () => clearInterval(timer);
  }, [load]);

  const q = query.trim().toLowerCase().replace(/^0/, '');
  const hit = (...xs) => !q || xs.some((x) => String(x || '').toLowerCase().includes(q));
  const shops = data?.tree
    .map((s) => (hit(s.name, s.phone, s.ownerName, s.city) ? s : { ...s, contacts: s.contacts.filter((c) => hit(c.name, c.phone, c.shopName)) }))
    .filter((s) => hit(s.name, s.phone, s.ownerName, s.city) || s.contacts.length) || [];
  const people = data?.people.filter((p) => hit(p.phone, p.shop)) || [];
  const toggle = (id) => setClosed((c) => { const n = new Set(c); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const total = (key, label, Icon) => <div className="kpi plain"><span className="kpi-icon"><Icon size={18} /></span><small>{t(label)}</small><b dir="ltr">{data?.totals[key] ?? '…'}</b></div>;

  return (
    <div className="shell admin">
      <header className="topbar">
        <span className="who"><span className="avatar logo-badge"><ShieldCheck /></span><span><b>{t('admin')}</b><small>{t('app')}</small></span></span>
        <span className="row">
          <button className="icon-btn" onClick={load} aria-label="refresh"><RefreshCw size={18} /></button>
          <button className="icon-btn" onClick={onLogout} aria-label={t('logout')}><LogOut size={20} /></button>
        </span>
      </header>
      <main className="page wide">
        <section className="kpis six">
          {total('businesses', 'shops', Store)}
          {total('people', 'people', User)}
          {total('contacts', 'contacts', User)}
          {total('conversations', 'conversations', MessageCircle)}
          {total('messages', 'messagesCount', MessageCircle)}
          {total('bills', 'bills', ReceiptText)}
        </section>
        <div className="search"><Search size={18} /><input data-testid="admin-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('search')} /></div>
        <nav className="switch">
          <button className={view === 'tree' ? 'active' : ''} onClick={() => setView('tree')}>{t('whoTalked')}</button>
          <button className={view === 'people' ? 'active' : ''} onClick={() => setView('people')} data-testid="admin-people-tab">{t('allNumbers')}</button>
        </nav>
        {view === 'tree' ? (
          <ul className="tree-root">
            {shops.map((s) => <ShopTree key={s.id} shop={s} open={!closed.has(s.id)} onToggle={() => toggle(s.id)} />)}
            {data && !shops.length && <li className="muted center pad">{t('empty')}</li>}
          </ul>
        ) : (
          <div className="panel">
            <table className="table" data-testid="admin-people">
              <thead><tr><th>{t('phone')}</th><th>{t('shops')}</th><th>{t('savedBy')}</th><th>{t('account')}</th></tr></thead>
              <tbody>
                {people.map((p) => (
                  <tr key={p.phone}>
                    <td dir="ltr">{local(p.phone)}</td>
                    <td><bdi>{p.shop || '—'}</bdi></td>
                    <td>{p.savedBy}</td>
                    <td><span className={`pill ${p.joined ? 'ok' : ''}`}>{t(p.joined ? 'hasAccount' : 'noAccount')}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  );
}
