import { useEffect, useRef, useState } from 'react';
import { MicIcon, StopIcon } from './Icons';
import { useSpeechRecognition, useSpeechSynthesis, useDictationDetector } from '../lib/useVoice';

const EXAMPLES = [
  'My DBMS assignment is due this Friday',
  'Placement interview tomorrow at 10 am',
  'What are my priorities for today?',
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
    silenceMs: 1100,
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
      }, 900);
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
    ? 'Listening. Pause when you finish and it sends itself.'
    : tts.speaking
      ? 'Speaking'
      : busy
        ? 'Working out what that means'
        : voiceSession
          ? 'Voice ready'
          : 'Press the mic, dictate, or type and hit Enter';

  return (
    <section className="night relative overflow-hidden rounded-2xl p-5 sm:p-7">
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <span className="label-light">Say it, don’t type it</span>
        {dictation.source === 'dictation' && !live && (
          <span className="chip border-lilac-200/40 bg-lilac-200/15 text-lilac-200">Wispr Flow</span>
        )}
        {degraded && (
          <span className="chip border-flare-400/40 bg-flare-400/15 text-flare-400">
            Offline parser
          </span>
        )}
      </div>

      <div className="flex items-start gap-5 sm:gap-6">
        <MicButton live={activeAgent} onClick={toggleMic} supported={speech.supported} />

        <div className="min-w-0 flex-1">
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
            placeholder={live ? 'Listening — pause when you finish' : 'Say what’s due.'}
            className="w-full resize-none bg-transparent pt-1 text-[1.625rem] font-bold leading-[1.15]
                       tracking-[-0.03em] text-cream placeholder:text-cream/35 focus:outline-none
                       sm:text-[3.25rem]"
          />

          {/* The composer's own baseline: it lights up while the mic is open. */}
          <div
            className={`h-px w-full transition-colors duration-300 ${
              live || tts.speaking || busy ? 'bg-lilac-200' : 'bg-cream/20'
            }`}
          />

          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
            {live && <Waveform />}
            <span className={`text-[13px] ${activeAgent ? 'text-lilac-200' : 'text-cream/60'}`}>
              {statusText}
            </span>

            {activeAgent ? (
              <button
                type="button"
                className="ml-auto text-[13px] text-cream/60 underline-offset-4 hover:text-cream hover:underline"
                onClick={toggleMic}
              >
                Stop listening
              </button>
            ) : (
              text.trim() && (
                <button type="button" className="btn-lilac ml-auto" onClick={submit} disabled={busy}>
                  {busy ? 'Reading' : 'Add it'}
                </button>
              )
            )}
          </div>

          {conversation.length > 0 && (
            <div className="rise mt-4 space-y-2 rounded-xl border border-cream/15 bg-cream/[0.06] px-4 py-3">
              {conversation.slice(-4).map((turn, idx) => (
                <p
                  key={idx}
                  className={`text-sm leading-6 ${
                    turn.role === 'user' ? 'text-cream/80' : 'text-lilac-200'
                  }`}
                >
                  <span className="mr-1.5 text-[13px] text-cream/45">
                    {turn.role === 'user' ? 'You' : 'Cagent'}
                  </span>
                  {turn.text}
                </p>
              ))}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {canSkipTime && onSkipTime && (
                  <button
                    type="button"
                    className="inline-flex items-center justify-center rounded-full border border-cream/25 bg-cream/[0.08] px-3 py-1 text-xs font-semibold text-cream transition-colors hover:border-lilac-200 hover:bg-lilac-200/15 disabled:opacity-40"
                    onClick={() => {
                      setSession(false);
                      tts.stopSpeaking();
                      speech.stop();
                      onSkipTime();
                    }}
                    disabled={busy}
                  >
                    Add without a time
                  </button>
                )}
                <button
                  type="button"
                  className="inline-flex items-center justify-center rounded-full px-2.5 py-1 text-xs font-medium text-cream/65 transition-colors hover:text-cream"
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

          {speech.error && <p className="mt-3 text-sm text-flare-400">{speech.error}</p>}
          {!speech.supported && (
            <p className="mt-3 text-[13px] text-cream/60">
              This browser has no built-in speech input. Dictate with Wispr Flow instead — it types
              into the box above and sends itself.
            </p>
          )}

          {/* On a phone these would wrap into a thicket, so they scroll
              sideways instead. */}
          <div className="-mx-4 mt-5 flex items-center gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
            <span className="shrink-0 text-[13px] italic text-cream/45 font-display">try</span>
            {EXAMPLES.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => onSubmit(example, { fromVoice: false })}
                disabled={busy}
                className="shrink-0 whitespace-nowrap rounded-full border border-cream/20 px-3 py-1
                           text-[13px] text-cream/70 transition-colors hover:border-lilac-200
                           hover:text-lilac-200 disabled:opacity-50"
              >
                {example}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * The one piece of boldness on the page. It is large because speaking is the
 * product, and it is the only element allowed to move on its own — and only
 * while the microphone is genuinely open.
 */
function MicButton({ live, onClick, supported }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!supported}
      aria-pressed={live}
      aria-label={live ? 'Stop voice agent' : 'Start hands-free voice agent'}
      className={`relative grid size-16 shrink-0 place-items-center rounded-full transition-all duration-300 sm:size-[4.5rem] ${
        live
          ? 'bg-lilac-200 text-ink-200 shadow-[0_12px_36px_-8px_rgba(227,208,251,0.55)]'
          : 'border border-cream/25 bg-cream/[0.07] text-lilac-200 hover:border-lilac-200 hover:bg-lilac-200/15 disabled:opacity-40'
      }`}
    >
      {live && (
        <>
          <span className="orb-ring absolute inset-0 rounded-full bg-lilac-200" />
          <span className="orb-ring orb-ring-delay absolute inset-0 rounded-full bg-lilac-200" />
        </>
      )}
      <span className="relative">{live ? <StopIcon size={22} /> : <MicIcon size={26} />}</span>
    </button>
  );
}

function Waveform() {
  return (
    <div className="flex h-4 items-end gap-[3px]" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((i) => (
        <span
          key={i}
          className="w-[3px] rounded-full bg-lilac-200"
          style={{
            height: `${7 + ((i * 5) % 9)}px`,
            animation: `orb-pulse 900ms ${i * 110}ms ease-in-out infinite`,
          }}
        />
      ))}
    </div>
  );
}
