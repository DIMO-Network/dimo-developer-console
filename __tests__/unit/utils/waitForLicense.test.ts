import type { QueryClient } from '@tanstack/react-query';
import * as Sentry from '@sentry/nextjs';
import { fetchIdentity } from '@/services/identityApi';
import * as generated from '@/gql/graphql';
import {
  LICENSE_LIST_QUERIES,
  LICENSE_NAME_QUERIES,
  waitForLicense,
  type IndexedLicense,
} from '@/utils/waitForLicense';

jest.mock('@sentry/nextjs', () => ({
  captureException: jest.fn(),
  captureMessage: jest.fn(),
}));

jest.mock('@/services/identityApi', () => ({ fetchIdentity: jest.fn() }));

// Each entry is one Identity answer, in order: a license, null (not indexed
// yet) or an Error (Identity's "not found", or a failed request). The last
// entry repeats.
const identityAnswers = (answers: Array<IndexedLicense | null | Error>) => {
  let call = 0;
  (fetchIdentity as jest.Mock).mockImplementation(async () => {
    const answer = answers[Math.min(call++, answers.length - 1)];
    if (answer instanceof Error) throw answer;
    return { developerLicense: answer };
  });
};

const fakeQueryClient = () => {
  const invalidateQueries = jest.fn(async () => undefined);
  return {
    queryClient: { invalidateQueries } as unknown as QueryClient,
    invalidateQueries,
  };
};

const license = { tokenId: 7, alias: 'fleet' };
const exists = (l: IndexedLicense | null) => !!l;
const REFRESH = ['GetAllLicensesForList'];

// What the refetch reached, by query key: only the named Identity queries.
const refreshed = (invalidateQueries: jest.Mock) => {
  expect(invalidateQueries).toHaveBeenCalledTimes(1);
  const [{ predicate }] = invalidateQueries.mock.calls[0];
  const matches = (queryKey: unknown[]) => predicate({ queryKey });
  return { matches };
};

describe('the license queries a change refetches', () => {
  // A renamed query would silently stop being refetched: every name must be an
  // operation codegen generated.
  it.each([...new Set([...LICENSE_LIST_QUERIES, ...LICENSE_NAME_QUERIES])])(
    '%s is a real Identity operation',
    (name) => {
      expect(generated).toHaveProperty(`${name}Document`);
    },
  );
});

describe('waitForLicense', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('polls Identity until the license is indexed, then refetches what is on screen', async () => {
    identityAnswers([null, null, license]);
    const { queryClient, invalidateQueries } = fakeQueryClient();
    const result = waitForLicense(queryClient, 7, exists, {
      refresh: REFRESH,
      intervalMs: 1000,
    });

    await jest.advanceTimersByTimeAsync(1000);
    expect(invalidateQueries).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1000);

    await expect(result).resolves.toBe('synced');
    expect(fetchIdentity).toHaveBeenCalledTimes(3);
    expect(fetchIdentity).toHaveBeenCalledWith(expect.anything(), { tokenId: 7 });
    // The license list, in any variables; nothing else on the page.
    const { matches } = refreshed(invalidateQueries);
    expect(matches(['identity', 'GetAllLicensesForList', { owner: '0x1' }])).toBe(true);
    expect(matches(['identity', 'GetVehicleDetail', { tokenId: 1 }])).toBe(false);
    expect(matches(['template', 'GetAllLicensesForList'])).toBe(false);
  });

  it("treats Identity's not-found, or a failed request, as not indexed yet", async () => {
    identityAnswers([new Error('not found'), new Error('502'), license]);
    const { queryClient, invalidateQueries } = fakeQueryClient();
    const result = waitForLicense(queryClient, 7, exists, {
      refresh: REFRESH,
      intervalMs: 1000,
    });
    await jest.advanceTimersByTimeAsync(2000);
    await expect(result).resolves.toBe('synced');
    expect(invalidateQueries).toHaveBeenCalledTimes(1);
  });

  it('waits for the predicate, not just for the license to exist', async () => {
    identityAnswers([license, license, { ...license, alias: 'renamed' }]);
    const { queryClient } = fakeQueryClient();
    const result = waitForLicense(queryClient, 7, (l) => l?.alias === 'renamed', {
      refresh: REFRESH,
      intervalMs: 1000,
    });
    await jest.advanceTimersByTimeAsync(2000);
    await expect(result).resolves.toBe('synced');
    expect(fetchIdentity).toHaveBeenCalledTimes(3);
  });

  it('gives the dialog back after the foreground wait and refetches when it lands', async () => {
    const answers: Array<IndexedLicense | null> = [null];
    identityAnswers(answers);
    const { queryClient, invalidateQueries } = fakeQueryClient();
    const result = waitForLicense(queryClient, 7, exists, {
      refresh: REFRESH,
      intervalMs: 1000,
      foregroundMs: 5000,
      backgroundMs: 60000,
    });

    await jest.advanceTimersByTimeAsync(5000);
    await expect(result).resolves.toBe('pending');
    expect(invalidateQueries).not.toHaveBeenCalled();

    answers[0] = license;
    await jest.advanceTimersByTimeAsync(1000);
    expect(
      refreshed(invalidateQueries).matches(['identity', 'GetAllLicensesForList']),
    ).toBe(true);
  });

  it('stops polling and reports it when Identity never catches up', async () => {
    identityAnswers([null]);
    const { queryClient, invalidateQueries } = fakeQueryClient();
    const result = waitForLicense(queryClient, 7, exists, {
      refresh: REFRESH,
      intervalMs: 1000,
      foregroundMs: 2000,
      backgroundMs: 10000,
    });
    await jest.advanceTimersByTimeAsync(2000);
    await expect(result).resolves.toBe('pending');

    await jest.advanceTimersByTimeAsync(20000);
    const calls = (fetchIdentity as jest.Mock).mock.calls.length;
    await jest.advanceTimersByTimeAsync(20000);
    expect((fetchIdentity as jest.Mock).mock.calls.length).toBe(calls);
    expect(invalidateQueries).not.toHaveBeenCalled();
    expect(Sentry.captureMessage).toHaveBeenCalledWith(
      expect.stringContaining('never caught up'),
      expect.objectContaining({ extra: expect.objectContaining({ tokenId: 7 }) }),
    );
  });

  it('never rejects when the refetch itself fails', async () => {
    identityAnswers([license]);
    const { queryClient, invalidateQueries } = fakeQueryClient();
    invalidateQueries.mockRejectedValueOnce(new Error('boom'));
    await expect(
      waitForLicense(queryClient, 7, exists, { refresh: REFRESH }),
    ).resolves.toBe('synced');
    expect(Sentry.captureException).toHaveBeenCalled();
  });
});
