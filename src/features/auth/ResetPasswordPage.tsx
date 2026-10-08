import { useRef, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AppError, authService } from '@/services';
import { Button, ButtonLink, errorMessage, TextField } from '@/ui';
import { AuthHeading, FormAlert } from './AuthBits';
import { readAuthState } from './authState';
import { validateEmail } from './validation';

/** Réinitialisation du mot de passe par e-mail (lien Firebase). */
export default function ResetPasswordPage() {
  const location = useLocation();
  const { email: initialEmail, from } = readAuthState(location.state);
  const [email, setEmail] = useState(initialEmail ?? '');
  const [error, setError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const err = validateEmail(email);
    setError(err ?? undefined);
    setFormError(null);
    if (err) return emailRef.current?.focus();
    setSubmitting(true);
    try {
      await authService.sendPasswordReset(email);
      setSentTo(email.trim());
    } catch (e2) {
      // Ne pas révéler l'existence d'un compte : seules les erreurs techniques sont affichées.
      if (e2 instanceof AppError && e2.code === 'NOT_ALLOWED' && /incorrect|introuvable/i.test(e2.message)) {
        setSentTo(email.trim());
      } else {
        setFormError(errorMessage(e2));
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (sentTo) {
    return (
      <div className="animate-fade-in">
        <AuthHeading eyebrow="Mot de passe oublié" title="Vérifiez votre messagerie" />
        <FormAlert tone="success">
          Si un compte existe pour <strong className="font-semibold break-all">{sentTo}</strong>, un e-mail contenant un lien de
          réinitialisation vient d'être envoyé. Pensez à regarder dans vos courriers indésirables.
        </FormAlert>
        <div className="mt-6 flex flex-col gap-3">
          <ButtonLink to="/login" state={{ email: sentTo, from }} variant="dark" size="lg" fullWidth leftIcon="arrow-left">
            Retour à la connexion
          </ButtonLink>
          <Button variant="ghost" fullWidth onClick={() => setSentTo(null)}>
            Utiliser une autre adresse
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="animate-fade-in">
      <AuthHeading
        eyebrow="Mot de passe oublié"
        title="Réinitialiser le mot de passe"
        subtitle="Indiquez votre e-mail professionnel : nous vous enverrons un lien pour choisir un nouveau mot de passe."
      />
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
        {formError && <FormAlert>{formError}</FormAlert>}
        <TextField
          ref={emailRef}
          label="E-mail professionnel"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          leftIcon="mail"
          placeholder="prenom.nom@entreprise.ch"
          value={email}
          error={error}
          onChange={(e) => {
            setEmail(e.target.value);
            if (error) setError(undefined);
          }}
          autoFocus
          required
        />
        <Button type="submit" size="lg" fullWidth loading={submitting} leftIcon="mail">
          Envoyer le lien
        </Button>
      </form>
      <p className="mt-8 border-t border-line pt-6 text-center text-sm text-muted">
        <Link to="/login" state={{ email: email.trim() || undefined, from }} className="inline-flex items-center gap-1 rounded-md font-medium text-ink underline-offset-4 hover:underline">
          Retour à la connexion
        </Link>
      </p>
    </div>
  );
}
