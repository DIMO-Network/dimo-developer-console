import { installFakeBroadcastChannel } from '@/utils/__fixtures__/fakeBroadcastChannel';

type Mod = typeof import('@/utils/globalAccountSession');

const future = () => Math.floor(Date.now() / 1000) + 600;
const session = (over = {}) => ({
  email: 'a@b.co',
  role: 'owner',
  subOrganizationId: 'sub-1',
  token: 'tok',
  eKey: 'key-1',
  expiry: future(),
  hasPasskey: true,
  ...over,
});
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('globalAccountSession', () => {
  let fake: ReturnType<typeof installFakeBroadcastChannel>;
  let mod: Mod;

  // A fresh module per test: it holds one channel per tab.
  const load = () => {
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      mod = require('@/utils/globalAccountSession');
    });
  };

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    fake = installFakeBroadcastChannel();
    load();
  });
  afterEach(() => fake.restore());

  describe('readSession', () => {
    it('returns null when nothing is stored', () => {
      expect(mod.readSession()).toBeNull();
    });

    it.each([
      ['not JSON', '{'],
      ['no eKey', JSON.stringify({ ...session(), eKey: undefined })],
      ['a string expiry', JSON.stringify(session({ expiry: '9' }))],
    ])('returns null for a malformed entry (%s)', (_n, raw) => {
      localStorage.setItem(mod.SESSION_KEY, raw);
      expect(mod.readSession()).toBeNull();
    });

    // Before the console moved to accounts v2, a session had no hasPasskey (from
    // GET /v2/me), and the server keeps no account session for it either: it is
    // no session, and the person signs in again once.
    it('returns null for a session from before the move to accounts v2', () => {
      localStorage.setItem(
        mod.SESSION_KEY,
        JSON.stringify({ ...session(), hasPasskey: undefined }),
      );
      expect(mod.readSession()).toBeNull();
    });

    it('reads what writeSession stored', () => {
      const s = session();
      mod.writeSession(s);
      expect(mod.readSession()).toEqual(s);
    });
  });

  describe('writeSession', () => {
    it('stores the bundle and its key together in localStorage', () => {
      mod.writeSession(session());
      const stored = JSON.parse(localStorage.getItem(mod.SESSION_KEY)!);
      expect(stored).toMatchObject({ token: 'tok', eKey: 'key-1' });
      expect(sessionStorage.length).toBe(0);
      expect(localStorage.getItem('GlobalAccountEmbeddedKey')).toBeNull();
    });

    it('tells other tabs who signed in, and until when', async () => {
      const other = fake.otherTab();
      const s = session();
      mod.writeSession(s);
      await flush();
      expect(other.received).toEqual([
        {
          from: expect.any(String),
          event: { type: 'signed-in', subOrganizationId: 'sub-1', expiry: s.expiry },
        },
      ]);
    });

    it('does not hear its own announcement', async () => {
      const listener = jest.fn();
      mod.onSessionChange(listener);
      mod.writeSession(session());
      mod.clearSession();
      await flush();
      expect(listener).not.toHaveBeenCalled();
    });

    it('ignores messages carrying its own tab id', async () => {
      const listener = jest.fn();
      mod.onSessionChange(listener);
      const other = fake.otherTab();
      mod.writeSession(session());
      await flush();
      const { from } = other.received[0] as { from: string };
      other.post({ from, event: { type: 'signed-out' } });
      await flush();
      expect(listener).not.toHaveBeenCalled();
    });
  });

  describe('clearSession', () => {
    it('removes the session, the cached addresses, the signer proof mark and the old key', () => {
      mod.writeSession(session());
      localStorage.setItem(mod.RESOLVED_ACCOUNT_KEY, '{}');
      localStorage.setItem(mod.SIGNER_PROOF_KEY, '{}');
      localStorage.setItem('GlobalAccountEmbeddedKey', '"k"');
      sessionStorage.setItem(mod.LEGACY_TAB_SESSION_KEY, '{}');
      mod.clearSession();
      expect(localStorage.length).toBe(0);
      expect(sessionStorage.length).toBe(0);
    });

    it('tells other tabs it signed out', async () => {
      const other = fake.otherTab();
      mod.clearSession();
      await flush();
      expect(other.received).toEqual([
        { from: expect.any(String), event: { type: 'signed-out' } },
      ]);
    });
  });

  describe('onSessionChange', () => {
    it("hears another tab's sign-in and sign-out", async () => {
      const listener = jest.fn();
      mod.onSessionChange(listener);
      const other = fake.otherTab();
      const s = session({ subOrganizationId: 's2' });
      localStorage.setItem(mod.SESSION_KEY, JSON.stringify(s));
      other.post({
        from: 'x',
        event: { type: 'signed-in', subOrganizationId: 's2', expiry: s.expiry },
      });
      other.post({ from: 'x', event: { type: 'signed-out' } });
      await flush();
      expect(listener.mock.calls).toEqual([
        [{ type: 'signed-in', subOrganizationId: 's2', expiry: s.expiry }],
        [{ type: 'signed-out' }],
      ]);
    });

    // A BroadcastChannel message can arrive before the write it announces is
    // visible to this tab's localStorage. This tab re-reads every 5 ms, ten
    // times, then delivers anyway. Fake timers keep the clock; the fake channel
    // delivers on real microtasks, which advanceTimersByTimeAsync runs.
    describe('a sign-in announced before this tab can read it', () => {
      const announce = (other: ReturnType<typeof fake.otherTab>, expiry: number) =>
        other.post({
          from: 'x',
          event: { type: 'signed-in', subOrganizationId: 'sub-1', expiry },
        });
      const advance = (ms: number) => jest.advanceTimersByTimeAsync(ms);

      beforeEach(() => jest.useFakeTimers());
      afterEach(() => jest.useRealTimers());

      it('waits for the announced session before telling the listener', async () => {
        mod.writeSession(session({ token: 'tok-1' }));
        const tokens: (string | undefined)[] = [];
        mod.onSessionChange(() => tokens.push(mod.readSession()?.token));
        const other = fake.otherTab();
        const next = session({ token: 'tok-2', expiry: future() + 60 });
        announce(other, next.expiry);
        await advance(4);
        expect(tokens).toEqual([]);
        localStorage.setItem(mod.SESSION_KEY, JSON.stringify(next));
        await advance(1);
        expect(tokens).toEqual(['tok-2']);
      });

      it('tells the listener anyway after a few ms', async () => {
        const listener = jest.fn();
        mod.onSessionChange(listener);
        announce(fake.otherTab(), future() + 60);
        await advance(49);
        expect(listener).not.toHaveBeenCalled();
        await advance(1);
        expect(listener).toHaveBeenCalledTimes(1);
      });

      it('keeps the order of the events it holds back', async () => {
        const types: string[] = [];
        mod.onSessionChange((e) => types.push(e.type));
        const other = fake.otherTab();
        announce(other, future() + 60);
        other.post({ from: 'x', event: { type: 'signed-out' } });
        await advance(49);
        expect(types).toEqual([]);
        await advance(1);
        expect(types).toEqual(['signed-in', 'signed-out']);
      });

      it('drops a held event after unsubscribe', async () => {
        const listener = jest.fn();
        const off = mod.onSessionChange(listener);
        announce(fake.otherTab(), future() + 60);
        await advance(0);
        off();
        await advance(100);
        expect(listener).not.toHaveBeenCalled();
      });
    });

    it('stops after unsubscribe', async () => {
      const listener = jest.fn();
      const off = mod.onSessionChange(listener);
      off();
      fake.otherTab().post({ from: 'x', event: { type: 'signed-out' } });
      await flush();
      expect(listener).not.toHaveBeenCalled();
    });

    describe('without BroadcastChannel', () => {
      beforeEach(() => {
        fake.restore();
        delete (globalThis as { BroadcastChannel?: unknown }).BroadcastChannel;
        load();
      });

      it('falls back to the storage event', () => {
        const listener = jest.fn();
        const off = mod.onSessionChange(listener);
        const fire = (init: StorageEventInit) =>
          window.dispatchEvent(new StorageEvent('storage', init));
        fire({
          key: mod.SESSION_KEY,
          newValue: JSON.stringify(session({ subOrganizationId: 's3' })),
        });
        fire({ key: mod.SESSION_KEY, newValue: null });
        fire({ key: null });
        fire({ key: 'theme', newValue: 'dark' });
        expect(listener.mock.calls).toEqual([
          [{ type: 'signed-in', subOrganizationId: 's3', expiry: expect.any(Number) }],
          [{ type: 'signed-out' }],
          [{ type: 'signed-out' }],
        ]);
        off();
        fire({ key: null });
        expect(listener).toHaveBeenCalledTimes(3);
      });
    });
  });

  describe('dropTabSession', () => {
    const seedOld = () => {
      const old: Partial<ReturnType<typeof session>> = session();
      delete old.eKey;
      sessionStorage.setItem(mod.LEGACY_TAB_SESSION_KEY, JSON.stringify(old));
      sessionStorage.setItem(mod.RESOLVED_ACCOUNT_KEY, '{}');
    };

    it("drops a tab's old session without taking it or announcing anything", async () => {
      const other = fake.otherTab();
      seedOld();
      expect(mod.readSession()).toBeNull();
      expect(sessionStorage.length).toBe(0);
      await flush();
      expect(other.received).toEqual([]);
    });

    it('keeps the shared session', () => {
      const shared = session({ token: 'shared' });
      mod.writeSession(shared);
      seedOld();
      expect(mod.readSession()).toEqual(shared);
      expect(sessionStorage.length).toBe(0);
    });
  });

  describe('isLive', () => {
    it('is live through its expiry second and not after', () => {
      const s = session({ expiry: 100 });
      expect(mod.isLive(s, 100)).toBe(true);
      expect(mod.isLive(s, 101)).toBe(false);
      expect(mod.isLive(null, 0)).toBe(false);
    });
  });
});
