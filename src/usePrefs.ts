import { useEffect, useState } from 'react';
import { getPrefs, onPrefs, type Prefs } from './prefs';

export function usePrefs(): Prefs {
  const [, redraw] = useState(0);
  useEffect(() => onPrefs(() => redraw((n) => n + 1)), []);
  return getPrefs();
}
