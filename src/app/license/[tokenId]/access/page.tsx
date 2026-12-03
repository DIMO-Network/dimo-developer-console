import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AccessTab } from './components/AccessTab';
import configuration from '@/config';

export const generateMetadata = async (): Promise<Metadata> => {
  const t = await getTranslations('license');
  return { title: t('details.metadataTitle', { appName: configuration.appName }) };
};

const LicenseAccessPage = () => <AccessTab />;
export default LicenseAccessPage;
