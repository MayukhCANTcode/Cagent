import { useEffect, useRef, useState } from 'react';
import { MicIcon, StopIcon, SparkIcon } from './Icons';
import { useSpeechRecognition, useDictationDetector } from '../lib/useVoice';

const EXAMPLES = [
  'My DBMS assignment is due this Friday',
  'Placement interview tomorrow at 10 am',
  'Three exams next week — DBMS Monday, OS Wednesday, CN Friday',
  'What are my priorities for today?',
  'I finished the mini project report',
];

export default function VoiceConsole({ onSubmit, busy, degraded }) {
  const [text, setText] = useState('');
  const textareaRef = useRef(null);
  const dictation = useDictationDetector();

  const speech = useSpeechRecognition({
    onFinal: (transcript) => {
      setText((current) => (current ? `${current.trim()} ${transcript}` : transcript));
      textareaRef.current?.focus();
    },
  });

  // Keep focus in the composer: Wispr Flow dictates into the focused field, so
  // focus is the integration point.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === '/' && document.activeElement !== textareaRef.current) {
        e.preventDefault();
        textareaRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const submit = () => {
    const value = `${text} ${speech.interim}`.trim();
    if (!value || busy) return;
    if (speech.listening) speech.stop();
    onSubmit(value);
    setText('');
    dictation.reset();
  };

  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  const live = speech.listening;

  return (
    <section className="panel relative overflow-hidden p-5 sm:p-6">
      <div
        className={`pointer-events-none absolute inset-x-0 top-0 h-px transition-opacity ${
          live ? 'bg-signal-400 opacity-100' : 'opacity-0'
        }`}
      />

      <div className="flex items-start gap-4 sm:gap-5">
        <MicButton live={live} onClick={live ? speech.stop : speech.start} supported={speech.supported} />

        <div className="min-w-0 flex-1">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="meta">{live ? 'Listening' : 'Say it, or dictate into the box'}</span>
            {dictation.source === 'dictation' && !live && (
              <span className="chip border-violet-400/40 bg-violet-500/10 text-violet-400">
                Wispr Flow dictation
              </span>
            )}
            {degraded && (
              <span className="chip border-ember-500/40 bg-ember-500/10 text-ember-400">
                Offline parser
              </span>
            )}
          </div>

          <textarea
            ref={textareaRef}
            value={live && speech.interim ? `${text}${text ? ' ' : ''}${speech.interim}` : text}
            onChange={(e) => {
              setText(e.target.value);
              dictation.onChange(e.target.value);
            }}
            onPaste={dictation.onPaste}
            onKeyDown={onKeyDown}
            rows={2}
            autoFocus
            spellCheck={false}
            placeholder="“My DBMS assignment is due this Friday”"
            className="w-full resize-none bg-transparent font-display text-2xl leading-snug text-ink-200
                       placeholder:text-ink-600 focus:outline-none sm:text-3xl"
          />

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {live ? <Waveform /> : <span className="meta">Enter to send · / to focus</span>}
            </div>
            <button
              type="button"
              className="btn-primary"
              onClick={submit}
              disabled={busy || !(text.trim() || speech.interim.trim())}
            >
              <SparkIcon size={16} />
              {busy ? 'Thinking…' : 'Interpret'}
            </button>
          </div>

          {speech.error && <p className="mt-2 text-sm text-ember-400">{speech.error}</p>}
          {!speech.supported && (
            <p className="mt-2 text-xs text-ink-400">
              This browser has no built-in speech input. Use Wispr Flow (or any dictation tool) —
              it types straight into the box above.
            </p>
          )}
        </div>
      </div>

      <div className="mt-5 flex flex-wrap gap-2 border-t border-ink-800 pt-4">
        {EXAMPLES.map((example) => (
          <button
            key={example}
            type="button"
            onClick={() => {
              setText(example);
              textareaRef.current?.focus();
            }}
            className="rounded-full border border-ink-700 px-3 py-1 text-xs text-ink-300
                       transition-colors hover:border-signal-500 hover:text-signal-300"
          >
            {example}
          </button>
        ))}
      </div>
    </section>
  );
}

function MicButton({ live, onClick, supported }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!supported}
      aria-pressed={live}
      aria-label={live ? 'Stop listening' : 'Start listening'}
      className={`relative grid size-14 shrink-0 place-items-center rounded-full transition-colors sm:size-16 ${
        live
          ? 'bg-signal-400 text-ink-950'
          : 'border border-ink-700 text-ink-200 hover:border-signal-500 hover:text-signal-300 disabled:opacity-40'
      }`}
    >
      {live && (
        <>
          <span className="orb-ring absolute inset-0 rounded-full bg-signal-400" />
          <span className="orb-ring-delayed absolute inset-0 rounded-full bg-signal-400" />
        </>
      )}
      <span className="relative">{live ? <StopIcon size={20} /> : <MicIcon size={22} />}</span>
    </button>
  );
}

function Waveform() {
  return (
    <div className="flex h-5 items-center gap-[3px]" aria-hidden="true">
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <span
          key={i}
          className="bar w-[3px] rounded-full bg-signal-400"
          style={{ height: '100%', animationDelay: `${i * 0.11}s` }}
        />
      ))}
    </div>
  );
}
