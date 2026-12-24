'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useTeam } from '@/hooks/useTeam';
import { TEAM_DATA_ACCESS_ENABLED } from '@/utils/featureFlags';
import { useLicenseShell } from './components/LicenseShellContext';
import { defaultTab, licenseHref } from './licenseRoutes';

const LicensePage = () => {
  const router = useRouter();
  const { tokenId } = useLicenseShell();
  const { isMember, isLoading } = useTeam();

  useEffect(() => {
    // A member's default tab depends on their team, so wait for it.
    if (isLoading) return;
    router.replace(
      licenseHref(
        tokenId,
        defaultTab({ isMember, dataAccessEnabled: TEAM_DATA_ACCESS_ENABLED }),
      ),
    );
  }, [router, tokenId, isMember, isLoading]);

  return null;
};
export default LicensePage;
