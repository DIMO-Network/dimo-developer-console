import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { VehiclesTab } from './components/VehiclesTab';
import configuration from '@/config';

export const generateMetadata = async (): Promise<Metadata> => {
  const t = await getTranslations('license');
  return { title: t('details.metadataTitle', { appName: configuration.appName }) };
};

const LicenseVehiclesPage = () => <VehiclesTab />;
export default LicenseVehiclesPage;
