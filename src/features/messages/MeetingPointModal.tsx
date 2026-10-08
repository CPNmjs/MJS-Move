import { useEffect, useId, useState } from 'react';
import type { Address, Conversation, MeetingPointDetails } from '@/domain/types';
import { formatDayLabel } from '@/domain/format';
import { chatService, geoService, rideService, settingsService } from '@/services';
import { AddressInput, Button, cn, Field, Modal, TextField, useToast } from '@/ui';
import { endSentence, MAX_NOTE_LENGTH, meetingDate, timeOf, validateText } from './chatModel';

type QuickPick = { label: string; address: Address; icon?: 'home' | 'flag' | 'map-pin' };

export interface MeetingPointModalProps {
  open: boolean;
  onClose: () => void;
  conversation: Conversation;
  /** Appelé après un envoi réussi. */
  onSent?: () => void;
  /** Contre-proposition : valeurs pré-remplies (lieu, heure, note) de la proposition précédente. */
  initial?: { point: Pick<MeetingPointDetails, 'label' | 'location' | 'at'>; note?: string };
  /** Contre-proposition : id de la carte MEETING_POINT remplacée. */
  refMessageId?: string;
}

/**
 * À monter uniquement pendant l'ouverture (`{open && <MeetingPointModal open … />}`) : le formulaire repart vide.
 * Proposer un point de rendez-vous précis : adresse (recherche IGN + swisstopo), heure facultative
 * (pré-remplie avec l'heure du trajet), note facultative (≤ 300).
 * Raccourcis : zone de départ du trajet et site MJS — jamais le domicile de quiconque (confidentialité).
 * Contre-proposition (efMessageId) : formulaire pré-rempli avec la proposition précédente, tout reste modifiable.
 */
export function MeetingPointModal({ open, onClose, conversation, onSent, initial, refMessageId }: MeetingPointModalProps) {
  const toast = useToast();
  const noteId = useId();
  const counter = Boolean(refMessageId);
  const [address, setAddress] = useState<Address | null>(() =>
    initial ? { label: initial.point.label, city: '', postcode: '', location: initial.point.location } : null,
  );
  const [time, setTime] = useState(() => (initial ? (initial.point.at ? timeOf(initial.point.at) : '') : timeOf(conversation.rideDepartureAt)));
  const [note, setNote] = useState(() => initial?.note ?? '');
  const [submitted, setSubmitted] = useState(false);
  const [sending, setSending] = useState(false);
  const [quickPicks, setQuickPicks] = useState<QuickPick[]>([]);

  // Raccourcis (chargés à l'ouverture, silencieux en cas d'échec).
  useEffect(() => {
    if (!open) return;
    let alive = true;
    void Promise.allSettled([rideService.getRide(conversation.rideId), settingsService.getSettings()]).then(([ride, settings]) => {
      if (!alive) return;
      const picks: QuickPick[] = [];
      if (ride.status === 'fulfilled' && ride.value) {
        const d = ride.value.departure;
        picks.push({
          label: `Départ du trajet (zone) — ${d.city || d.label}`,
          address: { label: d.label || d.city, city: d.city, postcode: '', location: d.location },
          icon: 'map-pin',
        });
      }
      if (settings.status === 'fulfilled') {
        picks.push({ label: `MJS — ${settings.value.mjsAddress.label}`, address: settings.value.mjsAddress, icon: 'flag' });
      }
      setQuickPicks(picks);
    });
    return () => {
      alive = false;
    };
  }, [open, conversation.rideId]);

  const noteCheck = validateText(note, MAX_NOTE_LENGTH, true);
  const at = meetingDate(conversation.rideDepartureAt, time);
  const addressError = submitted && !address ? 'Choisissez une adresse dans la liste.' : undefined;
  const timeError = at === undefined ? 'Heure invalide (format HH:MM).' : undefined;

  const submit = async () => {
    setSubmitted(true);
    if (!address || at === undefined || !noteCheck.ok) return;
    setSending(true);
    try {
      await chatService.sendMeetingPoint(
        conversation.id,
        { label: address.label, location: address.location, at },
        noteCheck.value || undefined,
        refMessageId,
      );
      toast.success(counter ? 'Nouvelle proposition envoyée' : 'Point de rendez-vous envoyé');
      onSent?.();
      onClose();
    } catch (e) {
      toast.error(e);
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      dismissible={!sending}
      title={counter ? 'Proposer un autre lieu' : 'Proposer un point de rendez-vous'}
      description={`${endSentence(`Pour le trajet ${conversation.rideLabel} du ${formatDayLabel(conversation.rideDepartureAt)}`)} Seuls vous et votre interlocuteur verrez ce lieu.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={sending}>
            Annuler
          </Button>
          <Button variant="dark" leftIcon="map-pin" loading={sending} onClick={() => void submit()}>
            {counter ? 'Envoyer la proposition' : 'Envoyer le point de RDV'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 pb-2">
        <AddressInput
          label="Lieu de rendez-vous"
          value={address}
          onChange={setAddress}
          search={geoService.searchAddress}
          quickPicks={quickPicks}
          placeholder="Arrêt, parking, rue, commune…"
          hint="Un lieu public facile à trouver : arrêt de bus, parking, gare…"
          error={addressError}
          required
        />
        <TextField
          label="Heure (facultatif)"
          type="time"
          value={time}
          onChange={(e) => setTime(e.target.value)}
          hint={`${endSentence(`Le ${formatDayLabel(conversation.rideDepartureAt)}`)} ${counter ? 'Pré-remplie avec la proposition précédente.' : 'Pré-remplie avec l’heure de départ du trajet.'}`}
          error={timeError}
        />
        <Field
          id={noteId}
          label="Note (facultatif)"
          error={noteCheck.error ?? undefined}
          hint={`Ex. « Je serai devant l’entrée principale, voiture grise. » · ${note.trim().length}/${MAX_NOTE_LENGTH}`}
        >
          <textarea
            id={noteId}
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            aria-invalid={noteCheck.error ? true : undefined}
            aria-describedby={noteCheck.error ? `${noteId}-error` : `${noteId}-hint`}
            className={cn(
              'block w-full resize-y rounded-field border bg-surface px-3.5 py-3 text-[0.9375rem] text-ink placeholder:text-faint focus:outline-none focus:ring-4',
              noteCheck.error ? 'border-danger focus:border-danger focus:ring-danger/15' : 'border-line-strong focus:border-ink focus:ring-ink/10',
            )}
          />
        </Field>
      </div>
    </Modal>
  );
}
