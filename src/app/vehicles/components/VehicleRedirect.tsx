'use client';
import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { Loader } from '@/components/Loader';
import { useIdentityQuery } from '@/hooks/useIdentityQuery';
import { licenseHref } from '@/app/license/[tokenId]/licenseRoutes';
import { VEHICLE_DETAIL } from '@/app/license/[tokenId]/vehicles/[vehicleTokenId]/queries';
import { useReadyLicenses } from './useReadyLicenses';

export const VehicleRedirect = ({ tokenId }: { tokenId: string }) => {
  const t = useTranslations('vehicles');
  const router = useRouter();
  const searchParams = useSearchParams();
  const fromUrl = (searchParams.get('license') ?? '').toLowerCase();
  const licenses = useReadyLicenses();
  const vehicle = useIdentityQuery(VEHICLE_DETAIL, {
    variables: { tokenId: Number(tokenId) },
  });
  const loading = licenses.loading || vehicle.loading;
  const failed = !!licenses.error || !!vehicle.error;

  useEffect(() => {
    if (loading || failed) return;
    const grantees = new Set(
      vehicle.data?.vehicle?.sacds.nodes.map((n) => n.grantee.toLowerCase()),
    );
    const eligible = licenses.developerLicenses.filter(
      (l) => l.tokenId !== null && grantees.has(l.clientId.toLowerCase()),
    );
    const target =
      eligible.find((l) => l.clientId.toLowerCase() === fromUrl) ?? eligible[0];
    if (!target) {
      toast.error(t('redirect.notShared'));
      router.replace('/licenses');
      return;
    }
    const rest = new URLSearchParams(searchParams.toString());
    rest.delete('license');
    const query = rest.toString();
    router.replace(
      licenseHref(target.tokenId!, 'vehicles', tokenId) + (query ? `?${query}` : ''),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, failed, vehicle.data, licenses.developerLicenses]);

  if (failed) return <p>{t('list.licensesError')}</p>;
  return <Loader isLoading />;
};
