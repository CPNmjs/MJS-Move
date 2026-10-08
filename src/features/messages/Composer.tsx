import { useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Button, cn, IconButton } from '@/ui';
import { isSendShortcut, MAX_MESSAGE_LENGTH, validateText } from './chatModel';

export interface ComposerProps {
  /** Envoi (optimiste côté parent) : le champ est vidé immédiatement. */
  onSend: (text: string) => void;
  onProposeMeetingPoint: () => void;
  disabled?: boolean;
  /** Raison affichée quand l'envoi est impossible (hors ligne…). */
  disabledReason?: string | null;
  /** Masque la safe area basse (clavier virtuel ouvert). */
  keyboardOpen?: boolean;
}

const MAX_HEIGHT_PX = 160;

/** Zone de saisie : Entrée envoie, Maj+Entrée = nouvelle ligne, compteur 1000, bouton « Envoyer ». */
export function Composer({ onSend, onProposeMeetingPoint, disabled, disabledReason, keyboardOpen }: ComposerProps) {
  const id = useId();
  const [text, setText] = useState('');
  const ref = useRef<HTMLTextAreaElement>(null);
  const v = validateText(text, MAX_MESSAGE_LENGTH);
  const nearLimit = v.remaining <= 100;

  // Hauteur automatique (1 à ~6 lignes).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT_PX)}px`;
  }, [text]);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (disabled || !v.ok) return;
    onSend(v.value);
    setText('');
    ref.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (isSendShortcut({ key: e.key, shiftKey: e.shiftKey, altKey: e.altKey, isComposing: e.nativeEvent.isComposing })) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <form
      onSubmit={submit}
      className={cn(
        'border-t border-line bg-surface/95 px-3 pt-2.5 backdrop-blur sm:px-4',
        keyboardOpen ? 'pb-2.5' : 'pb-[calc(0.625rem+var(--safe-bottom))] lg:pb-3',
      )}
    >
      <div className="flex items-end gap-2">
        {/* Wrappers : `cn` ne fusionne pas les classes, `hidden` sur le bouton serait écrasé par son `inline-flex`. */}
        <span className="shrink-0 sm:hidden">
          <IconButton
            icon="map-pin"
            label="Proposer un point de rendez-vous"
            variant="secondary"
            onClick={onProposeMeetingPoint}
            disabled={disabled}
          />
        </span>
        <span className="hidden shrink-0 sm:block">
          <Button variant="secondary" leftIcon="map-pin" onClick={onProposeMeetingPoint} disabled={disabled}>
            Proposer un point de RDV
          </Button>
        </span>
        <div className="min-w-0 flex-1">
          <label htmlFor={id} className="sr-only">
            Votre message
          </label>
          <textarea
            id={id}
            ref={ref}
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Écrire un message…"
            enterKeyHint="send"
            aria-describedby={`${id}-help`}
            aria-invalid={v.error ? true : undefined}
            className={cn(
              'block max-h-40 min-h-11 w-full resize-none rounded-field border bg-surface px-3.5 py-[0.6875rem] text-[0.9375rem] leading-snug text-ink placeholder:text-faint',
              'focus:outline-none focus:ring-4',
              v.error ? 'border-danger focus:border-danger focus:ring-danger/15' : 'border-line-strong focus:border-ink focus:ring-ink/10',
            )}
          />
        </div>
        <IconButton type="submit" icon="arrow-right" label="Envoyer" variant="primary" disabled={disabled || !v.ok} />
      </div>
      <p id={`${id}-help`} className="mt-1 flex min-h-4 justify-between gap-3 px-1 text-[0.6875rem] text-muted">
        <span className={v.error ? 'text-danger-ink' : undefined}>
          {disabledReason ?? v.error ?? <span className="hidden sm:inline">Entrée pour envoyer · Maj+Entrée pour aller à la ligne</span>}
        </span>
        <span className={cn('shrink-0 tabular', nearLimit && 'text-warning-ink', v.remaining < 0 && 'font-semibold text-danger-ink')}>
          {text.trim().length}/{MAX_MESSAGE_LENGTH}
          <span className="sr-only"> caractères</span>
        </span>
      </p>
    </form>
  );
}
