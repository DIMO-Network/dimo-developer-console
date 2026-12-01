'use client';
import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { gql } from '@/gql';
import { Loader } from '@/components/Loader';
import { useIdentityQuery } from '@/hooks/useIdentityQuery';
import { licenseHref } from '@/app/license/[tokenId]/licenseRoutes';

const DEVELOPER_LICENSE_BY_CLIENT_ID_SUMMARY = gql(`
  query DeveloperLicenseByClientIdSummary($clientId: Address!) {
    developerLicense(by: {clientId: $clientId}) {
      tokenId
      alias
      clientId
    }
  }
`);

export const LicenseVehiclesRedirect = ({ clientId }: { clientId: string }) => {
  const t = useTranslations('vehicles');
  const router = useRouter();
  const { data, loading, error } = useIdentityQuery(
    DEVELOPER_LICENSE_BY_CLIENT_ID_SUMMARY,
    { variables: { clientId } },
  );
  const tokenId = data?.developerLicense?.tokenId;

  useEffect(() => {
    if (tokenId !== undefined) router.replace(licenseHref(tokenId, 'vehicles'));
  }, [tokenId, router]);

  if (loading || tokenId !== undefined) return <Loader isLoading />;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-body text-fg">
        {error ? t('list.licensesError') : t('redirect.licenseNotFound')}
      </p>
      <Link href="/licenses" className="text-body-sm text-ink underline">
        {t('list.goToLicenses')}
      </Link>
    </div>
  );
};
