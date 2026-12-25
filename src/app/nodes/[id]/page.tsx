import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import configuration from '@/config';
import { NODE_ID_RE } from '@/utils/nodeValidation';
import { NodeView } from './components/NodeView';

interface Props {
  params: Promise<{ id: string }>;
}

export const generateMetadata = async ({ params }: Props): Promise<Metadata> => {
  const { id } = await params;
  const t = await getTranslations('nodes');
  const { appName } = configuration;
  return {
    title: NODE_ID_RE.test(id)
      ? `${id} | ${appName}`
      : t('metadata.listTitle', { appName }),
  };
};

const NodePage = async ({ params }: Props) => (
  <NodeView id={decodeURIComponent((await params).id)} />
);

export default NodePage;
