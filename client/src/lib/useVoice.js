import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Voice capture.
 *
 * CampusBuddy accepts speech through two paths and does not care which one a
 * student uses:
 *
 *  1. Wispr Flow — a system-level dictation layer. It types into whichever
 *     field has focus, so the capture field stays focused and we detect its
 *     output by its signature: whole phrases arriving in one input event
 *     rather than character by character. This is why the composer is a plain
 *     textarea and not a custom editor; anything exotic breaks OS dictation.
 *
 *  2. The browser's own SpeechRecognition, for students without Wispr Flow.
 *
 * Both end in the same place: a final transcript string.
 */

const SpeechRecognition =
  typeof window !== 'undefined'
    ? window.SpeechRecognition || window.webkitSpeechRecognition
    : null;

export const browserSpeechSupported = Boolean(SpeechRecognition);

export function useSpeechRecognition({ lang = 'en-IN', silenceMs = 1600, onFinal } = {}) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState(null);
  const recognitionRef = useRef(null);
  const finalRef = useRef('');
  const interimRef = useRef('');
  const silenceTimerRef = useRef(null);
  const listeningRef = useRef(false);
  const onFinalRef = useRef(onFinal);

  useEffect(() => {
    onFinalRef.current = onFinal;
  }, [onFinal]);

  const clearSilenceTimer = useCallback(() => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!SpeechRecognition) return undefined;

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = lang;

    recognition.onresult = (event) => {
      let pendingInterim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (result.isFinal) finalRef.current += `${result[0].transcript} `;
        else pendingInterim += result[0].transcript;
      }
      interimRef.current = pendingInterim;
      setInterim(pendingInterim);

      const hasWords = Boolean(finalRef.current.trim() || pendingInterim.trim());
      if (hasWords && silenceMs > 0) {
        clearSilenceTimer();
        silenceTimerRef.current = setTimeout(() => {
          if (listeningRef.current) {
            try {
              recognition.stop();
            } catch {
              /* already stopped */
            }
          }
        }, silenceMs);
      }
    };

    recognition.onerror = (event) => {
      clearSilenceTimer();
      // "aborted" and "no-speech" when stopping should not surface noisy errors.
      if (event.error !== 'aborted' && event.error !== 'no-speech') {
        setError(
          event.error === 'not-allowed'
            ? 'Microphone access was blocked. Allow it in your browser, or type instead.'
            : `Speech recognition failed (${event.error}).`
        );
      }
      listeningRef.current = false;
      setListening(false);
    };

    recognition.onend = () => {
      clearSilenceTimer();
      listeningRef.current = false;
      setListening(false);
      const text = `${finalRef.current} ${interimRef.current}`.trim();
      finalRef.current = '';
      interimRef.current = '';
      setInterim('');
      if (text) onFinalRef.current?.(text);
    };

    recognitionRef.current = recognition;
    return () => {
      clearSilenceTimer();
      recognition.onresult = null;
      recognition.onend = null;
      recognition.onerror = null;
      try {
        recognition.abort();
      } catch {
        /* already stopped */
      }
    };
  }, [lang, silenceMs, clearSilenceTimer]);

  const start = useCallback(() => {
    if (!recognitionRef.current || listeningRef.current) return;
    setError(null);
    finalRef.current = '';
    interimRef.current = '';
    clearSilenceTimer();
    try {
      recognitionRef.current.start();
      listeningRef.current = true;
      setListening(true);
    } catch {
      setError('Could not start the microphone.');
    }
  }, [clearSilenceTimer]);

  const stop = useCallback(() => {
    clearSilenceTimer();
    try {
      recognitionRef.current?.stop();
    } catch {
      /* already stopped */
    }
  }, [clearSilenceTimer]);

  return { listening, interim, error, start, stop, supported: browserSpeechSupported };
}

/** Speak agent prompts out loud and notify when done so the mic can re-open. */
export function useSpeechSynthesis() {
  const [speaking, setSpeaking] = useState(false);
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  const stopSpeaking = useCallback(() => {
    if (!supported) return;
    window.speechSynthesis.cancel();
    setSpeaking(false);
  }, [supported]);

  const speak = useCallback(
    (text, { onDone } = {}) => {
      if (!supported || !text) {
        onDone?.();
        return;
      }
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'en-IN';
      utterance.rate = 1.02;
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        setSpeaking(false);
        onDone?.();
      };
      utterance.onend = done;
      utterance.onerror = done;
      setSpeaking(true);
      window.speechSynthesis.speak(utterance);
    },
    [supported]
  );

  useEffect(() => () => stopSpeaking(), [stopSpeaking]);

  return { speaking, speak, stopSpeaking, supported };
}

/**
 * Tell dictated text from typed text.
 *
 * Wispr Flow inserts a whole phrase in a single input event. A human typing
 * produces one character at a time. Several characters landing at once, with
 * no paste event, is dictation — which lets the UI acknowledge the dictation
 * layer instead of pretending the student typed it.
 */
export function useDictationDetector() {
  const [source, setSource] = useState(null);
  const lastLength = useRef(0);
  const pasting = useRef(false);

  const onPaste = useCallback(() => {
    pasting.current = true;
    setSource('paste');
  }, []);

  const onChange = useCallback((value) => {
    const delta = value.length - lastLength.current;
    lastLength.current = value.length;

    if (pasting.current) {
      pasting.current = false;
      return;
    }
    if (delta >= 2) setSource('dictation');
    else if (delta > 0 && source !== 'dictation') setSource('typing');
    if (value.length === 0) setSource(null);
  }, [source]);

  const reset = useCallback(() => {
    lastLength.current = 0;
    setSource(null);
  }, []);

  return { source, onChange, onPaste, reset };
}
