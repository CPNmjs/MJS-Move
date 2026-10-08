import { ButtonLink, MjsEmblem } from '@/ui';

/** Page 404. */
export default function NotFoundPage() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-canvas px-6 text-center">
      <MjsEmblem size={40} />
      <p className="brand-caps mt-8 text-[0.6875rem] text-muted">Erreur 404</p>
      <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight text-ink">Cette page n'existe pas</h1>
      <p className="mt-2 max-w-sm text-[0.9375rem] text-muted">Le lien est peut-être incorrect, ou la page a été déplacée.</p>
      <ButtonLink to="/" className="mt-8" variant="dark" leftIcon="home">
        Retour à l'accueil
      </ButtonLink>
    </div>
  );
}
