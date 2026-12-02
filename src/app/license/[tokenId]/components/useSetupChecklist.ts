'use client';
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useFragment } from '@/gql';
import { SignerFragmentFragmentDoc } from '@/gql/graphql';
import type { IConfigurationListItem } from '@/actions/configurations';
import { useTeam } from '@/hooks/useTeam';
import { useLicenseSignerRegistry } from '@/hooks/useLicenseSignerRegistry';
import { fetchJson } from '@/utils/fetchJson';
import type { LicenseSignerRecord } from '@/types/team';
import { countApiKeys, setupProgress } from '../setupProgress';
import { useLicenseShell } from './LicenseShellContext';
import { useRedirectUris } from './redirectUriOverlay';

const NO_RECORDS = new Map<string, LicenseSignerRecord>();

export const useSetupChecklist = () => {
  const { tokenId, license, summary, isOwner } = useLicenseShell();
  const { signers, redirectURIs } = useFragment(SignerFragmentFragmentDoc, license);
  const { uris } = useRedirectUris(redirectURIs.nodes);
  const registry = useLicenseSignerRegistry(tokenId, isOwner);
  const { activeTeam, isLoading: teamLoading } = useTeam();
  // Same key and fetch as ConfigurationList, so the two share one cached list.
  const configs = useQuery({
    queryKey: ['configurations', summary.clientId],
    enabled: isOwner,
    queryFn: () =>
      fetchJson<IConfigurationListItem[]>(
        `/api/configurations?clientId=${encodeURIComponent(summary.clientId)}`,
      ),
  });

  const progress = useMemo(
    () =>
      setupProgress({
        tokenId,
        redirectUriCount: uris.length,
        // Without the registry (failed, or no team to read it for), every
        // Identity signer counts as a key.
        apiKeyCount: countApiKeys({
          signers: signers.nodes.map((n) => n.address),
          registry: registry.isLoaded ? registry.byAddress : NO_RECORDS,
        }),
        sharingLinkCount: configs.data?.length ?? 0,
      }),
    [tokenId, uris, signers.nodes, registry.isLoaded, registry.byAddress, configs.data],
  );

  // The registry query stays disabled with no team, so that settles it too.
  const registrySettled =
    registry.isLoaded || registry.isError || (!teamLoading && !activeTeam);
  const loaded = registrySettled && !configs.isPending;
  return { visible: isOwner && loaded && !progress.complete, progress };
};
