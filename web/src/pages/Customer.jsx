import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, BellRing, FileDown, LogOut } from 'lucide-react';
import { useT, rupees } from '../lib/i18n.js';
import { api, openSocket } from '../lib/api.js';
import { billFile, download, loadBillFonts } from '../lib/billPdf.js';
import { AnswerRow, InvoiceBubble, MessageBox, PaymentBubble, TextBubble, Time } from '../components/Bubbles.jsx';
import LanguagePicker from '../components/LanguagePicker.jsx';

export const unreadIn = (f) => f.messages.filter((m) => m.from === 'owner' && !m.readAt).length + f.notifications.filter((n) => !n.read).length;

function noteText(t, n) {
  if (n.kind === 'message') return n.data.message;
  if (n.kind === 'reminder') return `${t('reminder')}: ${rupees(n.data.due)}`;
  if (n.kind === 'discount') return `${t('discount')}: ${rupees(n.data.amount)}`;
  return `${t('cancel_invoice')} #${n.data.invoice?.number}`;
}

export function Conversation({ chat, lang, reload, onBack, onLogout, prefix = '/my' }) {
  const t = useT();
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const body = useRef(null);
  const { business, customer } = chat;
  const unread = unreadIn(chat);

  useEffect(() => { if (unread) api(`${prefix}/read`, { method: 'POST', body: { businessId: business.id } }).then(reload).catch(() => {}); }, [unread]);

  const items = [
    ...chat.messages.map((m) => ({ key: m.id, at: m.date, chat: m })),
    ...chat.invoices.map((i) => ({ key: i.id, at: i.date, invoice: i })),
    ...chat.payments.map((p, n) => ({ key: `p${n}${p.date}`, at: p.date, payment: p })),
    // New bills and payments already have their own bubbles.
    ...chat.notifications.filter((n) => !['invoice', 'payment'].includes(n.kind)).map((n) => ({ key: n.id, at: n.date, note: n })),
  ].sort((a, b) => new Date(a.at) - new Date(b.at));
  useEffect(() => { if (body.current) body.current.scrollTop = body.current.scrollHeight; }, [items.length]);

  async function answer(invoiceId, response) {
    setError('');
    try {
      await api(`${prefix}/invoices/${invoiceId}/${response}`, { method: 'POST', body: { businessId: business.id } });
      await reload();
    } catch { setError(t('error')); }
  }

  async function send() {
    const text = draft;
    setDraft('');
    setError('');
    try {
      await api(`${prefix}/messages`, { method: 'POST', body: { businessId: business.id, text } });
      await reload();
    } catch (err) {
      setDraft(text);
      setError(t(err.status === 429 ? 'wait' : 'error'));
    }
  }

  return (
    <div className="chat" style={{ '--brand': business.color }}>
      <header className="chat-head">
        <button className="back" onClick={onBack} aria-label={t('back')}><ArrowRight /></button>
        <span className="who-button">
          <span className="avatar round">{business.name?.charAt(0)}</span>
          <span className="grow"><b dir="auto">{business.name}</b><small dir="ltr">{business.phone?.replace('+92', '0')}</small></span>
        </span>
        <span className={chat.due ? 'owed' : ''}>{t('due')} {rupees(chat.due)}</span>
        {onLogout && <button onClick={onLogout} aria-label={t('logout')}><LogOut size={20} /></button>}
      </header>
      <div className="chat-body" ref={body}>
        {items.map((m) => {
          if (m.chat) return <TextBubble key={m.key} message={m.chat} mine={m.chat.from === 'customer'} />;
          if (m.payment) return <PaymentBubble key={m.key} payment={m.payment} mine />;
          if (m.invoice) {
            return (
              <InvoiceBubble key={m.key} invoice={m.invoice} testId="customer-invoice">
                <AnswerRow invoice={m.invoice} onAnswer={answer} />
                {m.invoice.status !== 'cancelled' && (
                  <div className="send-row"><button onClick={() => download(billFile(m.invoice, customer, business, lang))}><FileDown size={16} /> PDF</button></div>
                )}
              </InvoiceBubble>
            );
          }
          return <article className="bubble in" key={m.key}><p dir="auto">{noteText(t, m.note)}</p><Time at={m.at} /></article>;
        })}
      </div>
      {error && <p className="error banner" role="alert">{error}</p>}
      <footer className="composer"><MessageBox value={draft} onChange={setDraft} onSend={send} /></footer>
    </div>
  );
}

export default function Customer({ lang, setLang, onLogout }) {
  const t = useT();
  const [feed, setFeed] = useState(null);
  const [open, setOpen] = useState(undefined); // business id; null = the list was asked for
  const [toast, setToast] = useState(null);
  const load = useCallback(() => api('/my/feed').then(setFeed).catch(() => setFeed((old) => old || [])), []);

  useEffect(() => {
    load();
    const socket = openSocket();
    let timer;
    const announce = (kind) => {
      setToast(kind);
      clearTimeout(timer);
      timer = setTimeout(() => setToast(null), 4000);
    };
    socket.on('notification', ({ kind }) => { announce(kind); load(); });
    socket.on('message', ({ type, from }) => { if (type === 'message.sent' && from === 'owner') announce('message'); load(); });
    socket.on('connect', load);
    return () => { clearTimeout(timer); socket.disconnect(); };
  }, [load]);
  useEffect(() => { loadBillFonts(lang); }, [lang]);

  const note = toast && <div className="toast" role="status" data-testid="toast"><BellRing /> {t(toast === 'cancelled' ? 'cancel_invoice' : toast)}</div>;
  // With a single business there is nothing to choose: go straight into the chat.
  const chat = feed?.find((f) => f.business.id === open) || (open === undefined && feed?.length === 1 ? feed[0] : null);
  if (chat) return <>{note}<Conversation key={chat.business.id} chat={chat} lang={lang} reload={load} onBack={() => setOpen(null)} onLogout={onLogout} /></>;

  const total = feed?.reduce((s, f) => s + f.due, 0) || 0;
  return (
    <div className="shell customer">
      <header className="topbar">
        <span className="who"><img src="/logo.svg" alt="" width="46" /><b>{t('app')}</b></span>
        <button className="icon-btn" onClick={onLogout} aria-label={t('logout')}><LogOut size={20} /></button>
      </header>
      {note}
      <main className="page">
        <LanguagePicker value={lang} onChange={setLang} customer />
        <section className="hero-card">
          <small>{t('pendingDues')}</small>
          <b dir="ltr">{rupees(total)}</b>
          <span>{feed?.reduce((s, f) => s + f.invoices.length, 0) || 0} {t('bills')} · {t('payments')} <bdi dir="ltr">{rupees(feed?.reduce((s, f) => s + f.payments.reduce((x, p) => x + p.amount, 0), 0))}</bdi></span>
        </section>
        {feed && !feed.length && <p className="muted center pad">{t('noBills')}</p>}
        <div className="list">
          {feed?.map((f) => (
            <button className="card person" key={f.business.id} onClick={() => setOpen(f.business.id)} data-testid="business-chat">
              <div className="avatar round" style={{ background: f.business.color }}>{f.business.name?.charAt(0)}</div>
              <div className="grow"><b dir="auto">{f.business.name}</b><small className="preview-line" dir="auto">{f.messages[0]?.text}</small></div>
              {unreadIn(f) > 0 && <span className="badge alert">{unreadIn(f)}</span>}
              <div className="end"><small>{t('due')}</small><b className={f.due ? 'owed' : ''}>{rupees(f.due)}</b></div>
            </button>
          ))}
        </div>
      </main>
    </div>
  );
}
