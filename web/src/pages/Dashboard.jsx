import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { TrendingUp, HandCoins, Wallet, PiggyBank, Users, Hourglass, MessageCircle, PackageX } from 'lucide-react';
import { useT, rupees } from '../lib/i18n.js';
import { api } from '../lib/api.js';
import { avatarColor, initial } from '../lib/look.js';

const weekday = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short' });

/** Sales of the last 7 days: one series, so one colour, no legend; hover or focus a bar for its numbers. */
function WeekChart({ days }) {
  const t = useT();
  const [hover, setHover] = useState(null);
  const max = Math.max(...days.map((d) => d.sales), 1);
  const shown = hover ?? days.length - 1;
  const d = days[shown];
  return (
    <section className="panel">
      <header className="panel-head"><h2>{t('last7days')}</h2><span className="muted" dir="ltr">{rupees(days.reduce((s, x) => s + x.sales, 0))}</span></header>
      <div className="readout" aria-live="polite">
        <b dir="ltr">{rupees(d.sales)}</b>
        <small><span dir="ltr">{weekday(d.day)} {d.day.slice(8)}/{d.day.slice(5, 7)}</span> · {d.bills} {t('bills')} · {t('received')} <span dir="ltr">{rupees(d.received)}</span></small>
      </div>
      <div className="bars" dir="ltr" onMouseLeave={() => setHover(null)} data-testid="week-chart">
        {days.map((x, i) => (
          <button key={x.day} className={`bar ${i === shown ? 'on' : ''}`} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
            aria-label={`${x.day}: ${rupees(x.sales)}`}>
            <span className="track"><i style={{ height: `${x.sales ? Math.max(3, (x.sales / max) * 100) : 0}%` }} /></span>
            <small>{weekday(x.day)}</small>
          </button>
        ))}
      </div>
      <table className="sr-only">
        <caption>{t('last7days')}</caption>
        <tbody>{days.map((x) => <tr key={x.day}><th>{x.day}</th><td>{x.sales}</td><td>{x.received}</td></tr>)}</tbody>
      </table>
    </section>
  );
}

function People({ title, rows, value, empty }) {
  const t = useT();
  return (
    <section className="panel">
      <header className="panel-head"><h2>{t(title)}</h2></header>
      {!rows.length && <p className="muted">{t(empty)}</p>}
      <ol className="rank">
        {rows.map((r, i) => (
          <li key={r.id || r.customerId || i}>
            <span className="avatar round sm" style={{ background: avatarColor(r.name) }}>{initial(r.name)}</span>
            <bdi className="grow">{r.name}</bdi>
            <b dir="ltr">{rupees(value(r))}</b>
          </li>
        ))}
      </ol>
    </section>
  );
}

export default function Dashboard({ version }) {
  const t = useT();
  const [d, setD] = useState(null);
  useEffect(() => { api('/dashboard').then(setD).catch(() => {}); }, [version]);
  if (!d) return <div className="kpis skeleton" />;
  const stat = (Icon, label, value, tone, to) => {
    const body = <><span className="kpi-icon"><Icon size={20} /></span><small>{t(label)}</small><b dir="ltr">{value}</b></>;
    return to ? <Link className={`kpi ${tone}`} to={to}>{body}</Link> : <div className={`kpi ${tone}`}>{body}</div>;
  };
  return (
    <div className="dashboard" data-testid="dashboard">
      <section className="hero-card">
        <small>{t('todaySales')}</small>
        <b dir="ltr" data-testid="today-sales">{rupees(d.today)}</b>
        <span>{d.todayBills} {t('bills')} · {t('received')} <bdi dir="ltr">{rupees(d.received)}</bdi></span>
      </section>
      <section className="kpis">
        {stat(HandCoins, 'pendingDues', rupees(d.due), 'warm', '/bills')}
        {stat(TrendingUp, 'monthSales', rupees(d.month), 'cool')}
        {stat(Wallet, 'monthExpenses', rupees(d.expenses), 'plain', '/money')}
        {stat(PiggyBank, 'profit', rupees(d.profit), d.profit < 0 ? 'warm' : 'good')}
      </section>
      <section className="chips-row">
        <Link to="/" className="mini"><Users size={16} /> {d.customers} {t('customers')}</Link>
        <Link to="/" className={`mini ${d.unread ? 'alert' : ''}`}><MessageCircle size={16} /> {d.unread} {t('unreadMsgs')}</Link>
        <Link to="/bills" className={`mini ${d.waiting ? 'alert' : ''}`}><Hourglass size={16} /> {d.waiting} {t('acceptance_pending')}</Link>
        <Link to="/stock" className={`mini ${d.lowStock ? 'alert' : ''}`}><PackageX size={16} /> {d.lowStock} {t('lowStock')}</Link>
      </section>
      <WeekChart days={d.days} />
      <div className="two-panels">
        <People title="topCustomers" rows={d.top} value={(r) => r.total} empty="empty" />
        <People title="whoOwes" rows={d.debtors} value={(r) => r.due} empty="empty" />
      </div>
    </div>
  );
}
