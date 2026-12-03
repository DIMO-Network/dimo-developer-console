'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useFragment } from '@/gql';
import { SignerFragmentFragmentDoc } from '@/gql/graphql';
import { Signers } from '@/app/license/[tokenId]/api-keys/components/Signers/Signers';
import { DeveloperJwts } from '@/app/license/[tokenId]/api-keys/components/DeveloperJwts/DeveloperJwts';
import { useLicenseShell } from '@/app/license/[tokenId]/components/LicenseShellContext';
import { useRedirectUris } from '@/app/license/[tokenId]/components/redirectUriOverlay';
import { licenseHref } from '@/app/license/[tokenId]/licenseRoutes';

// What your server uses: its API keys and the developer JWTs made with them.
// JWTs are issued for a redirect URI, and those live on the Sharing tab, so an
// owner whose license has none is told why Copy and Generate are off.
export const ApiKeysTab = () => {
  const t = useTranslations('license');
  const { tokenId, license, isOwner, refetch } = useLicenseShell();
  const { redirectURIs } = useFragment(SignerFragmentFragmentDoc, license);
  const { uris } = useRedirectUris(redirectURIs.nodes);
  return (
    <>
      {isOwner && uris.length === 0 && (
        <p role="status" className="rounded-card bg-card p-4 text-body-sm text-muted">
          {t.rich('jwts.noRedirectUri', {
            sharingLink: (chunks) => (
              <Link
                href={licenseHref(tokenId, 'sharing')}
                className="text-ink underline underline-offset-2"
              >
                {chunks}
              </Link>
            ),
          })}
        </p>
      )}
      <Signers license={license} refetch={refetch} />
      <DeveloperJwts license={license} />
    </>
  );
};
