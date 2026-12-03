export type LicenseTab = 'vehicles' | 'sharing' | 'branding' | 'access';

export const LICENSE_TABS: readonly LicenseTab[] = [
  'vehicles',
  'sharing',
  'branding',
  'access',
];

interface TabAccess {
  isMember: boolean;
  dataAccessEnabled: boolean;
}

export const licenseHref = (
  tokenId: number | string,
  tab: LicenseTab,
  ...rest: (string | number)[]
): string => ['/license', tokenId, tab, ...rest].join('/');

export const visibleTabs = ({ isMember, dataAccessEnabled }: TabAccess): LicenseTab[] =>
  LICENSE_TABS.filter((tab) => tab !== 'vehicles' || !isMember || dataAccessEnabled);

export const defaultTab = (access: TabAccess): LicenseTab => visibleTabs(access)[0];

const TAB_PATH = /^\/license\/[^/]+\/(vehicles|sharing|branding|access)(\/|$)/;

export const tabFromPath = (pathname: string): LicenseTab | null =>
  (pathname.match(TAB_PATH)?.[1] as LicenseTab | undefined) ?? null;
