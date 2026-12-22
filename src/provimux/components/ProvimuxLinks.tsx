import { IconCode } from '@/components/ui/icons';
import { PROVIMUX_LINKS } from '../brand';
import { ProvidersDevMark } from './ProvidersDevMark';
import { ProvimuxTileIcon } from './ProvimuxTileIcon';

/** System renders these with its own quick-link markup, keyboard focus and hover styles. */
export const provimuxLinks = [
  { href: PROVIMUX_LINKS.provimux, Icon: ProvimuxTileIcon, label: 'provimux.link_provimux' },
  { href: PROVIMUX_LINKS.console, Icon: IconCode, label: 'provimux.link_console' },
  { href: PROVIMUX_LINKS.providersDev, Icon: ProvidersDevMark, label: 'provimux.link_providers_dev' },
] as const;
