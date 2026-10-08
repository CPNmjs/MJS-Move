import { MjsEmblem } from './brand/MjsEmblem';

/** Écran de lancement (chargement de session / bundle) : emblème centré sur fond ivoire. */
export function SplashScreen({ label = 'Chargement de MJS Move…' }: { label?: string }) {
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-canvas" role="status" aria-live="polite">
      <div className="animate-scale-in">
        <MjsEmblem size={56} />
      </div>
      <p className="mt-5 font-display text-lg font-semibold tracking-tight text-ink animate-fade-in">
        MJS <span className="font-normal text-ink-soft">Move</span>
      </p>
      <div className="mt-6 h-0.5 w-24 overflow-hidden rounded-full bg-line" aria-hidden>
        <div className="h-full w-1/3 animate-[splash-bar_1.1s_ease-in-out_infinite] rounded-full bg-brand" />
      </div>
      <span className="sr-only">{label}</span>
      <style>{'@keyframes splash-bar{0%{transform:translateX(-100%)}100%{transform:translateX(300%)}}'}</style>
    </div>
  );
}
