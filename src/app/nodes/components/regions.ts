import type { NodeCloud } from '@/types/node';
import { NODE_REGIONS } from '@/utils/nodeValidation';

const withLabels = (ids: string[]) =>
  ids.map((id) => ({ id, labelKey: `regions.${id}` }));

/** Where node-control can put a node. The id is never translated; the place is. */
export const REGIONS: Record<NodeCloud, { id: string; labelKey: string }[]> = {
  aws: withLabels(NODE_REGIONS.aws),
  gcp: withLabels(NODE_REGIONS.gcp),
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

/** The message key of a region's place, or null for one this build doesn't know. */
export const regionLabelKey = (id: string): string | null =>
  Object.values(REGIONS)
    .flat()
    .find((region) => region.id === id)?.labelKey ?? null;
