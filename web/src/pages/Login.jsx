import { useState } from 'react';
import { ArrowRight, Delete, MessageSquareText, ShieldCheck, Lock } from 'lucide-react';
import { useT } from '../lib/i18n.js';
import { api, getRole, setSession } from '../lib/api.js';
import LanguagePicker from '../components/LanguagePicker.jsx';

function Keypad({ onDigit, onErase }) {
  return (
    <div className="keypad" dir="ltr">
      {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => <button type="button" key={d} onClick={() => onDigit(String(d))}>{d}</button>)}
      <span />
      <button type="button" onClick={() => onDigit('0')}>0</button>
      <button type="button" className="erase" aria-label="delete" onClick={onErase}><Delete /></button>
    </div>
  );
}

export default function Login({ lang, setLang, onSignedIn }) {
  const t = useT();
  // Everyone signs in the same way with their number; only the platform admin uses a separate address (?as=admin).
  const [role] = useState(getRole() === 'admin' ? 'admin' : 'owner');
  const [step, setStep] = useState('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const value = step === 'phone' ? phone : code;
  const setValue = step === 'phone' ? setPhone : setCode;
  const max = step === 'phone' ? 11 : 6;
  const edit = (next) => { setError(''); setValue(next.replace(/\D/g, '').slice(0, max)); };

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (step === 'phone') {
        await api('/auth/otp/request', { method: 'POST', body: { phone, role } });
        setStep('code');
        setCode('');
      } else {
        const session = await api('/auth/otp/verify', { method: 'POST', body: { phone, role, code } });
        setSession(session.accessToken, session.role);
        await onSignedIn();
      }
    } catch (err) {
      setError(t(err.status === 429 ? 'wait' : err.code === 'invalid_code' ? 'badCode' : err.code === 'invalid_phone' ? 'phone' : err.code === 'not_admin' ? 'notAdmin' : 'error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      <section className="hero">
        <img src="/logo.svg" alt="" className="hero-logo" />
        <h1>{t('app')}</h1>
        <p>{t('tagline')}</p>
        <div className="wave" aria-hidden="true">{Array.from({ length: 24 }, (_, i) => <i key={i} style={{ animationDelay: `${(i % 8) * 0.12}s` }} />)}</div>
      </section>

      <form className="card auth-card" onSubmit={submit}>
        <LanguagePicker value={lang} onChange={setLang} />
        <header className="auth-head">
          <img src="/logo.svg" alt="" />
          <div>
            <h2>{t(step === 'phone' ? 'welcome' : 'enterCode')}</h2>
            <p className="muted">{step === 'phone' ? t('loginHint') : <>{t('codeSentTo')} <bdi dir="ltr">{phone}</bdi></>}</p>
          </div>
        </header>
        {step === 'phone' && role === 'admin' && <p className="admin-badge"><ShieldCheck size={20} /> {t('admin')}</p>}
        {step !== 'phone' && (
          <button type="button" className="link" onClick={() => { setStep('phone'); setError(''); }}><ArrowRight size={18} /> {t('back')}</button>
        )}

        <label className="field-label" htmlFor="digits">
          {step === 'phone' ? <><MessageSquareText size={18} /> {t('phone')}</> : <><ShieldCheck size={18} /> {t('code')}</>}
        </label>
        <input id="digits" data-testid={step} className={`digits ${step}`} dir="ltr" inputMode="numeric" autoComplete={step === 'code' ? 'one-time-code' : 'tel'}
          placeholder={step === 'phone' ? '03XX XXXXXXX' : '••••••'} value={value} onChange={(e) => edit(e.target.value)} />
        <Keypad onDigit={(d) => edit(value + d)} onErase={() => edit(value.slice(0, -1))} />
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primary big" data-testid="submit" disabled={busy || value.length < (step === 'phone' ? 11 : 6)}>
          {step === 'phone' ? t('sendCode') : t('verify')}
        </button>
        <p className="safe-note"><Lock size={14} /> {t('safeNote')}</p>
      </form>
    </main>
  );
}
