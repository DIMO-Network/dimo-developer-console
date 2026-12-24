import { getTranslations } from 'next-intl/server';
import en from '../../../messages/en/nodes.json';
import type { Refusal } from '@/types/node';
import {
  destroyRefusalReason,
  NODE_ERROR_KEYS,
  nodeErrorKey,
  REFUSAL_KEYS,
  refusalKey,
  type NodeAction,
} from '@/utils/nodeErrors';

const message = (key: string) =>
  key.split('.').reduce<unknown>((node, part) => (node as never)?.[part], en);
const wrongState = (upstreamMessage = '') => ({
  code: 'wrong-state',
  status: 409,
  upstreamMessage,
});

const CODES: [string, number, string][] = [
  ['unauthenticated', 401, 'errors.signIn'],
  ['SESSION_EXPIRED', 401, 'errors.signIn'],
  ['not-allowed', 403, 'errors.notAllowed'],
  ['not-found', 404, 'errors.notFound'],
  ['invalid', 400, 'errors.invalid'],
  ['id-taken', 409, 'errors.idTaken'],
  ['limit-reached', 409, 'errors.limitReached'],
  ['rate-limited', 429, 'errors.rateLimited'],
  ['unavailable', 503, 'errors.unavailable'],
  ['unconfigured', 503, 'errors.unavailable'],
  ['unreachable', 502, 'errors.generic'],
  ['brand-new', 418, 'errors.generic'],
  ['constructor', 500, 'errors.generic'],
];
const REFUSALS = {
  'destroy-not-allowed': 'refusal.destroyNotAllowed',
  'release-floor': 'refusal.releaseFloor',
  'bad-signature': 'refusal.badSignature',
  'bad-image': 'refusal.badImage',
  'expired': 'refusal.expired',
  'bad-job': 'refusal.badJob',
} satisfies Record<Refusal, string>;
const CONSENT = 'delete is not allowed in your account';
const PAUSED = 'runner paused by the account owner';
// Word for word from node-control's internal/lifecycle: RequestDestroy, MsgKeyRotation.
const RUNNING = 'a job is running; delete the node when it has ended';
const NEW_KEY = 'update your connection: DIMO changed its job-signing key';

describe('nodeErrorKey', () => {
  it.each(CODES)('%s (%s) is %s', (code, status, key) => {
    expect(nodeErrorKey({ code, status })).toBe(key);
    expect(message(key)).toEqual(expect.any(String));
  });

  it.each([
    ['destroy', CONSENT, 'errors.destroyConsent'],
    ['destroy', 'node not connected', 'errors.reconnectFirst'],
    ['destroy', PAUSED, 'errors.runnerPaused'],
    ['destroy', 'a job is running', 'errors.busy'],
    ['destroy', RUNNING, 'errors.busy'],
    ['destroy', NEW_KEY, 'errors.updateFirst'],
    ['retire', '', 'errors.cantRemove'],
    ['connect', '', 'errors.noConnectNeeded'],
    ['records-check', '', 'errors.recordsDone'],
    ['job', '', 'errors.inProgress'],
    ['update', '', 'errors.inProgress'],
    ['create', '', 'errors.inProgress'],
    [undefined, '', 'errors.inProgress'],
  ])('wrong-state is mapped by action: %s "%s" is %s', (action, upstream, key) => {
    expect(nodeErrorKey(wrongState(upstream), action as NodeAction | undefined)).toBe(
      key,
    );
    expect(message(key)).toEqual(expect.any(String));
  });

  it.each([
    ['destroy', 'errors.deleteLimit'],
    ['retire', 'errors.deleteLimit'],
    ['connect', 'errors.changeLimit'],
    ['update', 'errors.changeLimit'],
    ['job', 'errors.hourLimit'],
    ['create', 'errors.hourLimit'],
    ['create-managed', 'errors.hourLimit'],
    ['records-check', 'errors.hourLimit'],
    [undefined, 'errors.hourLimit'],
  ] as const)('a 429 lasts as long as node-control says: %s', (action, key) => {
    const limited = (upstreamMessage?: string) =>
      nodeErrorKey({ code: 'rate-limited', status: 429, upstreamMessage }, action);
    expect(limited('too many requests for this node: try again in an hour')).toBe(key);
    expect(message(key)).toMatch(/ an hour\.$/);
    for (const shorter of ['records were checked moments ago', undefined]) {
      expect(limited(shorter)).toBe('errors.rateLimited');
    }
  });

  it.each(['create', 'job', 'destroy', 'retire', 'connect'] as const)(
    'any 401 is Sign in again, and limit-reached the limit, on %s',
    (action) => {
      for (const code of ['SESSION_EXPIRED', 'unauthenticated', 'wrong-state']) {
        expect(nodeErrorKey({ code, status: 401 }, action)).toBe('errors.signIn');
      }
      expect(nodeErrorKey({ code: 'limit-reached', status: 409 }, action)).toBe(
        'errors.limitReached',
      );
    },
  );

  it('limit-reached is worded by where the node would run', () => {
    const error = { code: 'limit-reached', status: 409, upstreamMessage: 'node limit' };
    expect(nodeErrorKey(error, 'create')).toBe('errors.limitReached');
    expect(nodeErrorKey(error, 'create-managed')).toBe('errors.managedLimit');
  });

  it('every key has copy', async () => {
    const t = await getTranslations('nodes');
    for (const key of Object.values(NODE_ERROR_KEYS)) {
      expect(t(key, { email: 'a@b.c', date: 'May 1' })).toEqual(expect.any(String));
    }
  });
});

describe('destroyRefusalReason', () => {
  it.each([
    [CONSENT, 'consent'],
    ['node not connected', 'not-connected'],
    [PAUSED, 'paused'],
    ['a job is running', 'busy'],
    [RUNNING, 'busy'],
    [NEW_KEY, 'outdated'],
  ])('"%s" is %s', (upstream, reason) => {
    expect(destroyRefusalReason(wrongState(upstream))).toBe(reason);
  });
  it('is null for any other error', () => {
    expect(destroyRefusalReason({ code: 'rate-limited', status: 429 })).toBeNull();
  });
});

describe('refusalKey', () => {
  it.each(Object.entries(REFUSALS))('%s is %s', (refusal, key) => {
    expect(refusalKey(refusal)).toBe(key);
    expect(REFUSAL_KEYS[refusal as Refusal]).toBe(key);
    expect(message(key)).toEqual(expect.any(String));
  });
  it('tells a lock held outside DIMO from a malformed job', () => {
    expect(refusalKey('bad-job', 'a nodectl run outside DIMO holds the lock')).toBe(
      'refusal.foreignLock',
    );
    expect(refusalKey('bad-job', 'flag -foo not allowed')).toBe('refusal.badJob');
    expect(refusalKey('expired', 'holds the lock')).toBe('refusal.expired');
  });
  it('falls back for an unknown refusal', () => {
    expect(refusalKey('warp')).toBe('refusal.unknown');
  });
});
