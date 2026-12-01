// The @/hooks barrel loads next/cache and ESM-only wallet libraries, which jsdom can't run;
// this test only calls the pure visibleShortcuts.
jest.mock('@/hooks/useUser', () => ({
  useUser: jest.fn(),
}));
import { visibleShortcuts } from '@/app/app/list/components/View/View';

const hrefs = (isMember: boolean) => visibleShortcuts(isMember).map((s) => s.href);

describe('Home shortcuts', () => {
  it('shows owners every shortcut, none of them a standalone Vehicles', () => {
    expect(hrefs(false)).toEqual(['/licenses', '/connections', '/webhooks']);
  });

  it('hides owner-only pages from members', () => {
    expect(hrefs(true)).toEqual(['/licenses']);
  });
});
