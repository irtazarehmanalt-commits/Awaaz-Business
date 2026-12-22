import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, FileDown, Mail, MessageCircle, Mic, Pencil, Send, Square, Loader2 } from 'lucide-react';
import { useT, rupees, day } from '../lib/i18n.js';
import { api } from '../lib/api.js';
import { startRecording } from '../lib/recorder.js';
import { billFile, download, loadBillFonts } from '../lib/billPdf.js';
import { avatarColor, initial } from '../lib/look.js';
import { AnswerRow, InvoiceBubble, MessageBox, PaymentBubble, TextBubble, Time } from '../components/Bubbles.jsx';
import CommandCard from '../components/CommandCard.jsx';
import { CustomerForm } from './Customers.jsx';

const WAITING = ['ready', 'needs_info', 'needs_choice'];

/** Opens the owner's own WhatsApp or mail app with the text filled in; the owner presses send there. */
function SendRow({ customer, subject, text, onMissing }) {
  const t = useT();
  const body = encodeURIComponent(text);
  return (
    <div className="send-row">
      {customer.phone
        ? <a href={`https://wa.me/${customer.phone.replace('+', '')}?text=${body}`} target="_blank" rel="noreferrer"><MessageCircle size={16} /> WhatsApp</a>
        : <button onClick={onMissing}><MessageCircle size={16} /> WhatsApp</button>}
      {customer.email
        ? <a href={`mailto:${customer.email}?subject=${encodeURIComponent(subject)}&body=${body}`}><Mail size={16} /> {t('email')}</a>
        : <button onClick={onMissing}><Mail size={16} /> {t('email')}</button>}
    </div>
  );
}

/**
 * Sends the bill as a PDF. A web page cannot attach a file to a chosen WhatsApp number by itself:
 * on a phone the share sheet takes the file; on a computer it is downloaded and the chat is opened.
 */
function BillRow({ customer, subject, makeFile, onMissing }) {
  const t = useT();
  const [hint, setHint] = useState(false);

  async function whatsapp() {
    const file = makeFile();
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: subject }).catch(() => {});
      return;
    }
    if (!customer.phone) return onMissing();
    download(file);
    window.open(`https://wa.me/${customer.phone.replace('+', '')}`, '_blank', 'noopener');
    setHint(true);
  }
  function email() {
    if (!customer.email) return onMissing();
    download(makeFile());
    window.location.href = `mailto:${customer.email}?subject=${encodeURIComponent(subject)}`;
    setHint(true);
  }

  return (
    <>
      <div className="send-row">
        <button onClick={whatsapp}><MessageCircle size={16} /> WhatsApp</button>
        <button onClick={email}><Mail size={16} /> {t('email')}</button>
        <button onClick={() => download(makeFile())} data-testid="bill-pdf"><FileDown size={16} /> PDF</button>
      </div>
      {hint && <p className="attach-hint">{t('attachHint')}</p>}
    </>
  );
}

