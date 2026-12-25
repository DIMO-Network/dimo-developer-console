import type { ReactNode } from 'react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import configuration from '@/config';
import { NewNodeGate } from '../NodesGate';

export const generateMetadata = async (): Promise<Metadata> => {
  const t = await getTranslations('nodes');
  return { title: t('metadata.newTitle', { appName: configuration.appName }) };
};

const NewNodeLayout = ({ children }: Readonly<{ children: ReactNode }>) => (
  <NewNodeGate>{children}</NewNodeGate>
);

export default NewNodeLayout;
