import { Icon, type AppIconName } from '@77-zhike/app-sdk/ui';
import type { Preset } from '../../domain/presets.js';

const modeIcons: Record<Preset, AppIconName> = { equipment: 'monitor-cog', distribution: 'boxes', project: 'workflow', recurring: 'calendar-clock' };
export function QuoteModeIcon({ mode, large = false }: { mode: Preset; large?: boolean }) {
  return <span className={`quote-mode-icon mode-${mode}${large ? ' large' : ''}`} aria-hidden="true"><Icon name={modeIcons[mode]} size={large ? 'large' : 'small'} /></span>;
}
