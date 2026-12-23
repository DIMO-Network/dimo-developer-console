import type { NodeCloud } from '@/types/node';

// What nodectl reports while a run goes on (dimo-node, cmd/nodectl: the last
// component of each of program.go's phaseGroups, then the checks). nodectl is
// the source of truth; a step missing here still shows, by its raw id.
const CREATE_ON_ANY_CLOUD = [
  'cloud-dependencies',
  'operators',
  'infra',
  'certificates',
  'apps',
  'verify',
  'smoke',
];

export const CREATE_STEPS: Record<NodeCloud, string[]> = {
  aws: ['kube-cluster', ...CREATE_ON_ANY_CLOUD],
  gcp: CREATE_ON_ANY_CLOUD,
};
export const UPGRADE_STEPS = ['snapshot', 'refresh', 'crds', 'apply', 'verify', 'smoke'];
export const DESTROY_STEPS = ['destroy'];

const LABELLED_STEPS = new Set([...CREATE_STEPS.aws, ...UPGRADE_STEPS, ...DESTROY_STEPS]);

/** The message key of a step's name, or null: show the raw id then. */
export const stepLabelKey = (step: string): string | null =>
  LABELLED_STEPS.has(step) ? `steps.${step}` : null;

// The pages from "Deploy a node" to a running node, as message keys.
export const MANAGED_STEPS = ['wizard.where', 'wizard.nameRegion', 'wizard.deploy'];
export const BYO_STEPS = [
  'wizard.where',
  'wizard.cloudHostname',
  'wizard.records',
  'wizard.connect',
  'wizard.deploy',
];
