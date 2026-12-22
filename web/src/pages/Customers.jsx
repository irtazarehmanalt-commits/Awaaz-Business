import { useEffect, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { UserPlus } from 'lucide-react';
import { useT, rupees } from '../lib/i18n.js';
import { api } from '../lib/api.js';
import { unreadIn } from './Customer.jsx';
import { avatarColor, initial, when } from '../lib/look.js';

/** Add or edit a customer. */
export function CustomerForm({ customer, onSaved, onCancel }) {
  const t = useT();
  const [form, setForm] = useState({ name: customer?.name || '', phone: customer?.phone?.replace('+92', '0') || '', email: customer?.email || '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const field = (key, label, props) => (
    <label>
      <span className="field-label">{t(label)}</span>
      <input data-testid={`customer-${key}`} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} {...props} />
    </label>
  );

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      onSaved(await api(customer ? `/customers/${customer.id}` : '/customers', { method: customer ? 'PUT' : 'POST', body: form }));
    } catch (err) {
      setError(t(['name_required', 'invalid_phone', 'invalid_email', 'phone_in_use'].includes(err.code) ? err.code : 'error'));
      setBusy(false);
    }
  }

  return (
    <form className="card stack" onSubmit={save} noValidate>
      <h2>{t(customer ? 'editCustomer' : 'newCustomer')}</h2>
      {field('name', 'contactName', { autoFocus: true, dir: 'auto', maxLength: 80 })}
      {field('phone', 'phone', { type: 'tel', dir: 'ltr', placeholder: '03XX-XXXXXXX' })}
      {field('email', 'email', { type: 'email', dir: 'ltr', maxLength: 120 })}
      {error && <p className="error banner" role="alert">{error}</p>}
      <div className="confirm-row">
        <button className="btn confirm big" data-testid="customer-save" disabled={busy}>{t('save')}</button>
        <button type="button" className="btn cancel big" onClick={onCancel}>{t('cancel')}</button>
      </div>
    </form>
  );
}

/** "My customers" and "Shops" (the shops that saved my number) share one top switch. */
export function ChatSwitch({ shops }) {
  const t = useT();
  const unread = shops?.filter((f) => !f.inContacts).reduce((s, f) => s + unreadIn(f), 0) || 0;
  return (
    <nav className="switch">
      <NavLink to="/" end data-testid="switch-customers">{t('myCustomers')}</NavLink>
      <NavLink to="/shops" data-testid="switch-shops">{t('shops')}{unread > 0 && <span className="badge alert">{unread}</span>}</NavLink>
    </nav>
  );
}

export default function Customers({ version, shops }) {
  const t = useT();
  const navigate = useNavigate();
  const [rows, setRows] = useState(null);
  const [adding, setAdding] = useState(false);
  useEffect(() => { api('/customers').then(setRows).catch(() => setRows([])); }, [version]);

  if (adding) return <CustomerForm onSaved={(c) => { setAdding(false); navigate(`/chat/${c.id}`); }} onCancel={() => setAdding(false)} />;
  return (
    <>
      <ChatSwitch shops={shops} />
      <button className="btn primary big add-customer" data-testid="add-customer" onClick={() => setAdding(true)}><UserPlus size={26} /> {t('newCustomer')}</button>
      {rows && !rows.length && <p className="muted center pad">{t('empty')}</p>}
      <div className="list">
        {rows?.map((c) => (
          <NavLink className="card person" key={c.id} to={`/chat/${c.id}`} data-testid="customer">
            <div className="avatar round" style={{ background: avatarColor(c.name) }}>{initial(c.name)}</div>
            <div className="grow"><bdi><b>{c.name}</b></bdi><small className="preview-line" dir="auto">{c.preview || c.phone.replace('+92', '0')}</small></div>
            {c.unread > 0 && <span className="badge alert" data-testid="unread">{c.unread}</span>}
            <div className="end"><small dir="ltr" className={c.unread ? 'fresh' : ''}>{when(c.lastAt)}</small>{c.due > 0 && <b className="owed" dir="ltr">{rupees(c.due)}</b>}</div>
          </NavLink>
        ))}
      </div>
    </>
  );
}
