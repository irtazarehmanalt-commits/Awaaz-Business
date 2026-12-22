import { useEffect, useState } from 'react';
import {
  UserPlus, ReceiptText, Banknote, BadgePercent, Ban, PackagePlus, PackageMinus, Tag, Wallet, BellRing, Megaphone, MessageCircle,
  TrendingUp, HandCoins, Trophy, Boxes, BookUser, PieChart, CircleHelp, Check, X, User, Package, Phone, Hash, Mic, Volume2, CircleAlert, ChevronDown,
} from 'lucide-react';
import { useT, rupees } from '../lib/i18n.js';
import { api } from '../lib/api.js';
import { avatarColor } from '../lib/look.js';

// Actions that belong to one customer: the owner can always pick that customer by hand.
const FOR_CUSTOMER = new Set(['create_invoice', 'record_payment', 'apply_discount', 'cancel_invoice', 'send_reminder', 'send_message', 'query_dues', 'query_customer']);

/** All saved contacts in a searchable popup; also offers adding the spoken name as a new one. */
function ContactPicker({ spoken, onPick, onClose }) {
  const t = useT();
  const [list, setList] = useState(null);
  const [q, setQ] = useState('');
  useEffect(() => { api('/customers').then(setList).catch(() => setList([])); }, []);
  useEffect(() => {
    const esc = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  const key = q.trim().toLowerCase();
  const digits = key.replace(/\D/g, '');
  const shown = (list || []).filter((c) => !key || c.name.toLowerCase().includes(key) || (digits && (c.phone || '').replace('+92', '0').includes(digits)));
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal picker" role="dialog" aria-modal="true" aria-label={t('pickContact')} data-testid="contact-picker" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <b>{t('pickContact')}</b>
          <button className="icon-btn" onClick={onClose} aria-label={t('cancel')}><X size={20} /></button>
        </header>
        <input className="picker-search" dir="auto" autoFocus placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} data-testid="picker-search" />
        <ul className="picker-list">
          {list === null && <li className="muted center pad">…</li>}
          {shown.map((c) => (
            <li key={c.id}>
              <button data-testid="picker-contact" onClick={() => onPick({ customerId: c.id })}>
                <span className="avatar round" style={{ background: avatarColor(c.name) }}>{c.name.charAt(0)}</span>
                <span className="grow"><bdi><b>{c.name}</b></bdi>{c.phone && <small dir="ltr">{c.phone.replace('+92', '0')}</small>}</span>
                {c.due > 0 && <small className="due">{rupees(c.due)}</small>}
              </button>
            </li>
          ))}
          {list && !shown.length && <li className="muted center pad">{t('empty')}</li>}
        </ul>
        {spoken && (
          <button className="btn ghost picker-new" data-testid="picker-new" onClick={() => onPick({ create: true })}>
            <UserPlus size={18} /> {t('addNew')}: <bdi>{spoken}</bdi>
          </button>
        )}
      </div>
    </div>
  );
}


export const ICONS = {
  create_customer: UserPlus, create_invoice: ReceiptText, record_payment: Banknote, apply_discount: BadgePercent, cancel_invoice: Ban,
  add_stock: PackagePlus, remove_stock: PackageMinus, set_price: Tag, record_expense: Wallet, send_reminder: BellRing,
  remind_all: Megaphone, send_message: MessageCircle, query_sales: TrendingUp, query_dues: HandCoins, query_best_customer: Trophy,
  query_stock: Boxes, query_customer: BookUser, query_expenses: Wallet, query_profit: PieChart, unsupported: CircleHelp,
};
const FIELD = { amount: 'amount', customerName: 'customerName', name: 'customerName', itemName: 'itemName', quantity: 'quantity', unitPrice: 'price', message: 'message', items: 'amount' };

const Chip = ({ icon: Icon, children, strong }) => <span className={`fact ${strong ? 'strong' : ''}`}><Icon size={17} /> <bdi>{children}</bdi></span>;

