import { isRouteErrorResponse, useRouteError } from 'react-router-dom';
import { Button, ButtonLink, MjsEmblem } from '@/ui';
import NotFoundPage from './NotFoundPage';

/** Écran d'erreur de route (erreur de rendu, échec de chargement d'un chunk après mise à jour…). */
export function RouteError() {
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFoundPage />;
  const chunkFailed = error instanceof Error && /dynamically imported module|Importing a module script failed|Failed to fetch/i.test(error.message);
  if (import.meta.env.DEV) console.error(error);
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-canvas px-6 text-center">
      <MjsEmblem size={40} />
      <h1 className="mt-8 font-display text-2xl font-semibold tracking-tight text-ink">
        {chunkFailed ? 'Une nouvelle version est disponible' : 'Un problème est survenu'}
      </h1>
      <p className="mt-2 max-w-sm text-[0.9375rem] text-muted">
        {chunkFailed
          ? "Rechargez la page pour utiliser la dernière version de MJS Move."
          : "L'écran n'a pas pu s'afficher. Réessayez ; si le problème persiste, contactez l'administrateur."}
      </p>
      <div className="mt-8 flex gap-2">
        <Button variant="dark" leftIcon="repeat" onClick={() => window.location.reload()}>
          Recharger
        </Button>
        {!chunkFailed && (
          <ButtonLink to="/" variant="secondary">
            Accueil
          </ButtonLink>
        )}
      </div>
    </div>
  );
}
