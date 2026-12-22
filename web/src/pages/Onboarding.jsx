import { useT } from '../lib/i18n.js';
import ProfileForm from './ProfileForm.jsx';

export default function Onboarding({ business, lang, setLang, onDone }) {
  const t = useT();
  return (
    <main className="page narrow">
      <header className="onboard-head">
        <img src="/logo.svg" alt="" />
        <h1>{t('createProfile')}</h1>
      </header>
      <ProfileForm business={business} lang={lang === 'en' ? 'ur' : lang} setLang={setLang} onSaved={onDone} />
    </main>
  );
}
