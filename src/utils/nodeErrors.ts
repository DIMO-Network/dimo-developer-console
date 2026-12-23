import type { ErrorCode, Refusal } from '@/types/node';

// The one map from node-control's answers to copy (keys in the nodes area).
// Screens show these and never node-control's own message.

export type NodeAction =
  'create' | 'job' | 'destroy' | 'retire' | 'connect' | 'records-check' | 'update';

export interface NodeErrorLike {
  code: string;
  status: number;
  upstreamMessage?: string;
}

/** How long "Check now" stays off after a 429. */
export const RATE_LIMIT_COOLDOWN_MS = 60_000;

const ERROR_KEYS = {
  'unauthenticated': 'errors.signIn',
  'not-allowed': 'errors.notAllowed',
  'not-found': 'errors.notFound',
  'invalid': 'errors.invalid',
  'id-taken': 'errors.idTaken',
  'limit-reached': 'errors.limitReached',
  'wrong-state': 'errors.inProgress',
  'rate-limited': 'errors.rateLimited',
  'unavailable': 'errors.unavailable',
} satisfies Record<ErrorCode, string>;

// wrong-state means something else for each action.
const WRONG_STATE_KEYS = {
  'destroy:consent': 'errors.destroyConsent',
  'destroy:not-connected': 'errors.reconnectFirst',
  'destroy:paused': 'errors.runnerPaused',
  'destroy:busy': 'errors.busy',
  'job:paused': 'errors.resumeFirst',
  'job:delete-stopped': 'errors.deleteFirst',
  'retire': 'errors.cantRemove',
  'connect': 'errors.noConnectNeeded',
  'records-check': 'errors.recordsDone',
} as const;

export const NODE_ERROR_KEYS: Record<string, string> = {
  ...ERROR_KEYS,
  ...WRONG_STATE_KEYS,
  unconfigured: 'errors.unavailable',
  unreachable: 'errors.generic',
  generic: 'errors.generic',
};

export type DestroyRefusal = 'consent' | 'not-connected' | 'paused' | 'busy';

/** Why node-control wouldn't start a delete, from its fixed messages; null for any other error. */
export const destroyRefusalReason = (err: NodeErrorLike): DestroyRefusal | null => {
  if (err.code !== 'wrong-state') return null;
  const message = err.upstreamMessage ?? '';
  if (message.includes('not allowed in your account')) return 'consent';
  if (message.includes('not connected')) return 'not-connected';
  if (message.includes('runner paused')) return 'paused';
  return 'busy';
};

export const nodeErrorKey = (err: NodeErrorLike, action?: NodeAction): string => {
  // node-control's own 401, or the console proxy's SESSION_EXPIRED.
  if (err.status === 401) return ERROR_KEYS.unauthenticated;
  if (err.code === 'wrong-state') {
    switch (action) {
      case 'destroy':
        return WRONG_STATE_KEYS[`destroy:${destroyRefusalReason(err) ?? 'busy'}`];
      case 'job': {
        const message = err.upstreamMessage ?? '';
        if (message.includes('runner paused')) return WRONG_STATE_KEYS['job:paused'];
        return message.includes('delete stopped')
          ? WRONG_STATE_KEYS['job:delete-stopped']
          : ERROR_KEYS['wrong-state'];
      }
      case 'retire':
      case 'connect':
      case 'records-check':
        return WRONG_STATE_KEYS[action];
      default:
        return ERROR_KEYS['wrong-state'];
    }
  }
  return Object.hasOwn(NODE_ERROR_KEYS, err.code)
    ? NODE_ERROR_KEYS[err.code]
    : NODE_ERROR_KEYS.generic;
};

export const REFUSAL_KEYS = {
  'destroy-not-allowed': 'refusal.destroyNotAllowed',
  'release-floor': 'refusal.releaseFloor',
  'bad-signature': 'refusal.badSignature',
  'bad-image': 'refusal.badImage',
  'expired': 'refusal.expired',
  'bad-job': 'refusal.badJob',
} satisfies Record<Refusal, string>;

export const UNKNOWN_REFUSAL_KEY = 'refusal.unknown';
export const FOREIGN_LOCK_KEY = 'refusal.foreignLock';

/**
 * The copy for a run the runner refused. A lock held by a run outside DIMO
 * also arrives as bad-job; only the run's message tells it apart, and it is
 * the owner's to clear.
 */
export const refusalKey = (refusal: string, message?: string): string => {
  if (refusal === 'bad-job' && message?.includes('holds the lock')) {
    return FOREIGN_LOCK_KEY;
  }
  return Object.hasOwn(REFUSAL_KEYS, refusal)
    ? REFUSAL_KEYS[refusal as Refusal]
    : UNKNOWN_REFUSAL_KEY;
};
