/**
 * Proposer un trajet (§7-§9, §38) : assistant en 7 étapes.
 * État et validations : `offerWizard.ts` (réducteur pur testé). Calculs : `@/domain/*`.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { AppSettings, VehicleProfile } from '@/domain/types';
import { useCurrentUser } from '@/app/session';
import { geoService, rideService, settingsService } from '@/services';
import { Button, Card, PageHeader, WizardSteps, useToast } from '@/ui';
import {
  buildDraft,
  computeDepartureDates,
  createInitialOfferState,
  defaultSeats,
  hasConsumption,
  LAST_STEP,
  OFFER_STEPS,
  offerReducer,
  previewSnapshot,
  routeKey,
  snapshotWarnings,
  validateStep,
} from './offerWizard';
import { DepartureStep, DestinationStep, FeesStep, PublishStep, ScheduleStep, SeatsStep, SummaryStep } from './OfferSteps';
import { VehicleQuickForm } from './VehicleQuickForm';

export default function OfferRidePage() {
  const user = useCurrentUser();
  const toast = useToast();
  const navigate = useNavigate();

  // Profil véhicule : session, ou valeur enregistrée via le formulaire rapide.
  const [savedVehicle, setSavedVehicle] = useState<VehicleProfile | null>(null);
  const vehicle = hasConsumption(user.vehicle) || !savedVehicle ? user.vehicle : savedVehicle;

  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [settingsError, setSettingsError] = useState(false);
  const [settingsAttempt, setSettingsAttempt] = useState(0);

  const [state, dispatch] = useReducer(offerReducer, undefined, () =>
    createInitialOfferState({
      homeAddress: user.homeAddress,
      lastTollCents: user.lastTollCents,
      maxPassengers: user.vehicle.maxPassengers,
    }),
  );
  const [attempted, setAttempted] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  // Paramètres admin (adresse MJS, prix du carburant…).
  useEffect(() => {
    let alive = true;
    setSettingsError(false);
    settingsService
      .getSettings()
      .then((s) => {
        if (!alive) return;
        setSettings(s);
        dispatch({ type: 'mjsLoaded', address: s.mjsAddress });
      })
      .catch(() => {
        if (alive) setSettingsError(true);
      });
    return () => {
      alive = false;
    };
  }, [settingsAttempt]);

  // Distance routière : recalculée à chaque changement de départ / destination (§7, §15).
  const key = routeKey(state.departure, state.destination);
  const { departure, destination } = state;
  useEffect(() => {
    if (!key || !departure || !destination) return;
    let alive = true;
    dispatch({ type: 'routeLoading', key });
    geoService
      .roadDistanceKm(departure.location, destination.location)
      .then((r) => {
        if (alive) dispatch({ type: 'routeResolved', key, km: r.km, source: r.source });
      })
      .catch(() => {
        if (alive) dispatch({ type: 'routeFailed', key });
      });
    return () => {
      alive = false;
    };
    // departure/destination sont représentés par `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, state.routeAttempt]);

  const occurrences = useMemo(() => computeDepartureDates(state.schedule), [state.schedule]);
  const snapshot = useMemo(() => (settings ? previewSnapshot(state, settings, vehicle) : null), [state, settings, vehicle]);
  const warnings = useMemo(() => (settings ? snapshotWarnings(settings, vehicle) : []), [settings, vehicle]);

  const error = validateStep(state, state.step);
  const isLast = state.step === LAST_STEP;

  // Remonte en haut du contenu à chaque changement d'étape (mobile).
  const step = state.step;
  const firstStepRender = useRef(true);
  useEffect(() => {
    setAttempted(false);
    if (firstStepRender.current) {
      firstStepRender.current = false;
      return;
    }
    contentRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [step]);

  const next = () => {
    setAttempted(true);
    if (!error) dispatch({ type: 'next' });
  };

  const publish = useCallback(async () => {
    setAttempted(true);
    const draft = buildDraft(state);
    if (!draft) {
      toast.error(validateStep(state, LAST_STEP) ?? 'Le trajet est incomplet.');
      return;
    }
    setPublishing(true);
    try {
      const ids = await rideService.publishRides(draft);
      toast.success(
        ids.length > 1 ? `${ids.length} trajets publiés` : 'Trajet publié',
        'Vous serez notifié des demandes dans « Mes trajets ».',
      );
      navigate('/my-rides');
    } catch (e) {
      toast.error(e);
      setPublishing(false);
    }
  }, [state, toast, navigate]);

  if (!hasConsumption(vehicle)) {
    return (
      <>
        <PageHeader title="Proposer un trajet" subtitle="Publiez votre trajet en quelques étapes." />
        <VehicleQuickForm
          vehicle={vehicle}
          onSaved={(v) => {
            setSavedVehicle(v);
            dispatch({ type: 'setSeats', seats: defaultSeats(v.maxPassengers) });
          }}
        />
      </>
    );
  }

  const stepId = OFFER_STEPS[state.step]?.id;

  return (
    <>
      <PageHeader title="Proposer un trajet" subtitle="Publiez votre trajet en quelques étapes." />
      <div className="grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-10">
        <aside className="lg:sticky lg:top-6 lg:self-start">
          <WizardSteps steps={OFFER_STEPS} current={state.step} onStepClick={(i) => dispatch({ type: 'goTo', step: i })} />
        </aside>

        <div ref={contentRef} className="min-w-0 max-w-2xl scroll-mt-6">
          <Card padding="lg" className="animate-fade-in" key={stepId}>
            {stepId === 'departure' && <DepartureStep state={state} dispatch={dispatch} homeAddress={user.homeAddress} />}
            {stepId === 'destination' && (
              <DestinationStep
                state={state}
                dispatch={dispatch}
                settingsError={settingsError}
                onRetrySettings={() => setSettingsAttempt((n) => n + 1)}
              />
            )}
            {stepId === 'schedule' && <ScheduleStep state={state} dispatch={dispatch} occurrences={occurrences} />}
            {stepId === 'seats' && <SeatsStep state={state} dispatch={dispatch} vehicle={vehicle} />}
            {stepId === 'fees' && <FeesStep state={state} dispatch={dispatch} settings={settings} lastTollCents={user.lastTollCents} />}
            {stepId === 'summary' && (
              <SummaryStep
                state={state}
                dispatch={dispatch}
                occurrences={occurrences}
                snapshot={snapshot}
                warnings={warnings}
                settings={settings}
              />
            )}
            {stepId === 'publish' && <PublishStep state={state} dispatch={dispatch} occurrences={occurrences} snapshot={snapshot} />}

            {attempted && error && (
              <p role="alert" className="mt-4 text-sm font-medium text-danger">
                {error}
              </p>
            )}
          </Card>

          <div className="mt-4 flex items-center justify-between gap-3">
            {state.step > 0 ? (
              <Button variant="secondary" leftIcon="chevron-left" onClick={() => dispatch({ type: 'back' })} disabled={publishing}>
                Retour
              </Button>
            ) : (
              <span />
            )}
            {isLast ? (
              <Button
                leftIcon="check"
                size="lg"
                onClick={publish}
                loading={publishing}
                disabled={Boolean(error) || !settings}
                className="flex-1 sm:flex-none"
              >
                {occurrences.dates.length > 1 ? `Publier ${occurrences.dates.length} trajets` : 'Publier le trajet'}
              </Button>
            ) : (
              <Button rightIcon="chevron-right" onClick={next} className="flex-1 sm:flex-none">
                Continuer
              </Button>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
