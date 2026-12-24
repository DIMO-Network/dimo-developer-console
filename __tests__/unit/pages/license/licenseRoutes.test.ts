import {
  defaultTab,
  licenseHref,
  tabFromPath,
  visibleTabs,
} from '@/app/license/[tokenId]/licenseRoutes';

describe('licenseRoutes', () => {
  it('builds hrefs', () => {
    expect(licenseHref(42, 'vehicles', 1234)).toBe('/license/42/vehicles/1234');
    expect(licenseHref('42', 'sharing', 'new')).toBe('/license/42/sharing/new');
    expect(licenseHref(42, 'api-keys')).toBe('/license/42/api-keys');
  });

  it('shows the vehicles tab to owners, and to members with data access', () => {
    expect(visibleTabs({ isMember: false, dataAccessEnabled: false })).toEqual([
      'vehicles',
      'sharing',
      'api-keys',
    ]);
    expect(visibleTabs({ isMember: true, dataAccessEnabled: false })).toEqual([
      'sharing',
      'api-keys',
    ]);
    expect(visibleTabs({ isMember: true, dataAccessEnabled: true })).toEqual([
      'vehicles',
      'sharing',
      'api-keys',
    ]);
  });

  it('defaults to the first visible tab', () => {
    expect(defaultTab({ isMember: true, dataAccessEnabled: false })).toBe('sharing');
    expect(defaultTab({ isMember: false, dataAccessEnabled: false })).toBe('vehicles');
  });

  it('reads the tab from a pathname', () => {
    expect(tabFromPath('/license/42/vehicles/1234')).toBe('vehicles');
    expect(tabFromPath('/license/42/sharing/cfg-1')).toBe('sharing');
    expect(tabFromPath('/license/42/api-keys')).toBe('api-keys');
    // Retired tabs (redirected): not a current tab.
    expect(tabFromPath('/license/42/access')).toBeNull();
    expect(tabFromPath('/license/42')).toBeNull();
    expect(tabFromPath('/license/42/details')).toBeNull();
  });
});
