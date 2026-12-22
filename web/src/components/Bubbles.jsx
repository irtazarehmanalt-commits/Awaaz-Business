import { Check, CheckCheck, Send } from 'lucide-react';
import { useT, rupees, day, clock } from '../lib/i18n.js';

// Chat bubbles shared by the business and the customer. `mine` puts a bubble on the reader's own side.
const side = (mine) => `bubble ${mine ? 'out' : 'in'}`;
export const Time = ({ at }) => <small dir="ltr">{day(at)} {clock(at)}</small>;

export function TextBubble({ message, mine }) {
  return (
    <article className={side(mine)} data-testid="message">
      <p dir="auto">{message.text}</p>
      <div className="meta">
        <Time at={message.date} />
        {mine && (message.readAt ? <CheckCheck size={16} className="seen" data-testid="seen" /> : <Check size={16} />)}
      </div>
    </article>
  );
}

export function InvoiceBubble({ invoice: i, mine, testId, children }) {
  const t = useT();
  return (
    <article className={side(mine)} data-testid={testId}>
      <header><b>{t('invoice')} <span dir="ltr">#{i.number}</span></b><span className={`status ${i.status}`}>{t(i.status)}</span></header>
      {i.items.map((l, n) => <div className="line" key={n}><bdi>{l.name}{l.quantity > 1 ? ` × ${l.quantity}` : ''}</bdi><span>{rupees(l.quantity * l.unitPrice)}</span></div>)}
      {i.discount > 0 && <div className="line"><span>{t('discount')}</span><span>− {rupees(i.discount)}</span></div>}
      <footer><span>{t('total')} <b>{rupees(i.total - i.discount)}</b></span><Time at={i.date} /></footer>
      {i.acceptance && <p className={`acceptance ${i.acceptance}`} data-testid="acceptance">{t(`acceptance_${i.acceptance}`)}</p>}
      {children}
    </article>
  );
}

export function PaymentBubble({ payment, mine }) {
  const t = useT();
  return (
    <article className={side(mine)}>
      <header><b>{t('payment')}</b><b>{rupees(payment.amount)}</b></header>
      <Time at={payment.date} />
    </article>
  );
}

export function MessageBox({ value, onChange, onSend, disabled }) {
  const t = useT();
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (value.trim()) onSend(); }}>
      <input data-testid="message-input" dir="auto" maxLength={1000} value={value} onChange={(e) => onChange(e.target.value)} placeholder={t('typeMessage')} disabled={disabled} />
      <button className="icon-btn" data-testid="message-send" disabled={disabled || !value.trim()} aria-label="send"><Send size={18} /></button>
    </form>
  );
}

/** Accept / reject, shown to whoever received the bill while it is still waiting. */
export function AnswerRow({ invoice, onAnswer }) {
  const t = useT();
  if (invoice.acceptance !== 'pending' || invoice.status === 'cancelled') return null;
  return (
    <div className="send-row">
      <button className="accept" data-testid="accept-bill" onClick={() => onAnswer(invoice.id, 'accept')}>✓ {t('accept')}</button>
      <button className="reject" data-testid="reject-bill" onClick={() => onAnswer(invoice.id, 'reject')}>✕ {t('reject')}</button>
    </div>
  );
}
