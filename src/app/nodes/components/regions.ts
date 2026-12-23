import type { NodeCloud } from '@/types/node';

const REGION_IDS: Record<NodeCloud, string[]> = {
  aws: ['us-east-1', 'us-east-2', 'us-west-2', 'eu-central-1', 'eu-west-1'],
  gcp: ['us-central1', 'us-east1', 'us-east4', 'europe-west1', 'europe-west3'],
};

const withLabels = (ids: string[]) =>
  ids.map((id) => ({ id, labelKey: `regions.${id}` }));

/** Where node-control can put a node. The id is never translated; the place is. */
export const REGIONS: Record<NodeCloud, { id: string; labelKey: string }[]> = {
  aws: withLabels(REGION_IDS.aws),
  gcp: withLabels(REGION_IDS.gcp),
};

export const DEFAULT_REGION: Record<NodeCloud, string> = {
  aws: 'us-east-2',
  gcp: 'us-central1',
};

/** Brand names, the same in every language. */
export const CLOUD_NAMES: Record<NodeCloud, string> = {
  aws: 'AWS',
  gcp: 'Google Cloud',
};
