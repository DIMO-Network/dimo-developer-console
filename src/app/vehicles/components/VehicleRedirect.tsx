'use client';
import { useEffect, useRef } from 'react';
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
  const { replace } = useRouter();
  const searchParams = useSearchParams();
  const fromUrl = (searchParams.get('license') ?? '').toLowerCase();
  const numeric = /^\d+$/.test(tokenId);
  const licenses = useReadyLicenses();
  const vehicle = useIdentityQuery(VEHICLE_DETAIL, {
    variables: { tokenId: Number(tokenId) },
    skip: !numeric,
  });
  const loading = licenses.loading || vehicle.loading;
  const failed = !!licenses.error || !!vehicle.error;

  const exists = numeric && !!vehicle.data?.vehicle;
  const grantees = new Set(
    vehicle.data?.vehicle?.sacds.nodes.map((n) => n.grantee.toLowerCase()),
  );
  const eligible = licenses.developerLicenses.filter(
    (l) => l.tokenId !== null && grantees.has(l.clientId.toLowerCase()),
  );
  const target =
    eligible.find((l) => l.clientId.toLowerCase() === fromUrl) ?? eligible[0];
  const rest = new URLSearchParams(searchParams.toString());
  rest.delete('license');
  const query = rest.toString();
  const destination =
    loading || failed
      ? null
      : target
        ? licenseHref(target.tokenId!, 'vehicles', tokenId) + (query ? `?${query}` : '')
        : '/licenses';

  // t changes identity between renders; the notice must show once per destination.
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!destination || handled.current === destination) return;
    handled.current = destination;
    if (destination === '/licenses') {
      toast.error(exists ? t('redirect.notShared') : t('page.notFound', { tokenId }));
    }
    replace(destination);
  }, [destination, replace, t, exists, tokenId]);

  if (licenses.error) {
    return <p className="text-body text-fg">{t('list.licensesError')}</p>;
  }
  if (vehicle.error) return <p className="text-body text-fg">{t('page.loadFailed')}</p>;
  return <Loader isLoading />;
};
