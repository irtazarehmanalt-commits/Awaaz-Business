import { LANGUAGES } from '../lib/i18n.js';

export default function LanguagePicker({ value, onChange, customer = false }) {
  return (
    <div className="langs" role="radiogroup">
      {LANGUAGES.filter((l) => customer || !l.customerOnly).map((l) => (
        <button key={l.code} type="button" role="radio" aria-checked={value === l.code} data-testid={`lang-${l.code}`}
          className={`chip lang-${l.code} ${value === l.code ? 'on' : ''}`} onClick={() => onChange(l.code)}>
          {l.native}
        </button>
      ))}
    </div>
  );
}
