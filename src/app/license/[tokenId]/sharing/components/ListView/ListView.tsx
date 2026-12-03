'use client';

import { useTranslations } from 'next-intl';
import { Section, SectionHeader } from '@/components/Section';
import { ConfigurationList } from '@/app/license/[tokenId]/sharing/components/ConfigurationList';
import { Button } from '@/components/Button';
import { useRouter } from 'next/navigation';
import { OwnerAction } from '@/components/OwnerOnly';
import { licenseHref } from '@/app/license/[tokenId]/licenseRoutes';
import { useLicenseShell } from '@/app/license/[tokenId]/components/LicenseShellContext';

export const ListView = () => {
  const t = useTranslations('configurator');
  const { tokenId, summary } = useLicenseShell();
  const router = useRouter();

  return (
    // The tab names the feature, so the card needs no title of its own: what a
    // sharing configuration is for, and the button that makes one.
    <Section>
      <SectionHeader>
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
      <div className="-mx-4 -mb-4">
        <ConfigurationList
          clientId={summary.clientId}
          tokenId={tokenId}
          owner={summary.owner}
        />
      </div>
    </Section>
  );
};

export default ListView;
