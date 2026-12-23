import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Loader } from '@/components/Loader';
import configuration from '@/config';
import { NodesList } from './components/NodesList';

export const generateMetadata = async (): Promise<Metadata> => {
  const t = await getTranslations('nodes');
  return { title: t('metadata.listTitle', { appName: configuration.appName }) };
};

const NodesPage = () => (
  <Suspense fallback={<Loader isLoading />}>
    <NodesList />
  </Suspense>
);

export default NodesPage;
