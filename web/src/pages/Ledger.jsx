import { useEffect, useState } from 'react';
import { useT, rupees, day } from '../lib/i18n.js';
import { api } from '../lib/api.js';
import { AnswerRow } from '../components/Bubbles.jsx';
import { CheckCircle2, AlertTriangle, XCircle } from 'lucide-react';

function useList(path, version) {
  const [rows, setRows] = useState(null);
  useEffect(() => { api(path).then(setRows).catch(() => setRows([])); }, [path, version]);
  return rows;
}

function Empty() {
  const t = useT();
  return <p className="muted center pad">{t('empty')}</p>;
}

function BillCard({ i, who, testId, children }) {
  const t = useT();
  return (
    <article className="card bill" data-testid={testId}>
      <header><b dir="ltr">#{i.number}</b><bdi className="grow">{who}</bdi><span className={`status ${i.status}`}>{t(i.status)}</span></header>
      {i.items.map((l, n) => <div className="line" key={n}><bdi>{l.name}{l.quantity > 1 ? ` × ${l.quantity}` : ''}</bdi><span>{rupees(l.quantity * l.unitPrice)}</span></div>)}
      {i.discount > 0 && <div className="line"><span>{t('discount')}</span><span>− {rupees(i.discount)}</span></div>}
      <footer><small dir="ltr">{day(i.date)}</small><span>{t('total')} <b>{rupees(i.total - i.discount)}</b></span><span>{t('due')} <b>{rupees(i.balance)}</b></span></footer>
      {i.acceptance && <p className={`acceptance ${i.acceptance}`} data-testid="acceptance">{t(`acceptance_${i.acceptance}`)}</p>}
      {children}
    </article>
  );
}

export function Bills({ version }) {
  const t = useT();
  const rows = useList('/invoices', version);
  const shops = useList('/inbox/feed', version); // bills that other shops sent to this owner's number
  const received = shops?.flatMap((f) => f.invoices.map((i) => ({ ...i, shop: f.business.name, businessId: f.business.id }))) || [];
  const [error, setError] = useState('');
  const [, refresh] = useState(0);
  async function answer(i, response) {
    setError('');
    try {
      await api(`/inbox/invoices/${i.id}/${response}`, { method: 'POST', body: { businessId: i.businessId } });
      refresh((n) => n + 1);
      i.acceptance = response === 'accept' ? 'accepted' : 'rejected';
    } catch { setError(t('error')); }
  }
  if (rows && !rows.length && shops && !received.length) return <Empty />;
  return (
    <div className="list">
      {error && <p className="error banner" role="alert">{error}</p>}
      {received.length > 0 && <h2>{t('sentBills')}</h2>}
      {rows?.map((i) => <BillCard key={i.id} i={i} who={i.customer} testId="invoice" />)}
      {received.length > 0 && <h2>{t('receivedBills')}</h2>}
      {received.map((i) => (
        <BillCard key={i.id} i={i} who={i.shop} testId="received-invoice">
          <AnswerRow invoice={i} onAnswer={(_, response) => answer(i, response)} />
        </BillCard>
      ))}
    </div>
  );
}

const LOW = 5;
const stateOf = (i) => (i.stock <= 0 ? 'out' : i.stock <= LOW ? 'low' : 'ok');
const STATE_ICON = { ok: CheckCircle2, low: AlertTriangle, out: XCircle };

export function Stock({ version }) {
  const t = useT();
  const rows = useList('/items', version);
  const [q, setQ] = useState('');
  if (rows && !rows.length) return <Empty />;
  const all = rows || [];
  const shown = all.filter((i) => i.name.toLowerCase().includes(q.trim().toLowerCase()));
  const worth = all.reduce((sum, i) => sum + i.stock * (i.unitPrice || 0), 0);
  const low = all.filter((i) => stateOf(i) !== 'ok').length;
  const units = all.reduce((sum, i) => sum + i.stock, 0);
  return (
    <div className="stock-page">
      <div className="stock-sum">
        <div className="card"><small>{t('stockItems')}</small><b>{all.length}</b></div>
        <div className="card"><small>{t('stockUnits')}</small><b>{units}</b></div>
        <div className="card"><small>{t('stockWorth')}</small><b>{rupees(worth)}</b></div>
        <div className={`card ${low ? 'warn' : ''}`}><small>{t('lowStock')}</small><b>{low}</b></div>
      </div>
      <div className="panel">
        <input className="stock-search" dir="auto" placeholder={t('stockSearch')} value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="table-wrap">
          <table className="table stock-table" data-testid="stock-table">
            <thead>
              <tr><th>#</th><th>{t('stockItem')}</th><th className="num">{t('quantity')}</th><th className="num">{t('price')}</th><th className="num">{t('stockValue')}</th><th>{t('stockState')}</th></tr>
            </thead>
            <tbody>
              {shown.map((i, n) => {
                const state = stateOf(i), Icon = STATE_ICON[state];
                return (
                  <tr key={i.name} className={state}>
                    <td className="muted">{n + 1}</td>
                    <td><bdi>{i.name}</bdi></td>
                    <td className="num"><b>{i.stock}</b></td>
                    <td className="num">{i.unitPrice ? rupees(i.unitPrice) : <span className="muted">—</span>}</td>
                    <td className="num">{i.unitPrice ? rupees(i.stock * i.unitPrice) : <span className="muted">—</span>}</td>
                    <td><span className={`state ${state}`}><Icon size={14} /> {t(`stock_${state}`)}</span></td>
                  </tr>
                );
              })}
              {!shown.length && <tr><td colSpan={6} className="muted center pad">{t('empty')}</td></tr>}
            </tbody>
            {shown.length > 1 && (
              <tfoot>
                <tr><td /><td><b>{t('total')}</b></td><td className="num"><b>{shown.reduce((s, i) => s + i.stock, 0)}</b></td><td />
                  <td className="num"><b>{rupees(shown.reduce((s, i) => s + i.stock * (i.unitPrice || 0), 0))}</b></td><td /></tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
      <p className="muted stock-hint">{t('stockHint')}</p>
    </div>
  );
}

export function Money({ version }) {
  const t = useT();
  const payments = useList('/payments', version);
  const expenses = useList('/expenses', version);
  return (
    <div className="list">
      <h2>{t('payments')}</h2>
      {payments && !payments.length && <Empty />}
      {payments?.map((p, n) => <div className="card money in" key={n}><bdi className="grow">{p.customer}</bdi><small dir="ltr">{day(p.date)}</small><b>+ {rupees(p.amount)}</b></div>)}
      <h2>{t('record_expense')}</h2>
      {expenses && !expenses.length && <Empty />}
      {expenses?.map((p, n) => <div className="card money out" key={n}><bdi className="grow">{p.category}</bdi><small dir="ltr">{day(p.date)}</small><b>− {rupees(p.amount)}</b></div>)}
    </div>
  );
}
