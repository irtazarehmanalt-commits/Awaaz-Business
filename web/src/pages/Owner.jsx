import { useEffect, useState } from 'react';
import { NavLink, Route, Routes, useLocation, useMatch, useParams } from 'react-router-dom';
import { LayoutDashboard, ReceiptText, Users, Boxes, Banknote, LogOut, MessagesSquare } from 'lucide-react';
import { useT } from '../lib/i18n.js';
import { openSocket } from '../lib/api.js';
import Home from './Home.jsx';
import Dashboard from './Dashboard.jsx';
import { Bills, Stock, Money } from './Ledger.jsx';
import Customers from './Customers.jsx';
import Chat from './Chat.jsx';
import { ShopChat, ShopList, useShops } from './Inbox.jsx';
import { ChatSwitch } from './Customers.jsx';
import ProfileForm, { Avatar } from './ProfileForm.jsx';

const WIDE = '(min-width: 1000px)';
function useWide() {
  const [wide, setWide] = useState(() => matchMedia(WIDE).matches);
  useEffect(() => {
    const m = matchMedia(WIDE);
    const change = () => setWide(m.matches);
    m.addEventListener('change', change);
    return () => m.removeEventListener('change', change);
  }, []);
  return wide;
}

function ChatRoute(props) {
  const { id } = useParams();
  return <Chat key={id} id={id} {...props} />;
}
function ShopRoute(props) {
  const { id } = useParams();
  return <ShopChat key={id} id={id} {...props} />;
}

function Pick() {
  const t = useT();
  return (
    <div className="pick">
      <span className="pick-icon"><MessagesSquare size={56} /></span>
      <h2>{t('app')}</h2>
      <p className="muted">{t('pickChat')}</p>
    </div>
  );
}

/** Desktop: a navigation rail, the chat list, and the open chat or page side by side. */
function Desktop({ business, reload, lang, setLang, onLogout, version, shops, tabs }) {
  const t = useT();
  const { pathname } = useLocation();
  const chatsArea = pathname === '/' || pathname === '/shops' || pathname.startsWith('/chat/') || pathname.startsWith('/inbox/');
  const onShops = pathname === '/shops' || pathname.startsWith('/inbox/');
  const page = (el) => <div className="pane-scroll"><div className="page">{el}</div></div>;
  return (
    <div className="desk" style={{ '--brand': business.color }}>
      <nav className="rail">
        <NavLink to="/profile" className="rail-me" data-testid="profile-link" title={business.name}><Avatar business={business} size={42} /></NavLink>
        {tabs.map(([to, Icon, label]) => {
          const on = to === '/' ? chatsArea : pathname === to;
          return <NavLink key={to} to={to} className={on ? 'active' : ''} data-testid={`tab-${label}`} title={t(label)}><Icon size={22} /><span>{t(label)}</span></NavLink>;
        })}
        <button className="rail-out" onClick={onLogout} aria-label={t('logout')} title={t('logout')}><LogOut size={20} /></button>
      </nav>
      {chatsArea && (
        <aside className="pane-list">
          <header className="pane-head">
            <Avatar business={business} size={40} />
            <span className="grow"><b dir="auto">{business.name}</b><small>{t(business.type)} · <bdi dir="ltr">{business.phone?.replace(/^\+92/, '0')}</bdi></small></span>
          </header>
          <div className="pane-scroll pad-list">
            {onShops ? <><ChatSwitch shops={shops} /><ShopList feed={shops} /></> : <Customers version={version} shops={shops} />}
          </div>
        </aside>
      )}
      <main className="pane-main">
        <Routes>
          <Route index element={<Pick />} />
          <Route path="shops" element={<Pick />} />
          <Route path="chat/:id" element={<ChatRoute business={business} lang={lang} version={version} />} />
          <Route path="inbox/:id" element={<ShopRoute lang={lang} version={version} />} />
          <Route path="voice" element={page(<><Dashboard version={version} /><Home lang={lang} version={version} /></>)} />
          <Route path="bills" element={page(<Bills version={version} />)} />
          <Route path="stock" element={page(<Stock version={version} />)} />
          <Route path="money" element={page(<Money version={version} />)} />
          <Route path="profile" element={page(<ProfileForm business={business} lang={lang} setLang={setLang} onSaved={reload} />)} />
        </Routes>
      </main>
    </div>
  );
}

export default function Owner({ business, reload, lang, setLang, onLogout }) {
  const t = useT();
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const socket = openSocket();
    const bump = () => setVersion((v) => v + 1);
    socket.on('command', bump);
    socket.on('changed', bump);
    socket.on('message', bump); // chats other shops have with this owner's number
    socket.on('notification', bump);
    socket.io.on('reconnect', bump);
    return () => socket.disconnect();
  }, []);

  const tabs = [['/', Users, 'customers'], ['/bills', ReceiptText, 'bills'], ['/stock', Boxes, 'stock'], ['/money', Banknote, 'money'], ['/voice', LayoutDashboard, 'dashboard']];
  // A chat takes the whole screen, like a messaging app.
  const [shops] = useShops(version);
  const wide = useWide();
  const inChat = useMatch('/chat/:id');
  const inShop = useMatch('/inbox/:id');
  if (wide) return <Desktop {...{ business, reload, lang, setLang, onLogout, version, shops, tabs }} />;
  if (inShop) return <div style={{ '--brand': business.color }}><ShopChat key={inShop.params.id} id={inShop.params.id} lang={lang} version={version} /></div>;
  if (inChat) {
    return (
      <div style={{ '--brand': business.color }}>
        <Chat key={inChat.params.id} id={inChat.params.id} business={business} lang={lang} version={version} />
      </div>
    );
  }
  return (
    <div className="shell" style={{ '--brand': business.color }}>
      <header className="topbar">
        <NavLink to="/profile" className="who" data-testid="profile-link">
          <Avatar business={business} size={46} />
          <span><b dir="auto">{business.name}</b><small>{t(business.type)} · <bdi dir="ltr">{business.phone?.replace(/^\+92/, '0')}</bdi></small></span>
        </NavLink>
        <button className="icon-btn" onClick={onLogout} aria-label={t('logout')}><LogOut size={20} /></button>
      </header>

      <main className="page">
        <Routes>
          <Route index element={<Customers version={version} shops={shops} />} />
          <Route path="shops" element={<><ChatSwitch shops={shops} /><ShopList feed={shops} /></>} />
          <Route path="voice" element={<><Dashboard version={version} /><Home lang={lang} version={version} /></>} />
          <Route path="bills" element={<Bills version={version} />} />
          <Route path="stock" element={<Stock version={version} />} />
          <Route path="money" element={<Money version={version} />} />
          <Route path="profile" element={<ProfileForm business={business} lang={lang} setLang={setLang} onSaved={reload} />} />
        </Routes>
      </main>

      <nav className="tabbar">
        {tabs.map(([to, Icon, label]) => (
          <NavLink key={to} to={to} end data-testid={`tab-${label}`}><Icon size={24} /><span>{t(label)}</span></NavLink>
        ))}
      </nav>
    </div>
  );
}
