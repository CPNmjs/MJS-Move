// Import nommé : Vite n'embarque que le champ `version` (tree-shaking JSON).
import { version } from '../../../package.json';

/** Version de l'application (package.json), affichée dans le profil. */
export const APP_VERSION: string = version;
