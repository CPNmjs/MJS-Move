import { useEffect, useState } from 'react';

/** Réduction de hauteur (px) au-delà de laquelle on considère que le clavier virtuel est ouvert. */
const KEYBOARD_MIN_HEIGHT = 120;

const NON_TEXT_INPUTS = new Set(['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit']);

function isEditing(): boolean {
  const el = document.activeElement;
  return el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(el.type));
}

/**
 * Clavier virtuel ouvert ? Compare la hauteur visible à la plus grande observée pour la même largeur : fonctionne que le
 * navigateur réduise toute la page (certains Android) ou seulement la zone visible (iOS). Le focus seul ne suffit pas :
 * sur Android, le bouton retour ferme le clavier sans retirer le focus.
 */
export function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    let width = window.innerWidth;
    let fullHeight = Math.max(window.innerHeight, vv.height);
    const update = () => {
      if (window.innerWidth !== width) {
        // Rotation / redimensionnement : nouvelle référence.
        width = window.innerWidth;
        fullHeight = 0;
      }
      fullHeight = Math.max(fullHeight, window.innerHeight, vv.height);
      // `vv.height * vv.scale` : un zoom par pincement ne doit pas passer pour un clavier.
      setOpen(isEditing() && fullHeight - vv.height * vv.scale > KEYBOARD_MIN_HEIGHT);
    };
    vv.addEventListener('resize', update);
    document.addEventListener('focusin', update);
    return () => {
      vv.removeEventListener('resize', update);
      document.removeEventListener('focusin', update);
    };
  }, []);
  return open;
}
