import type {
  FootRule,
  MatchRule,
  RouteType,
  StepLimb,
  StepRole,
} from '@/types/climbing';

export const DATABASE_NAME = 'aiking.db';
export const WALL_STORAGE_DIR = 'wall';
export const WALL_PRIMARY_ID = 1;
export const WALL_SECONDARY_ID = 2;
export const WALL_LEFT_ID = 3;
export const DEFAULT_WALL_NAME = 'Muro principale';
export const DEFAULT_SECONDARY_WALL_NAME = 'Muro secondario';
export const DEFAULT_LEFT_WALL_NAME = 'Muro sinistro';

export const DIMMING_OVERLAY_OPACITY = 0.42;

export function getDefaultFootRule(type: RouteType): FootRule {
  return type === 'boulder' ? 'obligated' : 'free';
}

export const ROUTE_TYPE_LABELS: Record<RouteType, string> = {
  boulder: 'Boulder',
  giro: 'Giro',
};

export const FOOT_RULE_LABELS: Record<FootRule, string> = {
  obligated: 'Piedi obbligati',
  free: 'Piedi liberi',
  marked_only: 'Solo segnati',
};

export const STEP_ROLE_LABELS: Record<StepRole, string> = {
  start: 'Partenza',
  hand: 'Presa',
  finish: 'Top',
  foot_only: 'Solo piede',
  kneebar: 'Kneebar',
};

export const STEP_LIMB_LABELS: Record<StepLimb, string> = {
  any: 'Libero',
  hand_dx: 'Mano destra',
  hand_sx: 'Mano sinistra',
  foot_dx: 'Piede destro',
  foot_sx: 'Piede sinistro',
};

export const STEP_LIMB_TAGS: Record<StepLimb, string> = {
  any: '',
  hand_dx: 'MDX',
  hand_sx: 'MSX',
  foot_dx: 'PDX',
  foot_sx: 'PSX',
};

export const MATCH_RULE_LABELS: Record<MatchRule, string> = {
  free: 'Libero',
  match: 'Accoppiamento',
  no_match: 'Vietato accoppiare',
};

export const MATCH_RULE_SYMBOLS: Record<MatchRule, string> = {
  free: '',
  match: '=',
  no_match: '≠',
};
