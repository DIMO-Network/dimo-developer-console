'use client';
import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter, useSearchParams } from 'next/navigation';
import { Loader } from '@/components/Loader';
import { licenseHref } from '@/app/license/[tokenId]/licenseRoutes';
import { useReadyLicenses } from './useReadyLicenses';

export const VehiclesRedirect = () => {
  const t = useTranslations('vehicles');
  const router = useRouter();
  const fromUrl = (useSearchParams().get('license') ?? '').toLowerCase();
  const { developerLicenses, loading, error } = useReadyLicenses();

  useEffect(() => {
    if (loading || error) return;
    const target =
      developerLicenses.find((l) => l.clientId.toLowerCase() === fromUrl) ??
      (developerLicenses.length === 1 ? developerLicenses[0] : undefined);
    router.replace(
      target?.tokenId ? licenseHref(target.tokenId, 'vehicles') : '/licenses',
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, error, developerLicenses, fromUrl]);

  if (error) return <p>{t('list.licensesError')}</p>;
  return <Loader isLoading />;
};
