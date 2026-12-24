'use client';
import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter, useSearchParams } from 'next/navigation';
import { Loader } from '@/components/Loader';
import { licenseHref } from '@/app/license/[tokenId]/licenseRoutes';
import { useReadyLicenses } from './useReadyLicenses';

export const VehiclesRedirect = () => {
  const t = useTranslations('vehicles');
  const { replace } = useRouter();
  const fromUrl = (useSearchParams().get('license') ?? '').toLowerCase();
  const { developerLicenses, allLicenses, loading, error } = useReadyLicenses();

  const target =
    allLicenses.find((l) => l.clientId.toLowerCase() === fromUrl) ??
    (developerLicenses.length === 1 ? developerLicenses[0] : undefined);
  const destination =
    loading || error
      ? null
      : target?.tokenId
        ? licenseHref(target.tokenId, 'vehicles')
        : '/licenses';

  useEffect(() => {
    if (destination) replace(destination);
  }, [destination, replace]);

  if (error) return <p className="text-body text-fg">{t('list.licensesError')}</p>;
  return <Loader isLoading />;
};
