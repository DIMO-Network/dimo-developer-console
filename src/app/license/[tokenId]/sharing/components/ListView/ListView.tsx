'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { ConfigurationList } from '@/app/license/[tokenId]/sharing/components/ConfigurationList';
import { RedirectUris } from '@/app/license/[tokenId]/sharing/components/RedirectUris/RedirectUris';
import { Brand } from '@/app/license/[tokenId]/sharing/components/Brand/Brand';
import { Button } from '@/components/Button';
import { Section, SectionHeader } from '@/components/Section';
import { OwnerAction } from '@/components/OwnerOnly';
import { licenseHref } from '@/app/license/[tokenId]/licenseRoutes';
import { useLicenseShell } from '@/app/license/[tokenId]/components/LicenseShellContext';

// Everything a vehicle owner sees when they share with this license: the
// sharing configurations, then what each one is made from (the redirect URIs
// it sends people back to, and the brands it shows).
export const ListView = () => {
  const t = useTranslations('configurator');
  const { tokenId, summary, license, refetch } = useLicenseShell();
  const router = useRouter();

  return (
    <>
      <Section>
        <SectionHeader title={t('list.title')}>
          <OwnerAction licenseOwner={summary.owner}>
            <Button
              variant="primary"
              className="shrink-0 self-start whitespace-nowrap px-4 md:self-auto"
              onClick={() => router.push(licenseHref(tokenId, 'sharing', 'new'))}
            >
              {t('list.newConfiguration')}
            </Button>
          </OwnerAction>
        </SectionHeader>
        <p className="max-w-prose text-body-sm text-muted">
          {t.rich('list.intro', {
            docsLink: (chunks) => (
              <a
                href="https://www.dimo.org/docs/build/building-with-tools/client-sdk-dimo-connect"
                target="_blank"
                rel="noopener noreferrer"
                className="text-ink underline underline-offset-2"
              >
                {chunks}
              </a>
            ),
          })}
        </p>
        <div className="-mx-4 -mb-4">
          <ConfigurationList
            clientId={summary.clientId}
            tokenId={tokenId}
            owner={summary.owner}
          />
        </div>
      </Section>
      <RedirectUris license={license} refetch={refetch} />
      <Brand license={license} />
    </>
  );
};

export default ListView;
