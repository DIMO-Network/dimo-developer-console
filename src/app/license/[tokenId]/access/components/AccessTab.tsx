'use client';
import { Signers } from '@/app/license/[tokenId]/access/components/Signers/Signers';
import { DeveloperJwts } from '@/app/license/[tokenId]/access/components/DeveloperJwts/DeveloperJwts';
import { RedirectUris } from '@/app/license/[tokenId]/access/components/RedirectUris/RedirectUris';
import { useLicenseShell } from '@/app/license/[tokenId]/components/LicenseShellContext';

export const AccessTab = () => {
  const { license, refetch } = useLicenseShell();
  return (
    <>
      <Signers license={license} refetch={refetch} />
      <DeveloperJwts license={license} />
      <RedirectUris license={license} refetch={refetch} />
    </>
  );
};
