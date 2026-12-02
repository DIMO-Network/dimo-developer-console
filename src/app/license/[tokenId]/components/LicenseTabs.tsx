'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useTeam } from '@/hooks/useTeam';
import { TEAM_DATA_ACCESS_ENABLED } from '@/utils/featureFlags';
import { licenseHref, tabFromPath, visibleTabs, type LicenseTab } from '../licenseRoutes';

export const LicenseTabs = ({ tokenId }: { tokenId: number }) => {
  const t = useTranslations('license');
  const pathname = usePathname();
  const { isMember } = useTeam();
  const current = tabFromPath(pathname);
  const labels: Record<LicenseTab, string> = {
    vehicles: t('shell.tabs.vehicles'),
    sharing: t('shell.tabs.sharing'),
    branding: t('shell.tabs.branding'),
    access: t('shell.tabs.access'),
  };

  return (
    <nav className="license-tabs" aria-label={t('shell.tabsLabel')}>
      {visibleTabs({ isMember, dataAccessEnabled: TEAM_DATA_ACCESS_ENABLED }).map(
        (tab) => (
          <Link
            key={tab}
            href={licenseHref(tokenId, tab)}
            aria-current={tab === current ? 'page' : undefined}
            className={`license-tab${tab === current ? ' license-tab--active' : ''}`}
          >
            {labels[tab]}
          </Link>
        ),
      )}
    </nav>
  );
};