function Facts({ action, onPickCustomer }) {
  const p = action.params;
  const line = p.items?.[0];
  const t = useT();
  const who = action.customer?.name || p.customerName || p.name;
  return (
    <div className="facts">
      {who && (onPickCustomer
        ? <button type="button" className="fact pick" data-testid="pick-customer" onClick={onPickCustomer} title={t('pickContact')}><User size={17} /> <bdi>{who}</bdi> <ChevronDown size={15} /></button>
        : <Chip icon={User}>{who}</Chip>)}
      {p.phone && <Chip icon={Phone}>{p.phone.replace('+92', '0')}</Chip>}
      {line && <Chip icon={Package}>{line.name}{line.quantity > 1 ? ` × ${line.quantity}` : ''}</Chip>}
      {line && <Chip icon={Banknote} strong>{rupees(line.quantity * line.unitPrice)}</Chip>}
      {p.itemName && <Chip icon={Package}>{p.itemName}</Chip>}
      {p.quantity && <Chip icon={Hash} strong>{p.quantity}</Chip>}
      {p.unitPrice && <Chip icon={Tag}>{rupees(p.unitPrice)}</Chip>}
      {p.amount && <Chip icon={Banknote} strong>{rupees(p.amount)}</Chip>}
      {p.category && <Chip icon={Tag}>{p.category}</Chip>}
      {p.message && <Chip icon={MessageCircle}>{p.message}</Chip>}
      {p.period && <Chip icon={TrendingUp}>{t(p.period)}</Chip>}
    </div>
  );
}

