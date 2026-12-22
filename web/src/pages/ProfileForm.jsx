import { useRef, useState } from 'react';
import { Store, Scissors, Boxes, Wrench, Sparkles, Mic, Square, Check, MapPin, UserRound, Phone } from 'lucide-react';
import { useT } from '../lib/i18n.js';
import { api } from '../lib/api.js';
import { startRecording } from '../lib/recorder.js';
import LanguagePicker from '../components/LanguagePicker.jsx';

export const TYPES = { shop: Store, tailor: Scissors, wholesale: Boxes, workshop: Wrench, other: Sparkles };
const COLORS = ['#0f9d77', '#2563eb', '#7c3aed', '#db2777', '#ea580c', '#b45309', '#0e7490', '#334155'];

export function Avatar({ business, size = 56 }) {
  const Icon = TYPES[business.type] || Store;
  const initial = business.name?.trim().charAt(0);
  return (
    <div className="avatar" style={{ width: size, height: size, background: business.color, fontSize: size * 0.42 }}>
      {initial || <Icon size={size * 0.5} />}
    </div>
  );
}

const localPhone = (p = '') => p.replace(/^\+92/, '0');

/** Business profile: typed by the owner, with a microphone as an alternative for the name. */
export default function ProfileForm({ business, lang, setLang, onSaved }) {
  const t = useT();
  const [form, setForm] = useState({
    name: business?.name || '', ownerName: business?.ownerName || '', city: business?.city || '',
    type: business?.type || 'shop', color: business?.color || COLORS[0],
  });
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const stop = useRef(null);
  const set = (key) => (v) => { setSaved(false); setError(''); setForm((f) => ({ ...f, [key]: v })); };

  async function speakName() {
    if (recording) return stop.current?.();
    try {
      stop.current = await startRecording(8, async (blob) => {
        setRecording(false);
        const data = new FormData();
        data.append('language', lang);
        data.append('audio', blob, 'name');
        try {
          const { text } = await api('/business/speech', { method: 'POST', form: data });
          if (text) set('name')(text);
          else setError(t('unclear'));
        } catch (err) { setError(t(err.code === 'voice_unavailable' ? 'voiceDown' : 'error')); }
      });
      setRecording(true);
    } catch { setError(t('micDenied')); }
  }

  async function save(e) {
    e.preventDefault();
    try {
      await api('/business', { method: 'PUT', body: { ...form, language: lang } });
      setSaved(true);
      await onSaved();
    } catch { setError(t('error')); }
  }

  const TypeIcon = TYPES[form.type];
  return (
    <form className="profile" onSubmit={save}>
      <div className="preview" style={{ '--brand': form.color }}>
        <Avatar business={form} size={84} />
        <h2 dir="auto">{form.name || t('businessName')}</h2>
        <p dir="auto">{[form.ownerName, form.city].filter(Boolean).join(' · ') || '—'}</p>
        {business.phone && <p className="my-phone" dir="ltr"><Phone size={15} /> {localPhone(business.phone)}</p>}
        <span className="badge"><TypeIcon size={15} /> {t(form.type)}</span>
      </div>

      <div className="card stack">
        <label className="field-label">{t('chooseLanguage')}</label>
        <LanguagePicker value={lang} onChange={setLang} />

        <label className="field-label" htmlFor="my-phone"><Phone size={18} /> {t('phone')}</label>
        <input id="my-phone" data-testid="my-phone" dir="ltr" readOnly value={localPhone(business.phone)} className="readonly" title={t('phoneFixed')} />
        <small className="muted">{t('phoneFixed')}</small>

        <label className="field-label" htmlFor="name"><Store size={18} /> {t('businessName')}</label>
        <div className="with-mic">
          <input id="name" data-testid="business-name" dir="auto" maxLength={80} value={form.name} onChange={(e) => set('name')(e.target.value)} autoFocus />
          <button type="button" className={`mini-mic ${recording ? 'live' : ''}`} onClick={speakName} aria-label="speak">{recording ? <Square /> : <Mic />}</button>
        </div>

        <div className="two">
          <div>
            <label className="field-label" htmlFor="owner"><UserRound size={18} /> {t('ownerName')}</label>
            <input id="owner" dir="auto" maxLength={60} value={form.ownerName} onChange={(e) => set('ownerName')(e.target.value)} />
          </div>
          <div>
            <label className="field-label" htmlFor="city"><MapPin size={18} /> {t('city')}</label>
            <input id="city" dir="auto" maxLength={60} value={form.city} onChange={(e) => set('city')(e.target.value)} />
          </div>
        </div>

        <label className="field-label">{t('businessType')}</label>
        <div className="types">
          {Object.entries(TYPES).map(([key, Icon]) => (
            <button type="button" key={key} className={`type ${form.type === key ? 'on' : ''}`} onClick={() => set('type')(key)}>
              <Icon size={26} /><span>{t(key)}</span>
            </button>
          ))}
        </div>

        <label className="field-label">{t('color')}</label>
        <div className="swatches">
          {COLORS.map((c) => (
            <button type="button" key={c} aria-label={c} style={{ background: c }} className={form.color === c ? 'on' : ''} onClick={() => set('color')(c)}>
              {form.color === c && <Check size={18} />}
            </button>
          ))}
        </div>

        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primary big" data-testid="save-profile" disabled={!form.name.trim()}>
          <Check /> {saved ? t('done') : t('save')}
        </button>
      </div>
    </form>
  );
}
