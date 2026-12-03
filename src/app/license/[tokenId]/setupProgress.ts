import type { LicenseSignerRecord } from '@/types/team';
import { CONSOLE_KEY_NOTE } from './api-keys/components/Signers/consoleAccessCopy';
import { licenseHref } from './licenseRoutes';

export const countApiKeys = ({
  signers,
  registry,
}: {
  signers: string[];
  registry: Map<string, LicenseSignerRecord>;
}): number =>
  signers.filter((address) => {
    const record = registry.get(address.toLowerCase());
    return record?.kind !== 'MEMBER' && record?.note !== CONSOLE_KEY_NOTE;
  }).length;

export type SetupStepId = 'redirectUri' | 'apiKey' | 'sharingLink';

export interface SetupStep {
  id: SetupStepId;
  done: boolean;
  required: boolean;
  href: string;
}

export const setupProgress = ({
  tokenId,
  redirectUriCount,
  apiKeyCount,
  sharingLinkCount,
}: {
  tokenId: number;
  redirectUriCount: number;
  apiKeyCount: number;
  sharingLinkCount: number;
}): {
  steps: SetupStep[];
  requiredDone: number;
  requiredTotal: number;
  complete: boolean;
} => {
  const steps: SetupStep[] = [
    {
      id: 'redirectUri',
      done: redirectUriCount > 0,
      required: true,
      href: licenseHref(tokenId, 'sharing'),
    },
    {
      id: 'apiKey',
      done: apiKeyCount > 0,
      required: true,
      href: licenseHref(tokenId, 'api-keys'),
    },
    {
      id: 'sharingLink',
      done: sharingLinkCount > 0,
      required: false,
      href: licenseHref(tokenId, 'sharing', 'new'),
    },
  ];
  const required = steps.filter((s) => s.required);
  const requiredDone = required.filter((s) => s.done).length;
  return {
    steps,
    requiredDone,
    requiredTotal: required.length,
    complete: requiredDone === required.length,
  };
};
