/**
 * MJS Move — design system. Importer UNIQUEMENT depuis `@/ui`.
 * Guide d'usage : src/ui/README.md — vitrine : /design (dev).
 */
export { cn } from './cn';
export { haptic } from './haptics';

export { MjsEmblem, MJS_STAR_PATH, type MjsEmblemProps } from './brand/MjsEmblem';
export { MjsLogo, type MjsLogoProps } from './brand/MjsLogo';
export { SplashScreen } from './SplashScreen';

export { Icon, ICON_NAMES, type IconName, type IconProps } from './Icon';
export { Spinner, type SpinnerProps } from './Spinner';
export { Button, ButtonLink, buttonClasses, type ButtonProps, type ButtonLinkProps, type ButtonVariant, type ButtonSize } from './Button';
export { IconButton, type IconButtonProps } from './IconButton';

export { Card, Section, cardClasses, type CardProps, type SectionProps } from './Card';
export { Badge, type BadgeProps, type BadgeTone } from './Badge';
export {
  StatusBadge,
  RIDE_STATUS_LABEL,
  BOOKING_STATUS_LABEL,
  PAYMENT_STATUS_LABEL,
  type StatusBadgeProps,
} from './StatusBadge';
export { UserAvatar, initialsOf, type UserAvatarProps } from './UserAvatar';
export { DistanceBadge, type DistanceBadgeProps } from './DistanceBadge';
export { RideCard, type RideCardProps } from './RideCard';
export { PaymentCard, type PaymentCardProps } from './PaymentCard';
export { PriceSummary, type PriceSummaryProps } from './PriceSummary';
export { StatCard, type StatCardProps } from './StatCard';

export { Field, inputClasses, type FieldProps } from './Field';
export { TextField, type TextFieldProps } from './TextField';
export { NumberField, MoneyField, type NumberFieldProps, type MoneyFieldProps } from './NumberField';
export { Select, type SelectProps, type SelectOption } from './Select';
export { Checkbox, type CheckboxProps } from './Checkbox';
export { Toggle, type ToggleProps } from './Toggle';
export { SegmentedControl, type SegmentedControlProps, type SegmentedOption } from './SegmentedControl';
export { AddressInput, type AddressInputProps } from './AddressInput';
export { AdminSettingField, type AdminSettingFieldProps } from './AdminSettingField';

export { Tabs, TabPanel, type TabsProps, type TabPanelProps, type TabItem } from './Tabs';
export { WizardSteps, Stepper, type WizardStepsProps, type WizardStep } from './WizardSteps';
export { Modal, type ModalProps } from './Modal';
export { ConfirmDialog, type ConfirmDialogProps } from './ConfirmDialog';
export { ToastProvider, useToast, errorMessage, type ToastApi, type ToastOptions, type ToastTone } from './Toast';

export { EmptyState, type EmptyStateProps } from './EmptyState';
export { Skeleton, SkeletonText, SkeletonCard, SkeletonList, type SkeletonProps } from './Skeleton';
export { PageHeader, type PageHeaderProps } from './PageHeader';
