'use client';
import { useEffect, useRef } from 'react';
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
  const navRef = useRef<HTMLElement>(null);

  // On a phone the bar is wider than the screen and scrolls sideways: bring
  // the current tab into view, without scrolling the page.
  useEffect(() => {
    const nav = navRef.current;
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !active || nav.scrollWidth <= nav.clientWidth) return;
    const left = active.offsetLeft - nav.offsetLeft;
    if (
      left < nav.scrollLeft ||
      left + active.offsetWidth > nav.scrollLeft + nav.clientWidth
    )
      nav.scrollLeft = left - 3;
  }, [current]);
  const labels: Record<LicenseTab, string> = {
    vehicles: t('shell.tabs.vehicles'),
    sharing: t('shell.tabs.sharing'),
    branding: t('shell.tabs.branding'),
    access: t('shell.tabs.access'),
  };

  return (
    <nav ref={navRef} className="license-tabs" aria-label={t('shell.tabsLabel')}>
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
