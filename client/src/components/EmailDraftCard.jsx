import { useState } from 'react';
import { api } from '../lib/api';
import { MailIcon, SparkIcon, XIcon } from './Icons';

export default function EmailDraftCard({ initialDraft, onToast, onDiscard, standalone = false }) {
  const [to, setTo] = useState(initialDraft?.to || '');
  const [subject, setSubject] = useState(initialDraft?.subject || '');
  const [body, setBody] = useState(initialDraft?.body || '');
  const [composing, setComposing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedDraft, setSavedDraft] = useState(false);

  const polishWithAi = async () => {
    if (!body.trim()) return;
    setComposing(true);
    try {
      const result = await api.composeEmail({ message: body, to });
      if (result.subject) setSubject(result.subject);
      if (result.body) setBody(result.body);
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setComposing(false);
    }
  };

  const saveDraft = async () => {
    if (!body.trim()) return;
    setSaving(true);
    try {
      await api.saveEmailDraft({ to: to.trim(), subject: subject.trim(), body });
      setSavedDraft(true);
      onToast?.('Saved to your Gmail Drafts.', 'success');
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const mailtoHref = `mailto:${encodeURIComponent(to.trim())}?subject=${encodeURIComponent(subject.trim())}&body=${encodeURIComponent(body)}`;

  return (
    <div className={standalone ? 'panel p-5 space-y-4' : 'px-5 py-4 space-y-4'}>
      {standalone && (
        <div className="flex items-center gap-2">
          <MailIcon size={18} className="text-sky-cool" />
          <h2 className="text-lg font-semibold text-ink-200">Email Draft</h2>
          <span className="meta ml-auto">Dictate or type your message</span>
        </div>
      )}

      <div className="space-y-3">
        <label className="block">
          <span className="meta mb-1 block">To (optional)</span>
          <input
            type="email"
            className="field"
            placeholder="professor@college.edu"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>

        <label className="block">
          <span className="meta mb-1 block">Subject</span>
          <input
            type="text"
            className="field"
            placeholder="Subject line"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
          />
        </label>

        <label className="block">
          <span className="meta mb-1 block">Message</span>
          <textarea
            rows={5}
            className="field resize-y"
            placeholder="Say or type your message here (e.g. ask for an extension on the DBMS assignment)…"
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <button
          type="button"
          className="btn-ghost"
          onClick={polishWithAi}
          disabled={composing || !body.trim()}
        >
          <SparkIcon size={15} />
          {composing ? 'Drafting…' : 'Polish with AI'}
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {onDiscard && (
            <button type="button" className="btn-quiet" onClick={onDiscard} disabled={saving}>
              <XIcon size={15} /> Discard
            </button>
          )}
          <a href={mailtoHref} className="btn-ghost">
            Open in Mail App
          </a>
          <button
            type="button"
            className="btn-primary"
            onClick={saveDraft}
            disabled={saving || !body.trim()}
          >
            <MailIcon size={15} />
            {saving ? 'Saving…' : savedDraft ? 'Saved to Gmail Drafts ✓' : 'Save to Gmail Drafts'}
          </button>
        </div>
      </div>
    </div>
  );
}

