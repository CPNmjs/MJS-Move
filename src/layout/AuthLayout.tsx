import { Suspense } from 'react';
import { Outlet } from 'react-router-dom';
import { MjsEmblem, MjsLogo, Spinner } from '@/ui';

/**
 * Mise en page des écrans invités (/login, /signup, /reset).
 * Desktop : panneau de marque anthracite à gauche + formulaire à droite. Mobile : logo puis formulaire.
 * Les pages rendent uniquement leur contenu (titre + formulaire), sans coquille.
 */
export function AuthLayout() {
  return (
    <div className="grid min-h-dvh bg-canvas lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <aside className="relative hidden overflow-hidden bg-ink text-white lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="flex items-center gap-3">
          <MjsEmblem size={34} />
          <span className="font-display text-lg font-semibold tracking-tight">
            MJS <span className="font-normal text-white/70">Move</span>
          </span>
        </div>
        <div className="relative z-10 max-w-md">
          <p className="brand-caps text-[0.6875rem] text-gold">Covoiturage interne</p>
          <p className="mt-4 font-display text-[2.25rem] font-semibold leading-[1.15] tracking-tight">
            Venir ensemble à la Manufacture, simplement.
          </p>
          <p className="mt-4 text-[0.9375rem] leading-relaxed text-white/70">
            Trouvez un collègue sur votre route, partagez les frais au juste prix, sans transaction dans l'application.
          </p>
        </div>
        <p className="brand-caps relative z-10 text-[0.625rem] text-white/45">Manufacture Joaillière Suisse</p>
        {/* Étoile MJS en filigrane */}
        <svg viewBox="0 0 100 100" className="pointer-events-none absolute -bottom-24 -right-24 size-[28rem] text-white/[0.04]" aria-hidden>
          <path d="M50 0 C53 40 60 47 100 50 C60 53 53 60 50 100 C47 60 40 53 0 50 C40 47 47 40 50 0 Z" fill="currentColor" />
        </svg>
      </aside>

      <main className="flex flex-col px-5 pb-[calc(2rem+var(--safe-bottom))] pt-[calc(2.5rem+var(--safe-top))] sm:px-8 lg:justify-center lg:px-16">
        <div className="mx-auto w-full max-w-sm">
          <div className="mb-10 flex justify-center lg:hidden">
            <MjsLogo variant="wordmark" emblemSize={40} />
          </div>
          <Suspense
            fallback={
              <div className="flex justify-center py-16 text-muted">
                <Spinner />
              </div>
            }
          >
            <Outlet />
          </Suspense>
        </div>
      </main>
    </div>
  );
}

/** Mise en page « focus » (onboarding) : logo en tête, contenu centré, sans navigation. */
export function FocusLayout() {
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="flex items-center justify-center px-5 pb-4 pt-[calc(1.25rem+var(--safe-top))] lg:justify-start lg:px-10">
        <MjsLogo variant="compact" />
      </header>
      <main className="mx-auto w-full max-w-2xl px-5 pb-[calc(2rem+var(--safe-bottom))] pt-4 sm:px-8">
        <Suspense
          fallback={
            <div className="flex justify-center py-16 text-muted">
              <Spinner />
            </div>
          }
        >
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}
