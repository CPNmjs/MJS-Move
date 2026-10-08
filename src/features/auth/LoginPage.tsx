import { useRef, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { authService } from '@/services';
import { Button, errorMessage, TextField } from '@/ui';
import { AuthHeading, FormAlert } from './AuthBits';
import { readAuthState } from './authState';
import { validateEmail, validateRequiredPassword } from './validation';

/**
 * Connexion e-mail / mot de passe.
 * La redirection après succès est assurée par le garde `GuestOnly` dès que la session est émise :
 * il renvoie vers `state.from` (page initialement demandée) ou l'accueil.
 */
export default function LoginPage() {
  const location = useLocation();
  const { from, email: initialEmail } = readAuthState(location.state);
  const [email, setEmail] = useState(initialEmail ?? '');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const next = {
      email: validateEmail(email) ?? undefined,
      password: validateRequiredPassword(password) ?? undefined,
    };
    setErrors(next);
    setFormError(null);
    if (next.email) return emailRef.current?.focus();
    if (next.password) return passwordRef.current?.focus();

    setSubmitting(true);
    try {
      await authService.signIn(email, password);
      // Succès : on garde l'état « en cours » jusqu'à la redirection par GuestOnly.
    } catch (err) {
      setFormError(errorMessage(err));
      setSubmitting(false);
      passwordRef.current?.select();
    }
  };

  return (
    <div className="animate-fade-in">
      <AuthHeading eyebrow="Bon retour" title="Connexion" subtitle="Accédez à MJS Move avec votre e-mail professionnel." />

      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-5" aria-describedby={formError ? 'login-error' : undefined}>
        {formError && (
          <div id="login-error">
            <FormAlert>{formError}</FormAlert>
          </div>
        )}

        <TextField
          ref={emailRef}
          label="E-mail professionnel"
          type="email"
          inputMode="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          leftIcon="mail"
          placeholder="prenom.nom@entreprise.ch"
          value={email}
          error={errors.email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (errors.email) setErrors((x) => ({ ...x, email: undefined }));
          }}
          autoFocus={!initialEmail}
          required
        />

        <div className="flex flex-col gap-2">
          <TextField
            ref={passwordRef}
            label="Mot de passe"
            type="password"
            autoComplete="current-password"
            leftIcon="lock"
            value={password}
            error={errors.password}
            onChange={(e) => {
              setPassword(e.target.value);
              if (errors.password) setErrors((x) => ({ ...x, password: undefined }));
            }}
            autoFocus={Boolean(initialEmail)}
            required
          />
          <Link
            to="/reset"
            state={{ email: email.trim() || undefined, from }}
            className="self-end rounded-md text-sm font-medium text-ink-soft underline-offset-4 hover:text-ink hover:underline"
          >
            Mot de passe oublié ?
          </Link>
        </div>

        <Button type="submit" size="lg" fullWidth loading={submitting} rightIcon="arrow-right" className="mt-1">
          Se connecter
        </Button>
      </form>

      <p className="mt-8 border-t border-line pt-6 text-center text-sm text-muted">
        Première fois sur MJS Move ?{' '}
        <Link to="/signup" state={{ from }} className="rounded-md font-medium text-ink underline-offset-4 hover:underline">
          Créer un compte
        </Link>
      </p>
    </div>
  );
}
