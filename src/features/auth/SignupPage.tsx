import { useRef, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { authService } from '@/services';
import { Button, cn, errorMessage, TextField } from '@/ui';
import { AuthHeading, FormAlert } from './AuthBits';
import { readAuthState } from './authState';
import { passwordStrength, PASSWORD_MIN_LENGTH, validateSignup, type SignupErrors, type SignupValues } from './validation';

const FIELD_ORDER: Array<keyof SignupValues> = ['firstName', 'lastName', 'email', 'password', 'confirmation'];

const STRENGTH = [
  { label: 'Trop court', cls: 'bg-line' },
  { label: 'Correct', cls: 'bg-warning' },
  { label: 'Bon', cls: 'bg-info' },
  { label: 'Excellent', cls: 'bg-success' },
] as const;

/**
 * Création de compte. Après succès, la session est émise sans adresse de domicile :
 * les gardes redirigent automatiquement vers /onboarding.
 */
export default function SignupPage() {
  const location = useLocation();
  const { from } = readAuthState(location.state);
  const [values, setValues] = useState<SignupValues>({ firstName: '', lastName: '', email: '', password: '', confirmation: '' });
  const [errors, setErrors] = useState<SignupErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const refs = useRef<Partial<Record<keyof SignupValues, HTMLInputElement | null>>>({});

  const bind = (key: keyof SignupValues) => ({
    ref: (el: HTMLInputElement | null) => {
      refs.current[key] = el;
    },
    value: values[key],
    error: errors[key],
    onChange: (e: { target: { value: string } }) => {
      const v = e.target.value;
      setValues((x) => ({ ...x, [key]: v }));
      if (errors[key]) setErrors((x) => ({ ...x, [key]: undefined }));
    },
  });

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const next = validateSignup(values);
    setErrors(next);
    setFormError(null);
    const firstInvalid = FIELD_ORDER.find((k) => next[k]);
    if (firstInvalid) {
      refs.current[firstInvalid]?.focus();
      return;
    }
    setSubmitting(true);
    try {
      await authService.signUp({
        firstName: values.firstName.trim(),
        lastName: values.lastName.trim(),
        email: values.email.trim(),
        password: values.password,
      });
      // Succès : redirection automatique (GuestOnly → / → /onboarding).
    } catch (err) {
      setFormError(errorMessage(err));
      setSubmitting(false);
    }
  };

  const strength = passwordStrength(values.password);
  const strengthInfo = STRENGTH[strength];

  return (
    <div className="animate-fade-in">
      <AuthHeading
        eyebrow="Bienvenue"
        title="Créer un compte"
        subtitle="Quelques informations suffisent. Votre adresse vous sera demandée juste après."
      />

      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
        {formError && (
          <FormAlert>
            {formError}
            {/déjà/i.test(formError) && (
              <>
                {' '}
                <Link to="/login" state={{ email: values.email.trim(), from }} className="font-medium underline underline-offset-2">
                  Se connecter
                </Link>
              </>
            )}
          </FormAlert>
        )}

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <TextField label="Prénom" autoComplete="given-name" autoCapitalize="words" required autoFocus {...bind('firstName')} />
          <TextField label="Nom" autoComplete="family-name" autoCapitalize="words" required {...bind('lastName')} />
        </div>

        <TextField
          label="E-mail professionnel"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          leftIcon="mail"
          placeholder="prenom.nom@entreprise.ch"
          hint="Il servira d'identifiant de connexion."
          required
          {...bind('email')}
        />

        <div className="flex flex-col gap-2">
          <TextField
            label="Mot de passe"
            type="password"
            autoComplete="new-password"
            leftIcon="lock"
            hint={`${PASSWORD_MIN_LENGTH} caractères minimum, avec au moins une lettre et un chiffre.`}
            required
            {...bind('password')}
          />
          {values.password.length > 0 && (
            <div className="flex items-center gap-3" aria-live="polite">
              <div className="flex flex-1 gap-1" aria-hidden>
                {[1, 2, 3].map((i) => (
                  <span
                    key={i}
                    className={cn('h-1 flex-1 rounded-full transition-colors duration-200', strength >= i ? strengthInfo.cls : 'bg-line')}
                  />
                ))}
              </div>
              <span className="w-20 text-right text-xs text-muted">
                <span className="sr-only">Robustesse du mot de passe : </span>
                {strengthInfo.label}
              </span>
            </div>
          )}
        </div>

        <TextField
          label="Confirmation du mot de passe"
          type="password"
          autoComplete="new-password"
          leftIcon="lock"
          required
          {...bind('confirmation')}
        />

        <Button type="submit" size="lg" fullWidth loading={submitting} rightIcon="arrow-right" className="mt-1">
          Créer mon compte
        </Button>

        <p className="text-center text-xs leading-relaxed text-muted">
          Votre adresse précise reste privée : vos collègues ne voient que votre commune.
        </p>
      </form>

      <p className="mt-8 border-t border-line pt-6 text-center text-sm text-muted">
        Déjà inscrit ?{' '}
        <Link to="/login" state={{ from }} className="rounded-md font-medium text-ink underline-offset-4 hover:underline">
          Se connecter
        </Link>
      </p>
    </div>
  );
}
