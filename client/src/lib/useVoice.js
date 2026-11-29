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

export function useSpeechRecognition({ lang = 'en-IN', onFinal } = {}) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState(null);
  const recognitionRef = useRef(null);
  const finalRef = useRef('');
  const onFinalRef = useRef(onFinal);

  useEffect(() => {
    onFinalRef.current = onFinal;
  }, [onFinal]);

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
      setInterim(pendingInterim);
    };

    recognition.onerror = (event) => {
      // "aborted" is what a deliberate stop() looks like; it is not an error.
      if (event.error !== 'aborted') {
        setError(
          event.error === 'not-allowed'
            ? 'Microphone access was blocked. Allow it in your browser, or type instead.'
            : `Speech recognition failed (${event.error}).`
        );
      }
      setListening(false);
    };

    recognition.onend = () => {
      setListening(false);
      const text = finalRef.current.trim();
      finalRef.current = '';
      setInterim('');
      if (text) onFinalRef.current?.(text);
    };

    recognitionRef.current = recognition;
    return () => {
      recognition.onresult = null;
      recognition.onend = null;
      recognition.onerror = null;
      try {
        recognition.abort();
      } catch {
        /* already stopped */
      }
    };
  }, [lang]);

  const start = useCallback(() => {
    if (!recognitionRef.current || listening) return;
    setError(null);
    finalRef.current = '';
    try {
      recognitionRef.current.start();
      setListening(true);
    } catch {
      setError('Could not start the microphone.');
    }
  }, [listening]);

  const stop = useCallback(() => {
    recognitionRef.current?.stop();
  }, []);

  return { listening, interim, error, start, stop, supported: browserSpeechSupported };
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
    if (delta >= 6) setSource('dictation');
    else if (delta > 0 && source !== 'dictation') setSource('typing');
    if (value.length === 0) setSource(null);
  }, [source]);

  const reset = useCallback(() => {
    lastLength.current = 0;
    setSource(null);
  }, []);

  return { source, onChange, onPaste, reset };
}
