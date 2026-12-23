import { getNavSections, getPageTitle } from '@/config/navigation';

describe('navigation', () => {
  const sections = getNavSections(true);
  const resources = sections.find((s) => s.labelKey === 'navigation.sections.resources')!;

  it('has no standalone Vehicles entry, since vehicles live in their license', () => {
    const all = sections.flatMap((s) => s.items);
    expect(all.find((i) => i.labelKey === 'navigation.items.vehicles')).toBeUndefined();
    expect(all.find((i) => i.link === '/vehicles')).toBeUndefined();
  });

  it('no longer offers a Data explorer entry anywhere', () => {
    const all = sections.flatMap((s) => s.items);
    expect(
      all.find((i) => i.labelKey === 'navigation.items.dataExplorer'),
    ).toBeUndefined();
    expect(all.find((i) => i.link === '/explorer')).toBeUndefined();
    expect(resources.items.map((i) => i.labelKey)).toEqual([
      'navigation.items.documentation',
      'navigation.items.apiStatus',
    ]);
  });

  it('hides Nodes unless showNodes', () => {
    const item = (options: { showNodes?: boolean }) =>
      getNavSections(true, options)
        .flatMap((s) => s.items)
        .filter((i) => !i.hidden)
        .find((i) => i.labelKey === 'navigation.items.nodes');
    expect(item({})).toBeUndefined();
    expect(item({ showNodes: false })).toBeUndefined();
    expect(item({ showNodes: true })?.link).toBe('/nodes');
  });

  it('titles the vehicle pages', () => {
    expect(getPageTitle('/license/42/vehicles/184223')).toBe(
      'navigation.pageTitles.vehicle',
    );
    expect(getPageTitle('/vehicles')).toBeUndefined();
    expect(getPageTitle('/vehicles/184223')).toBeUndefined();
    expect(getPageTitle('/explorer')).toBeUndefined();
  });

  it("hides owner-only pages from members of someone else's team", () => {
    const item = (labelKey: string, options: { isMember?: boolean }) =>
      getNavSections(true, options)
        .find((s) => s.labelKey === 'navigation.sections.workspace')!
        .items.find((i) => i.labelKey === labelKey);
    expect(item('navigation.items.webhooks', { isMember: true })?.hidden).toBe(true);
    expect(item('navigation.items.connections', { isMember: true })?.hidden).toBe(true);
    expect(item('navigation.items.webhooks', {})?.hidden).toBeFalsy();
    expect(item('navigation.items.connections', {})?.hidden).toBeFalsy();
  });
});
