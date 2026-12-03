'use client';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { VehicleDetailsTable } from '@/app/license/[tokenId]/vehicles/components/VehicleDetailsTable';
import { VehicleSimulatorModal } from '@/app/app/list/components/VehicleSimulator/VehicleSimulatorModal';
import {
  useLicenseShell,
  useShellLicense,
} from '@/app/license/[tokenId]/components/LicenseShellContext';
import { useSetupChecklist } from '@/app/license/[tokenId]/components/useSetupChecklist';
import { GET_VEHICLE_COUNT_BY_CLIENT_ID } from '@/app/license/[tokenId]/vehicleCountQuery';
import { Section, SectionHeader } from '@/components/Section';
import { TextField } from '@/components/TextField';
import { DevJwtPrompt } from '@/components/DataAccess';
import { OwnerAction } from '@/components/OwnerOnly';
import { useLicenseDataAccess } from '@/hooks/useLicenseDataAccess';
import { useGetDevJwts } from '@/hooks/useGetDevJwts';
import { useIdentityQuery } from '@/hooks/useIdentityQuery';
import { useTeam } from '@/hooks/useTeam';
import { TEAM_DATA_ACCESS_ENABLED } from '@/utils/featureFlags';

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

const parseSearch = (raw: string): { owner?: string; tokenIdSearch: number | null } => {
  const s = raw.trim();
  if (/^\d+$/.test(s)) {
    // GraphQL Int: anything larger cannot be a token ID.
    return Number(s) <= 2147483647
      ? { tokenIdSearch: Number(s) }
      : { tokenIdSearch: null };
  }
  if (ADDRESS.test(s)) return { owner: s, tokenIdSearch: null };
  return { tokenIdSearch: null };
};

const Content = () => {
  const t = useTranslations('vehicles');
  const tLicense = useTranslations('license');
  const { tokenId } = useLicenseShell();
  const license = useShellLicense();
  const [search, setSearch] = useState('');
  const { isAuthenticatedAsDev, refetch: refetchJwts } = useGetDevJwts(license.clientId);
  const dataAccess = useLicenseDataAccess(license);
  const { visible: setupPending } = useSetupChecklist();
  const { data: count } = useIdentityQuery(GET_VEHICLE_COUNT_BY_CLIENT_ID, {
    variables: { clientId: license.clientId },
  });
  const awaitingSetup = setupPending && count?.vehicles.totalCount === 0;

  const filters = parseSearch(search);
  const invalidSearch =
    search.trim() !== '' && filters.owner === undefined && filters.tokenIdSearch === null;
  return (
    <Section>
      <SectionHeader title={t('list.sharedVehicles')}>
        <div className="flex flex-col gap-2 md:flex-row md:items-center">
          <TextField
            placeholder={t('list.searchPlaceholder')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            wrapperClassName="md:w-80"
            aria-label={t('list.searchLabel')}
          />
          <OwnerAction licenseOwner={license.owner ?? undefined}>
            <VehicleSimulatorModal clientId={license.clientId as `0x${string}`} />
          </OwnerAction>
        </div>
      </SectionHeader>
      {invalidSearch && (
        <p className="text-label text-muted">{t('list.invalidSearch')}</p>
      )}
      {/* A developer JWT is signed for a redirect URI: until the license has
          one, the setup checklist above asks for it instead. */}
      {license.firstRedirectURI &&
        (!isAuthenticatedAsDev || dataAccess.kind.startsWith('member-')) && (
          <DevJwtPrompt
            license={license}
            access={dataAccess}
            onSuccess={refetchJwts}
            message={t('list.jwtMessage')}
          />
        )}
      {awaitingSetup ? (
        <p className="text-body text-muted">{tLicense('vehiclesTab.emptyBeforeSetup')}</p>
      ) : (
        <div className="-mx-4 -mb-4">
          <VehicleDetailsTable
            // A new JWT remounts the rows so each Last seen cell asks again.
            key={`${license.clientId}:${filters.owner ?? ''}:${filters.tokenIdSearch ?? ''}:${isAuthenticatedAsDev}`}
            clientId={license.clientId}
            licenseTokenId={tokenId}
            owner={filters.owner}
            tokenIdSearch={filters.tokenIdSearch}
            showSources
            showLastSeen
          />
        </div>
      )}
    </Section>
  );
};

export const VehiclesTab = () => {
  const tCommon = useTranslations('common');
  const { isMember } = useTeam();
  if (isMember && !TEAM_DATA_ACCESS_ENABLED) {
    return (
      <Section>
        <p className="text-body text-fg">{tCommon('teamCopy.dataAccessUnavailable')}</p>
      </Section>
    );
  }
  return <Content />;
};
