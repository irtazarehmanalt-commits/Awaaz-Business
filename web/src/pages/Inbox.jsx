import { useCallback, useEffect, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useT, rupees } from '../lib/i18n.js';
import { api } from '../lib/api.js';
import { Conversation, unreadIn } from './Customer.jsx';

/** Chats with the shops that saved this owner's phone number as a customer. */
export function useShops(version) {
  const [feed, setFeed] = useState(null);
  const load = useCallback(() => api('/inbox/feed').then(setFeed).catch(() => setFeed((old) => old || [])), []);
  useEffect(() => { load(); }, [load, version]);
  return [feed, load];
}

export function ShopList({ feed: all }) {
  const t = useT();
  const feed = all?.filter((f) => !f.inContacts);
  return (
    <>
      {feed && !feed.length && <p className="muted center pad">{t('noShops')}</p>}
      <div className="list">
        {feed?.map((f) => (
          <NavLink className="card person" key={f.business.id} to={`/inbox/${f.business.id}`} data-testid="shop-chat">
            <div className="avatar round" style={{ background: f.business.color }}>{f.business.name?.charAt(0)}</div>
            <div className="grow"><bdi><b>{f.business.name}</b></bdi><small className="preview-line" dir="auto">{f.messages[0]?.text}</small></div>
            {unreadIn(f) > 0 && <span className="badge alert" data-testid="shop-unread">{unreadIn(f)}</span>}
            <div className="end"><small>{t('due')}</small><b className={f.due ? 'owed' : ''}>{rupees(f.due)}</b></div>
          </NavLink>
        ))}
      </div>
    </>
  );
}

export function ShopChat({ id, lang, version }) {
  const navigate = useNavigate();
  const [feed, load] = useShops(version);
  const chat = feed?.find((f) => f.business.id === id);
  return chat ? <Conversation chat={chat} lang={lang} reload={load} prefix="/inbox" onBack={() => navigate('/shops')} /> : <div className="splash"><img src="/logo.svg" alt="" /></div>;
}
