const flags = { NODES_MANAGED_ENABLED: true };
jest.mock('@/utils/featureFlags', () => ({
  get NODES_MANAGED_ENABLED() {
    return flags.NODES_MANAGED_ENABLED;
  },
}));
// Next's own throws, so nothing after it runs.
const redirect = jest.fn((path: string) => {
  throw new Error(`redirect ${path}`);
});
jest.mock('next/navigation', () => ({ redirect: (path: string) => redirect(path) }));
jest.mock('@/app/nodes/new/managed/components/ManagedSetup', () => ({
  ManagedSetup: () => null,
}));

import Page from '@/app/nodes/new/managed/page';

describe("the form for a node on DIMO's cloud", () => {
  it('shows where such nodes can be made', () => {
    flags.NODES_MANAGED_ENABLED = true;
    expect(Page()).toBeTruthy();
    expect(redirect).not.toHaveBeenCalled();
  });

  it('leads back to the choice where they can not, also by its address', () => {
    flags.NODES_MANAGED_ENABLED = false;
    expect(() => Page()).toThrow('redirect /nodes/new');
  });
});
