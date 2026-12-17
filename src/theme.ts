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
}

export const LIGHT_THEME_COLORS: ThemeColors = {
  scheme: 'light',
  background: '#F4F6F9',
  card: '#FFFFFF',
  surface: '#E9EEF5',
  text: '#0F172A',
  mutedText: '#475569',
  border: '#CBD5E1',
  primary: '#0284C7',
  danger: '#DC2626',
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
};

export function useThemeColors(): ThemeColors {
  const colorScheme = useColorScheme();
  return colorScheme === 'dark' ? DARK_THEME_COLORS : LIGHT_THEME_COLORS;
}
