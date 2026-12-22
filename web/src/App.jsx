import { useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { LangContext } from './lib/i18n.js';
import { api, getRole, logout, onSessionExpired, refresh } from './lib/api.js';
import Login from './pages/Login.jsx';
import Onboarding from './pages/Onboarding.jsx';
import Owner from './pages/Owner.jsx';
import Customer from './pages/Customer.jsx';
import Admin from './pages/Admin.jsx';

export default function App() {
  const [lang, setLangState] = useState(localStorage.getItem('lang') || 'ur');
  const [state, setState] = useState({ loading: true, role: null, business: null });
  const navigate = useNavigate();
  const location = useLocation();

  const setLang = (code) => { localStorage.setItem('lang', code); setLangState(code); };

  async function load() {
    const role = getRole();
    if (role !== 'owner') return setState({ loading: false, role, business: null });
    const business = await api('/business');
    if (business.onboarded) setLang(business.language);
    setState({ loading: false, role, business });
  }

  useEffect(() => {
    onSessionExpired(() => { setState({ loading: false, role: null, business: null }); navigate('/login'); });
    (async () => {
      if (await refresh()) await load().catch(() => setState({ loading: false, role: null }));
      else setState({ loading: false, role: null });
    })();
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'en' ? 'ltr' : 'rtl';
  }, [lang]);

  const signedIn = async () => { await load(); navigate('/'); };
  const signOut = async () => { await logout(); setState({ loading: false, role: null, business: null }); navigate('/login'); };

  if (state.loading) return <div className="splash"><img src="/logo.svg" alt="" /></div>;

  let home;
  if (!state.role) home = <Navigate to="/login" replace />;
  else if (state.role === 'admin') home = <Admin onLogout={signOut} />;
  else if (state.role === 'customer') home = <Customer lang={lang} setLang={setLang} onLogout={signOut} />;
  else if (!state.business?.onboarded) home = <Onboarding business={state.business} lang={lang} setLang={setLang} onDone={signedIn} />;
  else home = <Owner business={state.business} reload={load} lang={lang} setLang={setLang} onLogout={signOut} />;

  return (
    <LangContext.Provider value={lang}>
      <Routes key={location.pathname === '/login' ? 'login' : 'app'}>
        <Route path="/login" element={state.role ? <Navigate to="/" replace /> : <Login lang={lang} setLang={setLang} onSignedIn={signedIn} />} />
        <Route path="/*" element={home} />
      </Routes>
    </LangContext.Provider>
  );
}
