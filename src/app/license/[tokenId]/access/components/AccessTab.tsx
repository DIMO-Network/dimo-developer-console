'use client';
import { Signers } from '@/app/license/[tokenId]/access/components/Signers/Signers';
import { DeveloperJwts } from '@/app/license/[tokenId]/access/components/DeveloperJwts/DeveloperJwts';
import { RedirectUris } from '@/app/license/[tokenId]/access/components/RedirectUris/RedirectUris';
import { useLicenseShell } from '@/app/license/[tokenId]/components/LicenseShellContext';

export const AccessTab = () => {
  const { license, refetch } = useLicenseShell();
  return (
    <>
      {/* Setup order: API keys and developer JWTs are made for a redirect URI. */}
      <RedirectUris license={license} refetch={refetch} />
      <Signers license={license} refetch={refetch} />
      <DeveloperJwts license={license} />
    </>
  );
};
