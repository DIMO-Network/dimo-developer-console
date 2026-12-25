import type { ErrorCode, Refusal } from '@/types/node';

// The one map from node-control's answers to copy (keys in the nodes area).
// Screens show these and never node-control's own message.

export type NodeAction =
  | 'create'
  | 'create-managed'
  | 'job'
  | 'destroy'
  | 'retire'
  | 'connect'
  | 'records-check'
  | 'update';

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
  'destroy:outdated': 'errors.updateFirst',
  'destroy:busy': 'errors.busy',
  'job:paused': 'errors.resumeFirst',
  'job:delete-stopped': 'errors.deleteFirst',
  'job:halted': 'errors.releaseHalted',
  'job:newer': 'errors.newerRelease',
  'job:removing': 'errors.beingRemoved',
  'retire': 'errors.cantRemove',
  'connect': 'errors.noConnectNeeded',
  'records-check': 'errors.recordsDone',
} as const;

// What there is to say about a limit by the hour besides that, by action.
const HOUR_LIMIT_KEYS: Partial<Record<NodeAction, string>> = {
  destroy: 'errors.deleteLimit',
  retire: 'errors.deleteLimit',
  connect: 'errors.changeLimit',
  update: 'errors.changeLimit',
};

export const NODE_ERROR_KEYS: Record<string, string> = {
  ...ERROR_KEYS,
  ...WRONG_STATE_KEYS,
  'limit-reached:month': 'errors.monthlyLimit',
  'limit-reached:managed': 'errors.managedLimit',
  'rate-limited:delete': 'errors.deleteLimit',
  'rate-limited:change': 'errors.changeLimit',
  'rate-limited:hour': 'errors.hourLimit',
  'unconfigured': 'errors.unavailable',
  'unreachable': 'errors.generic',
  'generic': 'errors.generic',
};

/**
 * The first day another managed node can be made, where the limit is on how
 * many were made in 30 days; null for the one on how many there are.
 */
export const nextCreateDay = (err: NodeErrorLike): string | null =>
  err.code === 'limit-reached'
    ? (/ in 30 days.* from (\d{4}-\d{2}-\d{2}) on/.exec(err.upstreamMessage ?? '')?.[1] ??
      null)
    : null;

const JOB_REASONS = [
  ['runner paused', 'job:paused'],
  ['delete stopped', 'job:delete-stopped'],
  ['release was halted', 'job:halted'],
  ['already ran a newer release', 'job:newer'],
  ['is being removed', 'job:removing'],
] as const;

export type DestroyRefusal = 'consent' | 'not-connected' | 'paused' | 'outdated' | 'busy';

/** Why node-control wouldn't start a delete, from its fixed messages; null for any other error. */
export const destroyRefusalReason = (err: NodeErrorLike): DestroyRefusal | null => {
  if (err.code !== 'wrong-state') return null;
  const message = err.upstreamMessage ?? '';
  if (message.includes('not allowed in your account')) return 'consent';
  if (message.includes('not connected')) return 'not-connected';
  if (message.includes('runner paused')) return 'paused';
  // Its runner doesn't trust DIMO's new signing key, and would never take it.
  if (message.includes('update your connection')) return 'outdated';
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
        const reason = JOB_REASONS.find(([part]) => message.includes(part))?.[1];
        return reason ? WRONG_STATE_KEYS[reason] : ERROR_KEYS['wrong-state'];
      }
      case 'retire':
      case 'connect':
      case 'records-check':
        return WRONG_STATE_KEYS[action];
      default:
        return ERROR_KEYS['wrong-state'];
    }
  }
  if (nextCreateDay(err)) return NODE_ERROR_KEYS['limit-reached:month'];
  // It can be DIMO's own limit, and deleting a node frees no place for a month.
  if (err.code === 'limit-reached' && action === 'create-managed') {
    return NODE_ERROR_KEYS['limit-reached:managed'];
  }
  if (err.code === 'rate-limited') {
    // node-control says how long: these words, or it is a minute at most.
    if (!err.upstreamMessage?.includes('try again in an hour')) {
      return ERROR_KEYS['rate-limited'];
    }
    return (action && HOUR_LIMIT_KEYS[action]) ?? NODE_ERROR_KEYS['rate-limited:hour'];
  }
  return Object.hasOwn(NODE_ERROR_KEYS, err.code)
    ? NODE_ERROR_KEYS[err.code]
    : NODE_ERROR_KEYS.generic;
};

// Why node-control refuses a value, by the field and what it says about it. The
// last one of a field, without words, is for a reason this build doesn't know.
const INVALID_KEYS: Record<string, [part: string, key: string][]> = {
  nodeId: [['', 'validation.nodeId.format']],
  region: [['', 'validation.region']],
  hostname: [
    ['used by another node', 'validation.hostname.taken'],
    ['a name below your domain', 'validation.hostname.tooShallow'],
    ['a domain of your own', 'validation.hostname.reserved'],
    ['a lowercase hostname', 'validation.hostname.format'],
  ],
  gcpProject: [['project id is required', 'validation.gcpProject.format']],
  awsAccountId: [['12 digits', 'validation.awsAccountId.format']],
  notifyEmail: [['only letters, digits', 'validation.notifyEmail.plain']],
  mode: [['not available yet', 'errors.managedUnavailable']],
};
export const INVALID_KEY = 'validation.refused';
export const INVALID_REASONS = Object.values(INVALID_KEYS).flatMap((reasons) =>
  reasons.map(([, key]) => key),
);

/** The copy for a value node-control refused. */
export const invalidKey = (field: string, message = ''): string =>
  (Object.hasOwn(INVALID_KEYS, field) &&
    INVALID_KEYS[field].find(([part]) => message.includes(part))?.[1]) ||
  INVALID_KEY;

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
