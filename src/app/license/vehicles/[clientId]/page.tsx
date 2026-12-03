import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { LicenseVehiclesRedirect } from '@/app/vehicles/components/LicenseVehiclesRedirect';
import configuration from '@/config';

export const generateMetadata = async (): Promise<Metadata> => {
  const t = await getTranslations('license');
  return { title: t('vehicles.metadataTitle', { appName: configuration.appName }) };
};

const LicenseVehiclesPage = async ({
  params,
}: {
  params: Promise<{ clientId: string }>;
}) => {
  const { clientId } = await params;
  return <LicenseVehiclesRedirect clientId={clientId} />;
};
export default LicenseVehiclesPage;
