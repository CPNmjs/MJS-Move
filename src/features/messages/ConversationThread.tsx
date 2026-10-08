import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { plural } from '@/domain/format';
import { AppError, chatService, type ChatMessage, type Conversation } from '@/services';
import { Button, ButtonLink, EmptyState, Icon, Skeleton, Spinner, UserAvatar, useToast } from '@/ui';
import { useOnlineStatus } from '@/features/rides/useAsyncData';
import {
  chatLoadErrorMessage,
  groupByDay,
  interlocutorOf,
  isNearBottom,
  LIVE_WINDOW,
  mergeMessages,
  OLDER_PAGE_SIZE,
  rideLinkOf,
  rideSummary,
  type PendingMessage,
} from './chatModel';
import { Composer } from './Composer';
import { useConversations } from './conversationsContext';
import { useNow, usePageVisible } from './hooks';
import { MeetingPointModal } from './MeetingPointModal';
import { MapLinksRow, MessageBubble } from './MessageBubble';
import { pinnedBanners } from './meetingPointModel';
import { useParticipationRecalc } from './useParticipationRecalc';

let tempSeq = 0;

/** Fil d'une conversation : en-tête, messages temps réel, pagination arrière, saisie, point de RDV. */
export function ConversationThread({ conversationId, myId, keyboardOpen }: { conversationId: string; myId: string; keyboardOpen: boolean }) {
  const toast = useToast();
  const online = useOnlineStatus();
  const visible = usePageVisible();
  const now = useNow();
  const inbox = useConversations();

  // --- Conversation (live depuis la boîte de réception, sinon lecture ponctuelle) ---
  const fromInbox = inbox.items.find((c) => c.id === conversationId) ?? null;
  const [fetched, setFetched] = useState<Conversation | null | undefined>(undefined);
  const [convError, setConvError] = useState<unknown>(null);
  const [convAttempt, setConvAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    chatService.getConversation(conversationId).then(
      (c) => {
        if (!alive) return;
        setFetched(c);
        setConvError(null);
      },
      (e: unknown) => {
        if (alive) setConvError(e);
      },
    );
    return () => {
      alive = false;
    };
  }, [conversationId, convAttempt]);
  const conversation = fromInbox ?? fetched;
  const hasConversation = Boolean(conversation);
  const recalcNotice = useParticipationRecalc(conversation, myId);

  // --- Messages temps réel (accumulés : les messages sont immuables) ---
  const [live, setLive] = useState<Map<string, ChatMessage>>(() => new Map());
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [liveError, setLiveError] = useState<AppError | null>(null);
  const [liveAttempt, setLiveAttempt] = useState(0);
  const [lastLiveCount, setLastLiveCount] = useState(0);
  useEffect(() => {
    return chatService.watchMessages(
      conversationId,
      (items) => {
        setLive((prev) => {
          const next = new Map(prev);
          for (const m of items) next.set(m.id, m);
          return next;
        });
        setLastLiveCount(items.length);
        setLiveLoaded(true);
        setLiveError(null);
      },
      (e) => {
        setLiveError(e);
        setLiveLoaded(true);
      },
    );
  }, [conversationId, liveAttempt]);

  // --- Messages plus anciens ---
  const [older, setOlder] = useState<ChatMessage[]>([]);
  const [olderExhausted, setOlderExhausted] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);

  // --- Envois optimistes ---
  const [pending, setPending] = useState<PendingMessage[]>([]);

  const messages = useMemo(() => mergeMessages(older, [...live.values()], pending, myId), [older, live, pending, myId]);
  const groups = useMemo(() => groupByDay(messages, now), [messages, now]);
  const canLoadOlder = !olderExhausted && (older.length > 0 || lastLiveCount >= LIVE_WINDOW);

  // --- Défilement : collé en bas sauf si l'utilisateur a remonté ---
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const restoreRef = useRef<{ height: number; top: number } | null>(null);
  const lastIdRef = useRef<string | undefined>(undefined);
  const [unseen, setUnseen] = useState(0);

  const scrollToBottom = useCallback((smooth = false) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    stickRef.current = true;
    setUnseen(0);
  }, []);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (restoreRef.current) {
      el.scrollTop = el.scrollHeight - restoreRef.current.height + restoreRef.current.top;
      restoreRef.current = null;
      return;
    }
    const last = messages[messages.length - 1];
    if (!last || last.id === lastIdRef.current) return;
    const firstPaint = lastIdRef.current === undefined;
    lastIdRef.current = last.id;
    if (firstPaint || stickRef.current || last.senderId === myId) {
      el.scrollTop = el.scrollHeight;
      stickRef.current = true;
    } else {
      setUnseen((n) => n + 1);
    }
  }, [messages, myId, hasConversation]);

  // Garde le bas visible quand la zone se redimensionne (clavier, saisie multi-lignes).
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (stickRef.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [liveLoaded, hasConversation]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const near = isNearBottom(el);
    stickRef.current = near;
    if (near && unseen > 0) setUnseen(0);
  };

  // --- Lecture : à l'ouverture et à chaque nouveau message reçu, onglet visible ---
  const lastFromOther = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m && !m.local && m.senderId !== myId) return m.id;
    }
    return null;
  }, [messages, myId]);
  const markedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!liveLoaded || liveError || !visible) return;
    const key = lastFromOther ?? '__open__';
    if (markedRef.current === key) return;
    markedRef.current = key;
    chatService.markRead(conversationId).catch((e: unknown) => {
      markedRef.current = null;
      if (import.meta.env.DEV) console.warn('[messages] markRead', e);
    });
  }, [conversationId, lastFromOther, liveLoaded, liveError, visible]);

  // --- Actions ---
  const loadOlder = async () => {
    const oldest = messages.find((m) => !m.local);
    if (!oldest) return;
    setLoadingOlder(true);
    try {
      const page = await chatService.loadOlderMessages(conversationId, oldest.createdAt);
      if (page.length < OLDER_PAGE_SIZE) setOlderExhausted(true);
      if (page.length > 0) {
        const el = scrollRef.current;
        if (el) restoreRef.current = { height: el.scrollHeight, top: el.scrollTop };
        setOlder((prev) => [...page, ...prev]);
      }
    } catch (e) {
      toast.error(e);
    } finally {
      setLoadingOlder(false);
    }
  };

  const deliver = async (p: PendingMessage) => {
    try {
      await chatService.sendText(conversationId, p.text);
      setPending((list) => list.filter((x) => x.tempId !== p.tempId));
    } catch (e) {
      setPending((list) => list.map((x) => (x.tempId === p.tempId ? { ...x, status: 'failed' } : x)));
      toast.error(e);
    }
  };

  const send = (text: string) => {
    tempSeq += 1;
    const p: PendingMessage = { tempId: `local-${tempSeq}`, text, createdAt: new Date(), status: 'sending' };
    stickRef.current = true;
    setPending((list) => [...list, p]);
    void deliver(p);
  };

  const retry = (tempId: string) => {
    const p = pending.find((x) => x.tempId === tempId);
    if (!p) return;
    const again: PendingMessage = { ...p, status: 'sending' };
    setPending((list) => list.map((x) => (x.tempId === tempId ? again : x)));
    void deliver(again);
  };

  const discard = (tempId: string) => setPending((list) => list.filter((x) => x.tempId !== tempId));

  // --- Point de RDV : proposition / contre-proposition / acceptation ---
  const [meetingModal, setMeetingModal] = useState<
    { refMessageId?: string; initial?: { point: NonNullable<ChatMessage['meetingPoint']>; note?: string } } | null
  >(null);
  const [accepting, setAccepting] = useState<string | null>(null);

  // Conversation hors boîte de réception (lecture ponctuelle) : relue quand une carte de RDV arrive,
  // pour que les statuts (en attente / convenu / remplacée) suivent sans 2e listener.
  const lastMeetingEvent = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m && !m.local && (m.kind === 'MEETING_POINT' || m.kind === 'MEETING_POINT_ACCEPTED')) return m.id;
    }
    return null;
  }, [messages]);
  const refetchSeen = useRef<string | null>(null);
  useEffect(() => {
    if (fromInbox || !lastMeetingEvent || refetchSeen.current === lastMeetingEvent) return;
    const first = refetchSeen.current === null;
    refetchSeen.current = lastMeetingEvent;
    if (!first) setConvAttempt((n) => n + 1);
  }, [fromInbox, lastMeetingEvent]);
  const refreshConversation = () => {
    if (!fromInbox) setConvAttempt((n) => n + 1);
  };

  const accept = async (messageId: string) => {
    setAccepting(messageId);
    try {
      await chatService.acceptMeetingPoint(conversationId, messageId);
      stickRef.current = true;
      toast.success('Point de RDV convenu', 'Il est épinglé en haut de la conversation et sur la fiche du trajet.');
    } catch (e) {
      if (e instanceof AppError && e.code === 'NOT_ALLOWED') toast.error('Cette proposition n’est plus en attente');
      else toast.error(e);
    } finally {
      setAccepting(null);
      refreshConversation();
    }
  };

  const counter = (m: ChatMessage) => {
    if (!m.meetingPoint) return;
    setMeetingModal({ refMessageId: m.id, initial: { point: m.meetingPoint, note: m.text } });
  };

  const scrollToMessage = (messageId: string) => {
    const el = document.getElementById(`msg-${messageId}`);
    if (!el || !scrollRef.current?.contains(el)) {
      toast.info('Proposition plus ancienne', 'Chargez les messages plus anciens pour l’afficher.');
      return;
    }
    stickRef.current = false;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  // --- Rendu ---
  if (conversation === undefined) {
    if (convError) {
      return (
        <ThreadState>
          <EmptyState
            icon="alert"
            title="Conversation indisponible"
            description={chatLoadErrorMessage(convError, 'cette conversation')}
            action={
              <Button variant="secondary" leftIcon="repeat" onClick={() => setConvAttempt((n) => n + 1)}>
                Réessayer
              </Button>
            }
          />
        </ThreadState>
      );
    }
    return (
      <div className="flex h-full flex-col gap-3 p-4" aria-busy="true">
        <Skeleton className="h-12 w-2/3" />
        <Skeleton className="ml-auto h-10 w-1/2 rounded-[18px]" />
        <Skeleton className="h-10 w-3/5 rounded-[18px]" />
        <Skeleton className="ml-auto h-16 w-2/3 rounded-[18px]" />
      </div>
    );
  }
  if (conversation === null) {
    return (
      <ThreadState>
        <EmptyState
          icon="mail"
          title="Conversation introuvable"
          description="Elle n’existe pas ou vous n’y participez pas."
          action={
            <ButtonLink to="/messages" variant="secondary" leftIcon="arrow-left">
              Toutes les conversations
            </ButtonLink>
          }
        />
      </ThreadState>
    );
  }

  const other = interlocutorOf(conversation, myId);
  const rideLink = rideLinkOf(conversation, myId);
  const banners = pinnedBanners(conversation, myId, other.name);
  const agreed = conversation.agreedMeetingPoint;
  const negotiation = { pendingMeetingPoint: conversation.pendingMeetingPoint, agreedMeetingPoint: agreed };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* En-tête */}
      <header className="flex items-center gap-2 border-b border-line bg-surface px-2 py-2 sm:px-3">
        <Link
          to="/messages"
          aria-label="Toutes les conversations"
          title="Toutes les conversations"
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-[10px] text-ink-soft hover:bg-ink/[0.06] hover:text-ink lg:hidden"
        >
          <Icon name="chevron-left" size={20} />
        </Link>
        <UserAvatar name={other.name} size="md" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-display text-base font-semibold leading-tight text-ink">
            {other.name} <span className="text-xs font-normal text-muted">· {other.roleLabel}</span>
          </h2>
          <p className="truncate text-xs text-muted">{rideSummary(conversation, now)}</p>
        </div>
        <ButtonLink to={rideLink} variant="ghost" size="sm" rightIcon="chevron-right" className="shrink-0">
          <span className="hidden sm:inline">Voir le trajet</span>
          <span className="sm:hidden">Trajet</span>
        </ButtonLink>
      </header>

      {/* Point de RDV épinglé : convenu (visible tant qu'un autre n'est pas accepté) + proposition en attente */}
      {banners.length > 0 && (
        <div className="flex flex-col border-b border-line">
          {banners.map((b) =>
            b.kind === 'agreed' && agreed ? (
              <div key="agreed" className="flex flex-col gap-2 bg-success-soft px-3 py-2.5 sm:px-4">
                <div className="flex items-start gap-2">
                  <span aria-hidden className="pt-px">
                    📍
                  </span>
                  <p className="min-w-0 flex-1 text-sm font-semibold leading-snug text-success-ink">{b.text}</p>
                  <Button
                    variant="ghost"
                    size="sm"
                    leftIcon="edit"
                    className="-my-1 shrink-0"
                    disabled={!online}
                    onClick={() => setMeetingModal({ refMessageId: agreed.messageId, initial: { point: agreed } })}
                  >
                    Modifier
                  </Button>
                </div>
                <div className="flex flex-wrap gap-1.5 pl-6">
                  <MapLinksRow point={agreed} compact />
                </div>
                {recalcNotice && (
                  <p className="flex items-center gap-1.5 pl-6 text-xs text-success-ink/80">
                    <Icon name="info" size={13} className="shrink-0" />
                    {recalcNotice}
                  </p>
                )}
              </div>
            ) : b.kind === 'pending' ? (
              <button
                key="pending"
                type="button"
                onClick={() => scrollToMessage(b.messageId)}
                className="flex items-center gap-2 bg-gold-soft/60 px-3 py-1.5 text-left text-xs font-medium text-gold-ink hover:bg-gold-soft focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink sm:px-4"
              >
                <Icon name="clock" size={14} className="shrink-0" />
                <span className="min-w-0 flex-1 truncate">{b.text}</span>
                <span className="shrink-0 underline underline-offset-2">Voir</span>
              </button>
            ) : null,
          )}
        </div>
      )}

      {/* Messages */}
      <div className="relative min-h-0 flex-1">
        <div ref={scrollRef} onScroll={onScroll} className="h-full overflow-y-auto overscroll-contain px-3 pb-3 pt-2 sm:px-5">
          {canLoadOlder && (
            <div className="flex justify-center py-2">
              <Button variant="ghost" size="sm" leftIcon="history" loading={loadingOlder} onClick={() => void loadOlder()}>
                Charger les messages plus anciens
              </Button>
            </div>
          )}
          {!liveLoaded ? (
            <div className="flex justify-center py-10">
              <Spinner label="Chargement des messages" />
            </div>
          ) : liveError && messages.length === 0 ? (
            <EmptyState
              icon="alert"
              title="Messages indisponibles"
              description={chatLoadErrorMessage(liveError, 'les messages')}
              action={
                <Button variant="secondary" leftIcon="repeat" onClick={() => setLiveAttempt((n) => n + 1)}>
                  Réessayer
                </Button>
              }
            />
          ) : (
            <>
              {messages.length === 0 && (
                <div className="mx-auto mt-6 max-w-sm rounded-card bg-sunken px-4 py-4 text-center text-sm text-muted">
                  <Icon name="map-pin" size={20} className="mx-auto mb-2 text-ink-soft" />
                  Convenez ici d’un point de rendez-vous précis avec {other.name} : arrêt de bus, parking, entrée d’un bâtiment…
                </div>
              )}
              <div role="log" aria-live="polite" aria-relevant="additions" aria-label={`Messages avec ${other.name}`}>
                {groups.map((g) => (
                  <section key={g.key} aria-label={g.label}>
                    {/* Séparateur non collant : un séparateur sticky chevauchait les bulles au défilement. */}
                    <div className="flex justify-center pb-1 pt-3">
                      <span className="rounded-full bg-sunken px-3 py-0.5 text-[0.6875rem] font-medium text-muted shadow-card">{g.label}</span>
                    </div>
                    <ul>
                      {g.messages.map((m, i) => (
                        <MessageBubble
                          key={m.id}
                          message={m}
                          mine={m.senderId === myId}
                          otherName={other.name}
                          first={i === 0 || g.messages[i - 1]?.senderId !== m.senderId}
                          myId={myId}
                          negotiation={negotiation}
                          accepting={accepting === m.id}
                          actionsDisabled={!online || (accepting !== null && accepting !== m.id)}
                          onAccept={(id) => void accept(id)}
                          onCounter={counter}
                          onRetry={m.local === 'failed' ? () => retry(m.id) : undefined}
                          onDiscard={m.local === 'failed' ? () => discard(m.id) : undefined}
                        />
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            </>
          )}
        </div>
        {unseen > 0 && (
          <button
            type="button"
            onClick={() => scrollToBottom(true)}
            className="absolute bottom-3 left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-ink px-3.5 py-1.5 text-xs font-medium text-white shadow-raised"
          >
            <Icon name="chevron-down" size={15} />
            {unseen} {plural(unseen, 'nouveau message', 'nouveaux messages')}
          </button>
        )}
      </div>

      <Composer
        onSend={send}
        onProposeMeetingPoint={() => setMeetingModal({})}
        disabled={!online || (liveError !== null && messages.length === 0)}
        disabledReason={!online ? 'Hors ligne : connexion requise pour envoyer.' : null}
        keyboardOpen={keyboardOpen}
      />

      {meetingModal && (
        <MeetingPointModal
          open
          onClose={() => setMeetingModal(null)}
          conversation={conversation}
          initial={meetingModal.initial}
          refMessageId={meetingModal.refMessageId}
          onSent={() => {
            stickRef.current = true;
            refreshConversation();
          }}
        />
      )}
    </div>
  );
}

function ThreadState({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full flex-col justify-center p-4">
      <Link to="/messages" className="mb-2 inline-flex items-center gap-1 self-start text-sm font-medium text-muted hover:text-ink lg:hidden">
        <Icon name="chevron-left" size={18} /> Messages
      </Link>
      {children}
    </div>
  );
}
