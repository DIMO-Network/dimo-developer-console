import type { NodeCloud } from '@/types/node';
import { NODES_ZONE } from '@/utils/featureFlags';

// The checks a node form makes before it asks node-control, which checks
// again. Each answers a code, worded as nodes validation.<field>.<code>.

/** Where node-control can put a node (the contract's regions). */
export const NODE_REGIONS: Record<NodeCloud, string[]> = {
  aws: ['us-east-1', 'us-east-2', 'us-west-2', 'eu-central-1', 'eu-west-1'],
  gcp: ['us-central1', 'us-east1', 'us-east4', 'europe-west1', 'europe-west3'],
};

export const NODE_ID_RE = /^[a-z][a-z0-9-]{1,18}[a-z0-9]$/;
const LABEL_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const GCP_PROJECT_RE = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_HOSTNAME = 200;
const MAX_EMAIL = 254;

export const validateNodeId = (value: string): 'required' | 'format' | null => {
  if (!value) return 'required';
  return NODE_ID_RE.test(value) ? null : 'format';
};

/** A full lowercase domain name, and nothing around it. */
export const isDomainName = (value: string): boolean => {
  const labels = value.split('.');
  return (
    value.length <= 253 &&
    labels.length > 1 &&
    labels.every((label) => LABEL_RE.test(label))
  );
};

/** The hostname in what was typed, or copied from an address bar. */
export const normalizeHostname = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/:\d+$/, '')
    .replace(/\.$/, '');

export const validateHostname = (
  value: string,
): 'required' | 'format' | 'tooShallow' | 'reserved' | null => {
  const hostname = normalizeHostname(value);
  if (!hostname) return 'required';
  const labels = hostname.split('.');
  if (hostname.length > MAX_HOSTNAME || !labels.every((label) => LABEL_RE.test(label))) {
    return 'format';
  }
  // DIMO's own domains, and the one nodes on DIMO's cloud answer at.
  const reserved = ['dimo.xyz', 'dimo.zone', NODES_ZONE].filter(Boolean);
  if (reserved.some((zone) => hostname === zone || hostname.endsWith(`.${zone}`))) {
    return 'reserved';
  }
  return labels.length < 3 ? 'tooShallow' : null;
};

export const validateGcpProject = (value: string): 'required' | 'format' | null => {
  if (!value) return 'required';
  return GCP_PROJECT_RE.test(value) ? null : 'format';
};

export const validateAwsAccountId = (value: string): 'format' | null =>
  !value || /^\d{12}$/.test(value) ? null : 'format';

export const validateEmail = (value: string): 'required' | 'format' | null => {
  const email = value.trim();
  if (!email) return 'required';
  return email.length <= MAX_EMAIL && EMAIL_RE.test(email) ? null : 'format';
};

/** Where a node on DIMO's cloud will answer, before it exists. */
export const managedHosts = (nodeId: string, zone: string): string[] =>
  ['dq', 'din', 'dauth', 'vt'].map((service) => `${service}.${nodeId}.${zone}`);
