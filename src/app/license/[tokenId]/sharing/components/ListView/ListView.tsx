'use client';

import { useTranslations } from 'next-intl';
import { PageSubtitle } from '@/components/PageSubtitle';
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
    <div className="flex flex-col gap-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <PageSubtitle subtitle={t('list.subtitle')} />
        <OwnerAction licenseOwner={summary.owner}>
          <Button
            variant="primary"
            className="shrink-0 whitespace-nowrap px-4"
            onClick={() => router.push(licenseHref(tokenId, 'sharing', 'new'))}
          >
            {t('list.newConfiguration')}
          </Button>
        </OwnerAction>
      </div>
      <p className="mb-4 text-body-sm text-muted">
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
      <ConfigurationList
        clientId={summary.clientId}
        tokenId={tokenId}
        owner={summary.owner}
      />
    </div>
  );
};

export default ListView;
