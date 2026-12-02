'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useIdentityQuery } from '@/hooks/useIdentityQuery';
import { useCreditTracker } from '@/hooks/useCreditTracker';
import { useEventEmitter } from '@/hooks/useEventEmitter';
import { useGetDevJwts } from '@/hooks/useGetDevJwts';
import { licenseHref } from '../licenseRoutes';
import { GET_VEHICLE_COUNT_BY_CLIENT_ID } from '../vehicleCountQuery';
import { useVehiclesTabVisible } from '../useVehiclesTabVisible';

interface Props {
  tokenId: number;
  clientId: string;
}

export const HeaderStats = ({
  tokenId,
  clientId,
  isOwner,
}: Props & { isOwner: boolean }) => (
  <div className="license-header__stats">
    <VehicleCount tokenId={tokenId} clientId={clientId} />
    <span aria-hidden>·</span>
    <CreditsUsed tokenId={tokenId} clientId={clientId} isOwner={isOwner} />
  </div>
);

const VehicleCount = ({ tokenId, clientId }: Props) => {
  const t = useTranslations('license');
  const vehiclesVisible = useVehiclesTabVisible();
  const { data, loading } = useIdentityQuery(GET_VEHICLE_COUNT_BY_CLIENT_ID, {
    variables: { clientId },
  });
  if (loading) return <span>…</span>;
  if (!data) return <span>—</span>;
  const label = t('shell.stats.vehicles', { count: data.vehicles.totalCount });
  if (!vehiclesVisible) return <span>{label}</span>;
  return (
    <Link href={licenseHref(tokenId, 'vehicles')} className="license-header__stat-link">
      {label}
    </Link>
  );
};

const CreditsUsed = ({ tokenId, clientId, isOwner }: Props & { isOwner: boolean }) => {
  const t = useTranslations('license');
  const vehiclesVisible = useVehiclesTabVisible();
  const { getUsageByLicense } = useCreditTracker();
  // null until known: a failed lookup must not read as no usage.
  const [credits, setCredits] = useState<number | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const { eventData } = useEventEmitter<unknown>('developer-jwt-updated');
  const { isAuthenticatedAsDev, devJwts, refetch } = useGetDevJwts(clientId);

  useEffect(() => {
    const fetchUsage = async () => {
      try {
        const { numOfCreditsUsed } = await getUsageByLicense({
          licenseId: clientId as `0x${string}`,
          devJwt: devJwts[0].token,
        });
        setCredits(numOfCreditsUsed);
        setUnavailable(false);
      } catch (error: unknown) {
        console.error('Error fetching usage:', error);
        setCredits(null);
        setUnavailable(true);
      }
    };
    refetch();
    if (!isAuthenticatedAsDev) return;
    void fetchUsage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId, isAuthenticatedAsDev, eventData]);

  if (!isAuthenticatedAsDev) {
    const tokenTab = isOwner ? 'access' : vehiclesVisible ? 'vehicles' : null;
    return (
      <span className="license-header__stat">
        <span>—</span>
        {tokenTab ? (
          <Link
            href={licenseHref(tokenId, tokenTab)}
            className="license-header__stat-link"
          >
            {t('shell.stats.creditsNeedToken')}
          </Link>
        ) : (
          <span>{t('shell.stats.creditsNeedToken')}</span>
        )}
      </span>
    );
  }
  if (credits === null) {
    return (
      <span className="license-header__stat">
        <span>—</span>
        {unavailable && <span>{t('usage.unavailable')}</span>}
      </span>
    );
  }
  return (
    <Link
      href="https://dimo.org/pricing"
      target="_blank"
      className="license-header__stat-link"
    >
      {t('shell.stats.credits', { credits })}
    </Link>
  );
};