export default function Chat({ id, business, lang, version }) {
  const t = useT();
  const [data, setData] = useState(null);
  const [config, setConfig] = useState({ mock: false, maxAudioSeconds: 30 });
  const [editing, setEditing] = useState(false);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [draft, setDraft] = useState('');
  const stop = useRef(null);
  const followUp = useRef(null);
  const body = useRef(null);
  const alive = useRef(true);

  const fail = (err) => setError(t(err.code === 'voice_unavailable' ? 'voiceDown' : err.code === 'expired' ? 'expired' : err.status === 429 ? 'wait' : 'error'));
  const load = useCallback(() => api(`/customers/${id}/chat`).then(setData), [id]);

  useEffect(() => { load().catch(fail); }, [load, version]);
  useEffect(() => { loadBillFonts(lang); }, [lang]);
  useEffect(() => {
    alive.current = true;
    fetch('/api/config').then((r) => r.json()).then(setConfig).catch(() => {});
    // Leaving the chat while recording throws the recording away.
    return () => { alive.current = false; stop.current?.(); };
  }, []);

  // Polling is only a backup for a missed socket message.
  const working = data?.commands.some((c) => ['processing', 'confirmed'].includes(c.status));
  useEffect(() => {
    if (!working) return undefined;
    const timer = setInterval(() => load().catch(() => {}), 2000);
    return () => clearInterval(timer);
  }, [working, load]);

  // New messages appear at the bottom, as in any chat.
  const size = data ? data.commands.length + data.invoices.length + data.payments.length + data.notes.length + data.messages.length + (data.incoming?.invoices.length || 0) : 0;
  const unread = data?.messages.some((m) => m.from === 'customer' && !m.readAt);
  useEffect(() => { if (unread) api(`/customers/${id}/read`, { method: 'POST' }).then(load).catch(() => {}); }, [unread]);

  async function answerBill(invoiceId, response) {
    setError('');
    try {
      await api(`/inbox/invoices/${invoiceId}/${response}`, { method: 'POST', body: { businessId: data.incoming.businessId } });
      await load();
    } catch { setError(t('error')); }
  }

  async function sendToCustomer() {
    const message = draft;
    setDraft('');
    setError('');
    try {
      await api(`/customers/${id}/messages`, { method: 'POST', body: { text: message } });
      await load();
    } catch (err) {
      setDraft(message);
      fail(err);
    }
  }
  useEffect(() => { if (body.current) body.current.scrollTop = body.current.scrollHeight; }, [size, working, editing]);

  async function send(path, options) {
    setBusy(true);
    setError('');
    try {
      await api(path, options);
      followUp.current = null;
    } catch (err) {
      fail(err);
    } finally {
      await load().catch(() => {});
      setBusy(false);
    }
  }

  // Speaking while a request is waiting corrects it or adds the missing detail.
  const waiting = () => {
    const latest = data?.commands[0];
    return followUp.current || (latest && WAITING.includes(latest.status) && new Date(latest.expiresAt) > new Date() ? latest.id : undefined);
  };

  async function toggle() {
    if (recording) return stop.current?.();
    setError('');
    const previous = waiting();
    try {
      stop.current = await startRecording(config.maxAudioSeconds, (blob) => {
        stop.current = null;
        if (!alive.current) return;
        setRecording(false);
        const form = new FormData();
        form.append('customerId', id);
        if (previous) form.append('followUpOf', previous);
        form.append('audio', blob, 'command');
        send('/commands', { method: 'POST', form });
      });
      setRecording(true);
    } catch {
      setError(t('micDenied'));
    }
  }

  const sendText = (e) => {
    e.preventDefault();
    send('/commands/text', { method: 'POST', body: { text, customerId: id, followUpOf: waiting() } });
    setText('');
  };

  if (!data) return <div className="chat"><header className="chat-head"><Link to="/" aria-label={t('back')}><ArrowRight /></Link></header>{error && <p className="error banner">{error}</p>}</div>;
  const { customer } = data;

  const signature = business.name;
  const noteText = (n) => (n.kind === 'message' ? n.data.message : `${t('reminder')}: ${rupees(n.data.due)}`);

  const messages = [
    ...data.messages.map((m) => ({ key: m.id, at: m.date, chat: m })),
    ...data.commands.filter((c) => c.status !== 'cancelled').map((c) => ({ key: c.id, at: c.createdAt, command: c })),
    ...data.invoices.map((i) => ({ key: i.id, at: i.date, invoice: i })),
    ...data.payments.map((p) => ({ key: p.id, at: p.date, payment: p })),
    // The other shop's bills to me, and what I paid it, sit in the same thread.
    ...(data.incoming?.invoices || []).map((i) => ({ key: `in${i.id}`, at: i.date, received: i })),
    ...(data.incoming?.payments || []).map((p) => ({ key: `ip${p.id}`, at: p.date, paidByMe: p })),
    ...data.notes.map((n) => ({ key: n.id, at: n.date, note: n })),
  ].sort((a, b) => new Date(a.at) - new Date(b.at));

  const edit = () => setEditing(true);

  return (
    <div className="chat">
      <header className="chat-head">
        <Link to="/" className="back" data-testid="chat-back" aria-label={t('back')}><ArrowRight /></Link>
        <button className="who-button" onClick={edit}>
          <span className="avatar round" style={{ background: avatarColor(customer.name) }}>{initial(customer.name)}</span>
          <span className="grow"><b dir="auto">{customer.name}</b><small dir="ltr">{customer.phone.replace('+92', '0') || customer.email}</small></span>
        </button>
        <span className={customer.due ? 'owed' : ''}>{t('due')} {rupees(customer.due)}</span>
        <button onClick={edit} aria-label={t('editCustomer')}><Pencil size={20} /></button>
      </header>

      {customer.phone
        ? !customer.joined && (
          <p className="join-note">{t('notJoined')} <a href="/" target="_blank" rel="noreferrer" dir="ltr">{location.origin}</a></p>
        )
        : <p className="join-note"><button className="link" onClick={edit}>{t('no_phone')}</button></p>}

      <div className="chat-body" ref={body}>
        {editing && <CustomerForm customer={customer} onSaved={() => { setEditing(false); load().catch(fail); }} onCancel={() => setEditing(false)} />}
        {!messages.length && !editing && <p className="muted center pad">{t('chatEmpty')}</p>}
        {messages.map((m) => {
          if (m.command) {
            return (
              <CommandCard key={m.key} command={m.command} lang={lang} busy={busy}
                onConfirm={() => send(`/commands/${m.key}/confirm`, { method: 'POST' })}
                onCancel={() => send(`/commands/${m.key}/cancel`, { method: 'POST' })}
                onChoose={(actionIndex, choice) => send(`/commands/${m.key}/choose`, { method: 'POST', body: { actionIndex, ...choice } })}
                onSpeakMore={() => { followUp.current = m.key; toggle(); }} />
            );
          }
          if (m.received) return <InvoiceBubble key={m.key} invoice={m.received} testId="received-invoice"><AnswerRow invoice={m.received} onAnswer={answerBill} /></InvoiceBubble>;
          if (m.paidByMe) return <PaymentBubble key={m.key} payment={m.paidByMe} mine />;
          if (m.chat) return <TextBubble key={m.key} message={m.chat} mine={m.chat.from === 'owner'} />;
          if (m.invoice) {
            const i = m.invoice;
            return (
              <InvoiceBubble key={m.key} invoice={i} mine testId="chat-invoice">
                {i.status !== 'cancelled' && <BillRow customer={customer} subject={`${signature} #${i.number}`} makeFile={() => billFile(i, customer, business, lang)} onMissing={edit} />}
              </InvoiceBubble>
            );
          }
          if (m.payment) return <PaymentBubble key={m.key} payment={m.payment} />;
          return (
            <article className="bubble out" key={m.key}>
              <p dir="auto">{noteText(m.note)}</p>
              <Time at={m.at} />
              <SendRow customer={customer} subject={signature} text={`${signature}\n${noteText(m.note)}`} onMissing={edit} />
            </article>
          );
        })}
      </div>

      {error && <p className="error banner" role="alert">{error}</p>}
      {/* Typed words go to the customer. The mic is for the assistant: bills, payments and so on. */}
      {config.mock && (
        <details className="test-row" data-testid="chat-test">
          <summary>{t('testMode')}</summary>
          <form onSubmit={sendText} dir="ltr" className="with-mic">
            <input data-testid="chat-text" value={text} onChange={(e) => setText(e.target.value)} placeholder="English command (testing)" />
            <button className="icon-btn" data-testid="chat-send" disabled={busy || !text.trim()} aria-label="send command"><Send size={18} /></button>
          </form>
        </details>
      )}
      {(recording || busy || working) && <p className="test-row">{recording ? t('listening') : t('understanding')}</p>}
      <footer className="composer">
        <MessageBox value={draft} onChange={setDraft} onSend={sendToCustomer} disabled={!customer.phone} />
        <button className={`mini-mic ${recording ? 'live' : ''}`} data-testid="chat-mic" onClick={toggle} disabled={busy} aria-label={t('tapToSpeak')}>
          {busy ? <Loader2 className="spin" /> : recording ? <Square /> : <Mic size={28} />}
        </button>
      </footer>
    </div>
  );
}
