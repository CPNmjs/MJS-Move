# Design system MJS Move (`@/ui`)

Owner : **ui-system**. Vitrine interactive : `npm run dev` puis `/design` (dev uniquement, nécessite `VITE_USE_EMULATORS=true` ou une config Firebase dans `.env.local`).

## Règles pour les pages (vague 2)

- Importer **uniquement** depuis `@/ui` (barrel). Services : `@/services`. Session : `useSession()` / `useCurrentUser()` depuis `@/app/session`.
- Une page = `export default function XxxPage()` sans props, dans `src/features/<domaine>/`. Paramètres d'URL : `useParams()`.
- La coquille (sidebar desktop, nav basse mobile, safe areas, `<main>`, Suspense) est fournie par `AppShell` : la page rend seulement son contenu, en commençant par `<PageHeader>`.
- Pages invitées (`/login`, `/signup`, `/reset`) : rendues dans `AuthLayout` (colonne étroite ~384 px) → titre + formulaire, pas de `PageHeader` avec back.
- Desktop : exploiter la largeur (`grid lg:grid-cols-3`, colonne latérale `lg:grid-cols-[1fr_22rem]`…). Ne pas étirer la version mobile.
- **Rouge MJS (`brand`) avec parcimonie** : un seul `Button variant="primary"` par écran (l'action principale). Actions secondaires : `secondary`, `dark`, `ghost`.
- Montants : toujours `formatMoney(cents)` (`@/domain/format`, rendu suisse déterministe sans ICU « 1’200.00 CHF ») ; accords : `plural(n, 'place', 'places')` ; distances : `formatDistance(km)` (`@/domain/geo`). Classe `tabular` pour aligner les chiffres.
- Erreurs : `toast.error(e)` (gère `AppError` → message FR). Succès : `toast.success('…')`.
- Chargement : `SkeletonList` / `SkeletonCard` / `Skeleton` (pas de spinner plein écran). Vide : `EmptyState` avec une action utile.
- Actions irréversibles : `ConfirmDialog` (tone `danger`). Pas de bouton fictif.
- Accessibilité : chaque champ a un `label` (ou `hideLabel`), chaque `IconButton` un `label`. Ne pas retirer les focus visibles.

## Tokens (Tailwind v4, `src/styles/theme.css`)

| Usage | Classes |
|---|---|
| Marque | `bg-brand` `hover:bg-brand-hover` `bg-brand-soft` `text-brand-ink` |
| Texte | `text-ink` (principal) `text-ink-soft` `text-muted` (secondaire AA) `text-faint` (décoratif seulement) |
| Fonds | `bg-canvas` (ivoire, app) `bg-surface` (cartes) `bg-sunken` (creux) |
| Bordures | `border-line` `border-line-strong` |
| Champagne | `bg-gold-soft` `text-gold-ink` `text-gold` (touches discrètes) |
| Statuts | `success` `warning` `danger` `info` + `-soft` (fond) / `-ink` (texte) |
| Rayons / ombres | `rounded-card` `rounded-field` · `shadow-card` `shadow-raised` `shadow-pop` `shadow-brand` |
| Animations | `animate-fade-in` `animate-slide-up` `animate-scale-in` |
| Utilitaires | `tabular` `brand-caps` `pt-safe` `pb-safe` `no-scrollbar` ; variables `--safe-*`, `--bottom-nav-h` |

## Composants

| Composant | Usage clé |
|---|---|
| `Button` / `ButtonLink` | `variant` primary·dark·secondary·ghost·danger, `size` sm·md·lg, `leftIcon`/`rightIcon`, `loading`, `fullWidth`. `ButtonLink to="/offer"` pour naviguer. Haptique auto (primary/danger). |
| `IconButton` | `icon`, `label` (obligatoire), `variant` ghost·secondary·primary·danger. |
| `Icon` | `name` (voir `ICON_NAMES` : home, search, plus, wallet, user, users, car, map-pin, flag, clock, calendar, check, x, chevron(-right/left/up/down), settings, shield, logout, coins, route, arrow-right/left, info, alert, edit, trash, repeat, leaf, bell, mail, phone, lock, eye, eye-off, menu, more, filter, seat, chart, history, sparkle, external), `size`, `label?`. |
| `Card` / `Section` / `cardClasses()` | `padding`, `interactive`, `tone` surface·sunken·ink. `Section title action`. |
| `RideCard` | `ride`, `distanceKm?`, `estimatedShareCents?`, `bookingStatus?`, `perspective` passenger·driver, `to` ou `onClick`, `footer?` (seulement sans to/onClick). Mise en page selon la largeur de la carte (container query 26rem) : étroite → heure + montant puis itinéraire pleine largeur ; communes en `line-clamp-2`, jamais tronquées sur 1 ligne. |
| `PaymentCard` | `payment`, `perspective` driver·passenger, `selectable`/`selected`/`onSelectedChange` (validation groupée), `actions`. |
| `PriceSummary` | `snapshot` (RideSnapshot), `passengers?`, `coefficient?`, `shareCents?` (calculé par `@/domain/pricing`, jamais ici), `shareKind` estimated·final, `showExplanation`, `coefficientBasis?` HOME·MEETING_POINT + `coefficientBasisLabel?` / `pickupToDestinationKm?` (base du coefficient dans l'explication). |
| `StatusBadge` | `kind` ride·booking·payment + `status`, `label?`. Libellés : `RIDE_STATUS_LABEL`, `BOOKING_STATUS_LABEL`, `PAYMENT_STATUS_LABEL`. |
| `Badge` | `tone`, `dot`, `icon`. |
| `DistanceBadge` | `km`, `suffix` (défaut « de chez vous »). |
| `UserAvatar` | `name` et/ou `initials`, `size` xs→xl, `tone` auto·brand·ink. `initialsOf(name)`. |
| `StatCard` | `label`, `value` (formaté), `hint`, `icon`, `tone` default·brand·success·warning·gold, `loading`, `to`. |
| `TextField` | props `<input>` + `label`, `hint`, `error`, `leftIcon`, `suffix`. `type="password"` → bouton afficher/masquer. |
| `NumberField` / `MoneyField` | `value: number \| null`, `onChange`, `decimals`, `unit`, `min/max/step`, `stepper`. `MoneyField valueCents onChangeCents` (centimes). Virgule acceptée. |
| `Select` | `options [{value,label}]`, `value`, `onChange(value)`, `placeholder`. |
| `Checkbox`, `Toggle` | `checked`, `onChange(bool)`, `label`, `description` (Toggle : `ariaLabel` si pas de label). |
| `SegmentedControl` | `options`, `value`, `onChange`, `ariaLabel`, `size?` sm·md, `fullWidth?`. Ne déborde jamais : libellés de plusieurs mots sur 2 lignes, icône au-dessus du libellé (md pleine largeur < 22rem) ou masquée (sm pleine largeur < 18rem), défilement horizontal discret en dernier recours ; aucun libellé tronqué. |
| `Tabs` + `TabPanel` | `tabs [{id,label,count?}]`, `value`, `onChange`, `idPrefix` commun. |
| `AddressInput` | `value: Address \| null`, `onChange`, `search={geoService.searchAddress}`, `quickPicks?` (domicile, MJS), `label`, `error`. Combobox ARIA, debounce 300 ms, annulation. |
| `WizardSteps` (= `Stepper`) | `steps [{id,label}]`, `current`, `onStepClick?`. Compact sur mobile, liste sur desktop (à placer en colonne latérale). |
| `Modal` | `open`, `onClose`, `title`, `description`, `footer`, `size`, `dismissible`. Feuille basse sur mobile. |
| `ConfirmDialog` | `open`, `title`, `message`, `confirmLabel`, `tone`, `onConfirm` (async → loading ; fermer soi-même), `onCancel`. |
| `useToast()` | `success(title, msg?)`, `error(e \| title)`, `info`, `warning`, `show({...})`. `errorMessage(e)`. |
| `EmptyState` | `icon`, `title`, `description`, `action`. |
| `Skeleton`, `SkeletonText`, `SkeletonCard`, `SkeletonList` | Chargement. |
| `PageHeader` | `title`, `subtitle`, `eyebrow`, `actions`, `back` (chemin ou `true`). |
| `AdminSettingField` | `title`, `description`, `currentValue`, `modified`, `computed`, enfant = contrôle (`hideLabel`). |
| `Spinner`, `MjsEmblem`, `MjsLogo` (app·compact·wordmark), `SplashScreen`, `haptic()`, `cn()` | Divers. |

## Exemple

```tsx
import { PageHeader, RideCard, SkeletonList, EmptyState, ButtonLink, useToast } from '@/ui';

export default function SearchRidesPage() {
  // … charger rideService.searchRides(...)
  return (
    <>
      <PageHeader title="Trouver un trajet" subtitle="Les trajets proches de chez vous." />
      {loading ? <SkeletonList /> : results.length === 0 ? (
        <EmptyState icon="car" title="Aucun trajet ce jour-là" action={<ButtonLink to="/offer" leftIcon="plus">Proposer un trajet</ButtonLink>} />
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {results.map((r) => (
            <RideCard key={r.ride.id} ride={r.ride} distanceKm={r.distanceKm} estimatedShareCents={r.estimatedShareCents}
              bookingStatus={r.myBooking?.status} to={`/rides/${r.ride.id}`} />
          ))}
        </div>
      )}
    </>
  );
}
```