function Answer({ result }) {
  const t = useT();
  const d = result.data || {};
  if (!result.ok) return <p className="error"><CircleAlert size={18} /> {t(result.error)}</p>;
  const rows = (list, render) => <ul className="rows">{list?.length ? list.map(render) : <li className="muted">{t('empty')}</li>}</ul>;
  switch (result.intent) {
    case 'query_sales': return <><div className="bignum">{rupees(d.total)}</div><p className="muted">{t(d.period)} · {d.count} {t('bills')} · {t('received')} {rupees(d.received)}</p></>;
    case 'query_expenses': return <div className="bignum">{rupees(d.total)}</div>;
    case 'query_profit': return <><div className="bignum">{rupees(d.total)}</div><p className="muted">{t('query_sales')} {rupees(d.sales)} − {t('record_expense')} {rupees(d.expenses)}</p></>;
    case 'query_dues': return <><div className="bignum">{rupees(d.total)}</div>{d.list && rows(d.list, (r) => <li key={r.customerId}><bdi>{r.name}</bdi><b>{rupees(r.due)}</b></li>)}</>;
    case 'query_best_customer': return rows(d.list, (r, i) => <li key={i}><bdi>{['🥇', '🥈', '🥉'][i]} {r.name}</bdi><b>{rupees(r.total)}</b></li>);
    case 'query_stock': return rows(d.list, (r) => <li key={r.name}><bdi>{r.name}</bdi><b>{r.stock} · {rupees(r.unitPrice)}</b></li>);
    case 'query_customer': return <><div className="bignum">{rupees(d.due)}</div>{rows(d.invoices, (r) => <li key={r.number}><bdi>#{r.number} {t(r.status)}</bdi><b>{rupees(r.total)}</b></li>)}</>;
    default: return (
      <p className="success"><Check size={18} /> {t('done')}
        {d.invoice && <bdi>#{d.invoice.number}</bdi>}
        {d.remaining !== undefined && <span>· {t('due')} {rupees(d.remaining)}</span>}
        {d.stock !== undefined && <span>· {t('stock')} {d.stock}</span>}
      </p>
    );
  }
}

function useCountdown(until) {
  const [left, setLeft] = useState(() => Math.max(0, new Date(until) - Date.now()));
  useEffect(() => {
    const timer = setInterval(() => setLeft(Math.max(0, new Date(until) - Date.now())), 1000);
    return () => clearInterval(timer);
  }, [until]);
  return left;
}

export default function CommandCard({ command, lang, onConfirm, onCancel, onChoose, onSpeakMore, busy }) {
  const t = useT();
  const [picking, setPicking] = useState(null);
  const left = useCountdown(command.expiresAt);
  const pending = ['ready', 'needs_info', 'needs_choice'].includes(command.status);
  const status = pending && left === 0 ? 'expired' : command.status;
  const open = pending && status !== 'expired';
  const voice = typeof speechSynthesis !== 'undefined' && speechSynthesis.getVoices().find((v) => v.lang.startsWith(lang === 'skr' || lang === 'pa' ? 'ur' : lang));

  const speak = () => {
    const text = command.actions.map((a) => `${t(a.intent === 'unsupported' ? 'unsupported' : a.intent)} ${a.customer?.name || a.params?.customerName || ''} ${a.params?.amount || a.params?.items?.[0]?.unitPrice || ''}`).join('۔ ');
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  };

  return (
    <article className={`card command ${status}`} data-testid="command-card" data-status={status}>
      {command.transcript && <p className="transcript" dir="auto"><Mic size={16} /> {command.transcript}</p>}
      {status === 'unclear' && <p className="notice"><CircleAlert /> {t('unclear')}</p>}
      {status === 'unsupported' && <p className="notice"><CircleHelp /> {t('unsupported')}</p>}
      {status === 'failed' && !command.results.length && <p className="notice"><CircleAlert /> {t('failed')}</p>}

      {status !== 'unsupported' && command.actions.map((action, index) => {
        const Icon = ICONS[action.intent] || CircleHelp;
        const result = command.results?.[index];
        return (
          <section key={index} className={`action ${action.intent}`}>
            <div className="action-head">
              <span className="action-icon"><Icon size={26} /></span>
              <h3>{t(action.intent === 'unsupported' ? 'unsupported' : action.intent)}</h3>
            </div>
            <Facts action={action} onPickCustomer={open && onChoose && FOR_CUSTOMER.has(action.intent) ? () => setPicking(index) : undefined} />
            {open && action.missing?.length > 0 && (
              <div className="missing">
                <span>{t('sayMissing')}: {action.missing.map((m) => t(FIELD[m] || m)).join('، ')}</span>
                <button className="btn warn" onClick={onSpeakMore}><Mic size={18} /></button>
              </div>
            )}
            {open && action.needs === 'customer' && !action.missing?.length && (
              <div className="choose">
                <b>{t('who')}</b>
                {action.options.map((o) => (
                  <button key={o.id} className="btn ghost" data-testid="choose-customer" onClick={() => onChoose(index, { customerId: o.id })}>
                    <User size={18} /> <bdi>{o.name}</bdi> {o.phoneHint && <small dir="ltr">••{o.phoneHint}</small>}
                  </button>
                ))}
                <button className="btn ghost" data-testid="choose-new" onClick={() => onChoose(index, { create: true })}>
                  <UserPlus size={18} /> {t('addNew')}: <bdi>{action.params.customerName}</bdi>
                </button>
              </div>
            )}
            {result && <Answer result={result} />}
          </section>
        );
      })}

      {open && (
        <>
          <div className="timer"><i style={{ width: `${Math.min(100, (left / 300000) * 100)}%` }} /></div>
          <div className="confirm-row">
            <button className="btn confirm big" data-testid="confirm" disabled={status !== 'ready' || busy} onClick={onConfirm}><Check size={28} /> {t('confirm')}</button>
            <button className="btn cancel big" data-testid="cancel" disabled={busy} onClick={onCancel}><X size={28} /> {t('cancel')}</button>
          </div>
          {voice && <button className="link" onClick={speak}><Volume2 size={18} /></button>}
        </>
      )}
      {['confirmed', 'processing'].includes(status) && <p className="muted center">{t('processing')}…</p>}
      {picking !== null && open && (
        <ContactPicker
          spoken={command.actions[picking]?.spoken ?? command.actions[picking]?.params?.customerName}
          onClose={() => setPicking(null)}
          onPick={(choice) => { setPicking(null); onChoose(picking, choice); }}
        />
      )}
    </article>
  );
}
