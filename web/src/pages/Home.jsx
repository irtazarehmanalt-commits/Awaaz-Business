import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, Square, TrendingUp, HandCoins, Clock, Loader2, FlaskConical, Send, Ear, Brain, CheckCheck, ShieldQuestion, ChevronDown } from 'lucide-react';
import { useT, rupees, clock } from '../lib/i18n.js';
import { api } from '../lib/api.js';
import { startRecording } from '../lib/recorder.js';
import CommandCard, { ICONS } from '../components/CommandCard.jsx';

const STEPS = [['listening', Ear], ['understanding', Brain], ['ready', ShieldQuestion], ['done', CheckCheck]];
const OPEN = ['processing', 'ready', 'needs_info', 'needs_choice', 'confirmed'];

function stageOf(recording, command) {
  if (recording) return 0;
  if (!command) return -1;
  if (command.status === 'processing') return 1;
  if (['ready', 'needs_info', 'needs_choice', 'confirmed'].includes(command.status)) return 2;
  return command.status === 'done' ? 3 : -1;
}

export default function Home({ lang, version }) {
  const t = useT();
  const [summary, setSummary] = useState(null);
  const [history, setHistory] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [recording, setRecording] = useState(false);
  const [level, setLevel] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [config, setConfig] = useState({ mock: false, maxAudioSeconds: 30 });
  const [samples, setSamples] = useState([]);
  const [testText, setTestText] = useState('');
  const [expanded, setExpanded] = useState(null);
  const stop = useRef(null);
  const followUp = useRef(null);
  const card = useRef(null);

  const load = useCallback(async () => {
    const [s, h] = await Promise.all([api('/summary'), api('/commands')]);
    setSummary(s);
    setHistory(h);
    setActiveId((id) => id || h.find((c) => OPEN.includes(c.status) && new Date(c.expiresAt || Date.now() + 1000) > Date.now())?.id || null);
  }, []);

  useEffect(() => { load().catch(() => setError(t('error'))); }, [load, version]);
  useEffect(() => {
    fetch('/api/config').then((r) => r.json()).then((c) => {
      setConfig(c);
      if (c.mock) api('/samples').then(setSamples).catch(() => {});
    });
  }, []);

  const active = history.find((c) => c.id === activeId);
  // Polling is only a backup for a missed socket message.
  useEffect(() => {
    if (!active || !['processing', 'confirmed'].includes(active.status)) return undefined;
    const timer = setInterval(() => load().catch(() => {}), 2000);
    return () => clearInterval(timer);
  }, [active?.status, load]);

  const fail = (err) => setError(t(err.code === 'voice_unavailable' ? 'voiceDown' : err.code === 'expired' ? 'expired' : err.status === 429 ? 'wait' : 'error'));

  async function send(path, options) {
    setBusy(true);
    setError('');
    try {
      const command = await api(path, options);
      followUp.current = null;
      setActiveId(command.id);
      await load();
      setTimeout(() => card.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 100);
    } catch (err) {
      fail(err);
      await load().catch(() => {});
    } finally {
      setBusy(false);
    }
  }

  // A sentence spoken while a request is waiting is treated as a correction or the missing detail.
  const waiting = () => followUp.current || (active && ['ready', 'needs_info', 'needs_choice'].includes(active.status) ? active.id : undefined);

  async function toggle() {
    if (recording) return stop.current?.();
    setError('');
    const previous = waiting();
    try {
      stop.current = await startRecording(config.maxAudioSeconds, (blob) => {
        setRecording(false);
        setLevel(0);
        const form = new FormData();
        if (previous) form.append('followUpOf', previous);
        form.append('audio', blob, 'command');
        send('/commands', { method: 'POST', form });
      }, setLevel);
      setRecording(true);
    } catch {
      setError(t('micDenied'));
    }
  }

  const sendSample = (sampleId) => {
    const form = new FormData();
    if (waiting()) form.append('followUpOf', waiting());
    form.append('sampleId', sampleId);
    send('/commands', { method: 'POST', form });
  };

  const sendText = (e) => {
    e.preventDefault();
    send('/commands/text', { method: 'POST', body: { text: testText, followUpOf: waiting() } });
    setTestText('');
  };

  const cancel = async () => {
    await api(`/commands/${active.id}/cancel`, { method: 'POST' }).catch(fail);
    await load();
  };

  const stage = stageOf(recording, active);

  return (
    <>

      <section className="mic-zone">
        <button className={`mic ${recording ? 'live' : ''}`} data-testid="mic" onClick={toggle} disabled={busy} style={{ '--level': level }} aria-label={t('tapToSpeak')}>
          {busy ? <Loader2 className="spin" size={64} /> : recording ? <Square size={56} /> : <Mic size={72} />}
        </button>
        <p>{recording ? t('listening') : busy || active?.status === 'processing' ? t('understanding') : t('tapToSpeak')}</p>
        <ol className="steps">
          {STEPS.map(([key, Icon], i) => <li key={key} className={i === stage ? 'now' : i < stage ? 'past' : ''}><Icon size={18} /><span>{t(key)}</span></li>)}
        </ol>
      </section>

      {error && <p className="error banner" role="alert">{error}</p>}

      {config.mock && (
        <details className="card test-panel" data-testid="test-panel">
          <summary><FlaskConical size={18} /> {t('testMode')}</summary>
          <div className="samples">
            {samples.map((s) => <button key={s.id} data-testid={`sample-${s.id}`} className="chip" dir="rtl" onClick={() => sendSample(s.id)}>{s.transcript}</button>)}
          </div>
          <form className="with-mic" dir="ltr" onSubmit={sendText}>
            <input data-testid="test-text" value={testText} onChange={(e) => setTestText(e.target.value)} placeholder="English text injection (testing only)" />
            <button className="mini-mic" data-testid="test-send" disabled={!testText.trim()} aria-label="send"><Send /></button>
          </form>
        </details>
      )}

      <div ref={card}>
        {active && active.status !== 'processing' && (
          <CommandCard key={active.id} command={active} lang={lang} busy={busy}
            onConfirm={() => send(`/commands/${active.id}/confirm`, { method: 'POST' })}
            onCancel={cancel}
            onChoose={(actionIndex, choice) => send(`/commands/${active.id}/choose`, { method: 'POST', body: { actionIndex, ...choice } })}
            onSpeakMore={() => { followUp.current = active.id; toggle(); }} />
        )}
      </div>

      <section className="history">
        <h2>{t('history')}</h2>
        {!history.length && <p className="muted center">{t('empty')}</p>}
        <ul>
          {history.filter((c) => c.id !== activeId).slice(0, 12).map((c) => {
            const first = c.actions.find((a) => a.intent !== 'unsupported');
            const Icon = ICONS[first?.intent || 'unsupported'];
            const label = c.status === 'needs_info' || c.status === 'needs_choice' ? 'waiting' : c.status === 'confirmed' ? 'processing' : c.status;
            return (
              <li key={c.id}>
                <button onClick={() => setExpanded(expanded === c.id ? null : c.id)}>
                  <span className="action-icon small"><Icon size={20} /></span>
                  <span className="grow"><b>{t(first?.intent || (c.status === 'processing' ? 'understanding' : c.status === 'unclear' ? 'unclear' : 'unsupported'))}</b><small dir="auto">{c.transcript}</small></span>
                  <span className={`status ${c.status}`}>{t(label)}</span>
                  <small dir="ltr">{clock(c.createdAt)}</small>
                  <ChevronDown size={16} />
                </button>
                {expanded === c.id && <CommandCard command={{ ...c, status: OPEN.includes(c.status) ? 'expired' : c.status }} lang={lang} />}
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}
