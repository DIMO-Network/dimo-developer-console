'use client';
import { createContext, useContext, useMemo } from 'react';
import { useFragment } from '@/gql';
import {
  SignerFragmentFragmentDoc,
  type DeveloperLicenseSummaryFragmentFragment,
  type GetLicenseShellQuery,
} from '@/gql/graphql';
import { LocalDeveloperLicense } from '@/types/webhook';

export type ShellLicense = NonNullable<GetLicenseShellQuery['developerLicense']>;

export interface LicenseShellValue {
  tokenId: number;
  license: ShellLicense;
  summary: DeveloperLicenseSummaryFragmentFragment;
  isOwner: boolean;
  refetch: () => Promise<void>;
  // The last breadcrumb step, after the alias, on a page below a tab.
  setTrail: (label: string | null) => void;
}

const LicenseShellContext = createContext<LicenseShellValue | null>(null);

export const LicenseShellProvider = LicenseShellContext.Provider;

export const useLicenseShell = (): LicenseShellValue => {
  const value = useContext(LicenseShellContext);
  if (!value) throw new Error('useLicenseShell is used outside the license shell');
  return value;
};

// The shell's license in the shape the vehicle and data-access code takes.
export const useShellLicense = (): LocalDeveloperLicense => {
  const { license, summary } = useLicenseShell();
  const { signers, redirectURIs } = useFragment(SignerFragmentFragmentDoc, license);
  return useMemo(
    () =>
      new LocalDeveloperLicense({
        alias: summary.alias,
        clientId: summary.clientId,
        tokenId: summary.tokenId,
        owner: summary.owner,
        redirectURIs,
        signers,
      }),
    [summary, redirectURIs, signers],
  );
};
