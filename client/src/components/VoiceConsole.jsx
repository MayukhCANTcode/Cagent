import { useEffect, useRef, useState } from 'react';
import { MicIcon, StopIcon } from './Icons';
import { useSpeechRecognition, useSpeechSynthesis, useDictationDetector } from '../lib/useVoice';

const EXAMPLES = [
  'My DBMS assignment is due this Friday',
  'Placement interview tomorrow at 10 am',
  'Three exams next week — DBMS Monday, OS Wednesday, CN Friday',
  'What are my priorities for today?',
  'I finished the mini project report',
];

export default function VoiceConsole({
  onSubmit,
  busy,
  degraded,
  agentTurn,
  conversation = [],
  canSkipTime = false,
  onSkipTime,
  onResetSession,
}) {
  const [text, setText] = useState('');
  const [voiceSession, setVoiceSession] = useState(false);
  const voiceSessionRef = useRef(false);
  const textareaRef = useRef(null);
  const lastSpokenIdRef = useRef(null);
  const dictationTimerRef = useRef(null);
  const dictation = useDictationDetector();
  const tts = useSpeechSynthesis();

  const setSession = (active) => {
    voiceSessionRef.current = active;
    setVoiceSession(active);
  };

  const speech = useSpeechRecognition({
    silenceMs: 1400,
    onFinal: (transcript) => {
      if (voiceSessionRef.current) {
        setText('');
        dictation.reset();
        onSubmit(transcript, { fromVoice: true });
      } else {
        setText((current) => (current ? `${current.trim()} ${transcript}` : transcript));
        textareaRef.current?.focus();
      }
    },
  });

  // When Wispr Flow dictates into the box and pauses, auto-send without any button click.
  useEffect(() => {
    if (dictationTimerRef.current) {
      clearTimeout(dictationTimerRef.current);
      dictationTimerRef.current = null;
    }
    if (dictation.source === 'dictation' && text.trim() && !busy && !speech.listening) {
      dictationTimerRef.current = setTimeout(() => {
        const value = text.trim();
        if (!value) return;
        setText('');
        dictation.reset();
        onSubmit(value, { fromVoice: false });
      }, 1200);
    }
    return () => {
      if (dictationTimerRef.current) clearTimeout(dictationTimerRef.current);
    };
  }, [text, dictation.source, busy, speech.listening, onSubmit, dictation]);

  // Speak agent follow-up questions/confirmations aloud and re-open the mic when needed.
  useEffect(() => {
    if (!agentTurn || agentTurn.id === lastSpokenIdRef.current) return;
    if (!voiceSessionRef.current) return;

    lastSpokenIdRef.current = agentTurn.id;
    tts.speak(agentTurn.text, {
      onDone: () => {
        if (voiceSessionRef.current && agentTurn.expectReply) {
          speech.start();
        } else {
          setSession(false);
        }
      },
    });
  }, [agentTurn, tts, speech]);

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
    onSubmit(value, { fromVoice: voiceSessionRef.current });
    setText('');
    dictation.reset();
  };

  const toggleMic = () => {
    if (voiceSession || speech.listening || tts.speaking) {
      setSession(false);
      tts.stopSpeaking();
      speech.stop();
      return;
    }
    onResetSession?.();
    lastSpokenIdRef.current = null;
    setText('');
    dictation.reset();
    setSession(true);
    speech.start();
  };

  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  const live = speech.listening;
  const activeAgent = voiceSession || live || tts.speaking;

  const statusText = live
    ? 'Listening — speak naturally, pause when done'
    : tts.speaking
      ? 'Asking you…'
      : busy
        ? 'Adding to your planner…'
        : voiceSession
          ? 'Voice agent active'
          : 'Speak with mic, dictate with Wispr Flow, or type & press Enter';

  return (
    <section className="panel relative overflow-hidden p-5 sm:p-6">
      <div
        className={`pointer-events-none absolute inset-x-0 top-0 h-px transition-opacity ${
          live || tts.speaking || busy ? 'bg-signal-400 opacity-100' : 'opacity-0'
        }`}
      />

      <div className="flex items-start gap-4 sm:gap-5">
        <MicButton live={activeAgent} onClick={toggleMic} supported={speech.supported} />

        <div className="min-w-0 flex-1">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="meta">{statusText}</span>
            {activeAgent && (
              <span className="chip border-signal-400/40 bg-signal-400/10 text-signal-400">
                Auto-add voice
              </span>
            )}
            {dictation.source === 'dictation' && !live && (
              <span className="chip border-violet-400/40 bg-violet-500/10 text-violet-400">
                Wispr Flow auto-send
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
            value={live ? `${text}${text ? ' ' : ''}${speech.interim}`.trimStart() : text}
            onChange={(e) => {
              setText(e.target.value);
              dictation.onChange(e.target.value);
            }}
            onPaste={dictation.onPaste}
            onKeyDown={onKeyDown}
            rows={2}
            autoFocus
            spellCheck={false}
            placeholder={
              live
                ? 'Listening… pause when finished'
                : 'Click the mic and speak — it adds directly'
            }
            className="w-full resize-none bg-transparent font-display text-2xl leading-snug text-ink-200
                       placeholder:text-ink-600 focus:outline-none sm:text-3xl"
          />

          {conversation.length > 0 && (
            <div className="mt-2 space-y-1.5 rounded-xl border border-ink-800 bg-ink-900/60 px-3.5 py-2.5 text-sm">
              {conversation.slice(-4).map((turn, idx) => (
                <p key={idx} className={turn.role === 'user' ? 'text-ink-300' : 'text-signal-400'}>
                  <span className="font-mono text-xs uppercase opacity-70">
                    {turn.role === 'user' ? 'You: ' : 'Buddy: '}
                  </span>
                  {turn.text}
                </p>
              ))}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {canSkipTime && onSkipTime && (
                  <button
                    type="button"
                    className="btn-ghost px-2.5 py-1 text-xs"
                    onClick={() => {
                      setSession(false);
                      tts.stopSpeaking();
                      speech.stop();
                      onSkipTime();
                    }}
                    disabled={busy}
                  >
                    No specific time (use default)
                  </button>
                )}
                <button
                  type="button"
                  className="btn-quiet px-2 py-1 text-xs"
                  onClick={() => {
                    setSession(false);
                    tts.stopSpeaking();
                    speech.stop();
                    onResetSession?.();
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {live ? (
                <Waveform />
              ) : (
                <span className="meta">Auto-adds on voice pause · Enter to send · / to focus</span>
              )}
            </div>
            {activeAgent && (
              <button type="button" className="btn-quiet" onClick={toggleMic}>
                Stop voice
              </button>
            )}
          </div>

          {speech.error && <p className="mt-2 text-sm text-ember-400">{speech.error}</p>}
          {!speech.supported && (
            <p className="mt-2 text-xs text-ink-400">
              This browser has no built-in speech input. Use Wispr Flow (or any dictation tool) —
              it types straight into the box above and auto-sends.
            </p>
          )}
        </div>
      </div>

      <div className="mt-5 flex flex-wrap gap-2 border-t border-ink-800 pt-4">
        {EXAMPLES.map((example) => (
          <button
            key={example}
            type="button"
            onClick={() => onSubmit(example, { fromVoice: false })}
            disabled={busy}
            className="rounded-full border border-ink-700 px-3 py-1 text-xs text-ink-300
                       transition-colors hover:border-signal-500 hover:text-signal-300 disabled:opacity-50"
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
      aria-label={live ? 'Stop voice agent' : 'Start hands-free voice agent'}
      className={`relative grid size-14 shrink-0 place-items-center rounded-full transition-colors sm:size-16 ${
        live
          ? 'bg-signal-400 text-ink-950'
          : 'border border-ink-700 text-ink-200 hover:border-signal-500 hover:text-signal-300 disabled:opacity-40'
      }`}
    >
      {live && (
        <>
          <span className="orb-ring absolute inset-0 rounded-full bg-signal-400" />
          <span className="orb-ring orb-ring-delay absolute inset-0 rounded-full bg-signal-400" />
        </>
      )}
      <span className="relative">{live ? <StopIcon size={20} /> : <MicIcon size={24} />}</span>
    </button>
  );
}

function Waveform() {
  return (
    <div className="flex h-4 items-center gap-1" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((i) => (
        <span
          key={i}
          className="w-0.5 rounded-full bg-signal-400"
          style={{
            height: `${6 + ((i * 5) % 10)}px`,
            animation: `orb-pulse 900ms ${i * 110}ms ease-in-out infinite`,
          }}
        />
      ))}
    </div>
  );
}
