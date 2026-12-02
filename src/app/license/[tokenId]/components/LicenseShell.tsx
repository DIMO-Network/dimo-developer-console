'use client';
import { use, useCallback, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { gql, useFragment } from '@/gql';
import { DeveloperLicenseSummaryFragmentFragmentDoc } from '@/gql/graphql';
import { useIdentityQuery } from '@/hooks/useIdentityQuery';
import { useIsLicenseOwner } from '@/hooks/useIsLicenseOwner';
import { Loader } from '@/components/Loader';
import { IDENTITY_INDEX_DELAY_MS } from '@/utils/identityOverlay';
import { RedirectUriOverlayProvider } from './redirectUriOverlay';
import { LicenseHeader } from './LicenseHeader';
import { LicenseTabs } from './LicenseTabs';
import { SetupChecklist } from './SetupChecklist';
import {
  LicenseShellProvider,
  type LicenseShellValue,
  type ShellLicense,
} from './LicenseShellContext';
import './LicenseShell.css';

const GET_LICENSE_SHELL = gql(`
  query GetLicenseShell($tokenId: Int!) {
    developerLicense(by:{tokenId:$tokenId}) {
      ...DeveloperLicenseSummaryFragment
      ...SignerFragment
      ...RedirectUriFragment
      ...DeveloperJwtsFragment
      ...BrandFragment
      ...UserConfigurationFragment
    }
  }
`);

interface Props {
  params: Promise<{ tokenId: string }>;
  children: ReactNode;
}

export const LicenseShell = ({ params, children }: Props) => {
  const t = useTranslations('license');
  const tVehicles = useTranslations('vehicles');
  const tokenId = Number(use(params).tokenId);
  const { data, loading, error, refetch } = useIdentityQuery(GET_LICENSE_SHELL, {
    variables: { tokenId },
  });

  // Identity indexes a change seconds after the chain confirms it.
  const delayedRefetch = useCallback(
    () =>
      new Promise<void>((resolve, reject) => {
        setTimeout(() => {
          refetch()
            .then(() => resolve())
            .catch(reject);
        }, IDENTITY_INDEX_DELAY_MS);
      }),
    [refetch],
  );

  if (loading) {
    return (
      <div className="license-shell">
        <Loader isLoading={true} />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="license-shell">
        <p>{t('details.loadError')}</p>
      </div>
    );
  }

  if (!data?.developerLicense) {
    return (
      <div className="license-shell flex flex-col gap-2">
        <p className="text-body text-fg">{tVehicles('redirect.licenseNotFound')}</p>
        <Link href="/licenses" className="text-body-sm text-ink underline">
          {tVehicles('list.goToLicenses')}
        </Link>
      </div>
    );
  }

  return (
    // Above the tabs so a pending URI change survives a tab switch; keyed so it
    // never carries over to another license.
    <RedirectUriOverlayProvider key={tokenId} refetch={delayedRefetch}>
      <ShellContent
        tokenId={tokenId}
        license={data.developerLicense}
        refetch={delayedRefetch}
      >
        {children}
      </ShellContent>
    </RedirectUriOverlayProvider>
  );
};

const ShellContent = ({
  tokenId,
  license,
  refetch,
  children,
}: {
  tokenId: number;
  license: ShellLicense;
  refetch: () => Promise<void>;
  children: ReactNode;
}) => {
  const summary = useFragment(DeveloperLicenseSummaryFragmentFragmentDoc, license);
  const isOwner = useIsLicenseOwner(summary);
  const [trail, setTrail] = useState<string | null>(null);

  const value = useMemo<LicenseShellValue>(
    () => ({ tokenId, license, summary, isOwner, refetch, setTrail }),
    [tokenId, license, summary, isOwner, refetch],
  );

  return (
    <LicenseShellProvider value={value}>
      <div className="license-shell">
        <LicenseHeader trail={trail} />
        <SetupChecklist />
        <LicenseTabs tokenId={tokenId} />
        <div className="license-tab-content">{children}</div>
      </div>
    </LicenseShellProvider>
  );
};
