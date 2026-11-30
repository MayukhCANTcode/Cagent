import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckIcon, AlertIcon, BellIcon, XIcon } from './Icons';

const TONE = {
  success: { cls: 'border-mint-400 text-mint-400', Icon: CheckIcon },
  error: { cls: 'border-ember-400 text-ember-400', Icon: AlertIcon },
  // Orange is the colour of "now" everywhere else, which is exactly what a
  // reminder is.
  reminder: { cls: 'border-flare-400 text-flare-400', Icon: BellIcon },
  info: { cls: 'border-ink-200 text-ink-300', Icon: CheckIcon },
};

export function useToasts() {
  const [toasts, setToasts] = useState([]);
  const nextId = useRef(1);

  const push = useCallback((message, tone = 'info', ttl = 5000) => {
    const id = nextId.current++;
    setToasts((t) => [...t, { id, message, tone, ttl }]);
    return id;
  }, []);

  const dismiss = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  return { toasts, push, dismiss };
}

export function Toasts({ toasts, onDismiss }) {
  return (
    <div
      className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2"
      role="status"
      aria-live="polite"
    >
      {toasts.map((toast) => (
        <Toast key={toast.id} toast={toast} onDismiss={() => onDismiss(toast.id)} />
      ))}
    </div>
  );
}

function Toast({ toast, onDismiss }) {
  const { cls, Icon } = TONE[toast.tone] || TONE.info;

  useEffect(() => {
    if (!toast.ttl) return undefined;
    const id = setTimeout(onDismiss, toast.ttl);
    return () => clearTimeout(id);
  }, [toast.ttl, onDismiss]);

  return (
    <div
      className={`rise pointer-events-auto flex items-start gap-3 rounded-xl border-2 border-ink-200
                  bg-white px-4 py-3 text-sm shadow-[4px_4px_0_0_var(--color-ink-200)] ${cls}`}
    >
      <Icon size={16} className="mt-0.5 shrink-0" />
      <p className="flex-1 text-ink-200">{toast.message}</p>
      <button type="button" onClick={onDismiss} aria-label="Dismiss" className="text-ink-400 hover:text-ink-200">
        <XIcon size={14} />
      </button>
    </div>
  );
}
