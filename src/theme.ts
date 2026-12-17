import { useColorScheme } from 'react-native';

export const HOLD_ROLE_COLORS = {
  start: '#22C55E',
  hand: '#38BDF8',
  finish: '#EF4444',
  foot_only: '#A855F7',
  kneebar: '#F97316',
  halo: '#0B0F17',
  haloLight: '#FFFFFF',
} as const;

export interface ThemeColors {
  scheme: 'light' | 'dark';
  background: string;
  card: string;
  surface: string;
  text: string;
  mutedText: string;
  border: string;
  primary: string;
  danger: string;
  accentCta: string;
  tabBarBg: string;
  tabBarInactive: string;
  tabBarBorder: string;
  divider: string;
  statusIdle: string;
}

export const LIGHT_THEME_COLORS: ThemeColors = {
  scheme: 'light',
  background: '#F4F5F7',
  card: '#FFFFFF',
  surface: '#EEF0F4',
  text: '#0F172A',
  mutedText: '#6B7280',
  border: '#E5E7EB',
  primary: '#0284C7',
  danger: '#DC2626',
  accentCta: '#EC1C3E',
  tabBarBg: '#181A20',
  tabBarInactive: '#8E95A9',
  tabBarBorder: '#242731',
  divider: '#EAECEF',
  statusIdle: '#D9DCE3',
};

export const DARK_THEME_COLORS: ThemeColors = {
  scheme: 'dark',
  background: '#0B0F17',
  card: '#131A26',
  surface: '#1C2536',
  text: '#F8FAFC',
  mutedText: '#94A3B8',
  border: '#273248',
  primary: '#38BDF8',
  danger: '#EF4444',
  accentCta: '#EC1C3E',
  tabBarBg: '#181A20',
  tabBarInactive: '#8E95A9',
  tabBarBorder: '#242731',
  divider: '#222D42',
  statusIdle: '#2D3950',
};

export function useThemeColors(): ThemeColors {
  const colorScheme = useColorScheme();
  return colorScheme === 'dark' ? DARK_THEME_COLORS : LIGHT_THEME_COLORS;
}
