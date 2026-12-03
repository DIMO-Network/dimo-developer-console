'use client';
import { Signers } from '@/app/license/[tokenId]/api-keys/components/Signers/Signers';
import { DeveloperJwts } from '@/app/license/[tokenId]/api-keys/components/DeveloperJwts/DeveloperJwts';
import { useLicenseShell } from '@/app/license/[tokenId]/components/LicenseShellContext';

// What your server uses: its API keys and the developer JWTs made with them.
// The redirect URIs JWTs are issued for live on the Sharing tab.
export const ApiKeysTab = () => {
  const { license, refetch } = useLicenseShell();
  return (
    <>
      <Signers license={license} refetch={refetch} />
      <DeveloperJwts license={license} />
    </>
  );
};
