'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import * as Sentry from '@sentry/nextjs';
import { deleteConfiguration, IConfigurationListItem } from '@/actions/configurations';
import { fetchJson } from '@/utils/fetchJson';
import { Button } from '@/components/Button';
import { Table } from '@/components/Table';
import { toast } from 'sonner';
import { OwnerAction } from '@/components/OwnerOnly';
import { configurationLink } from '@/app/license/[tokenId]/sharing/utils/configuration';
import { licenseHref } from '@/app/license/[tokenId]/licenseRoutes';

interface Props {
  clientId: string;
  tokenId: number;
  /** The license's on-chain owner: the only team owner who may change it. */
  owner?: string;
  /** The license's redirect URIs now, to flag a configuration whose URI was removed. */
  redirectUris?: readonly string[];
}

const ENTRY_STATE_COMPONENTS: Record<string, string> = {
  EMAIL_INPUT: 'LoginWithDimo',
  VEHICLE_MANAGER: 'ShareVehiclesWithDimo',
  ADVANCED_TRANSACTION: 'ExecuteAdvancedTransactionWithDimo',
};

export const ConfigurationList = ({ clientId, tokenId, owner, redirectUris }: Props) => {
  const t = useTranslations('configurator');
  const tCommon = useTranslations('common');
  const router = useRouter();
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  // Same key as the license cards, so the two share one cached list.
  const {
    data: configs,
    isPending,
    isError,
    isFetching,
    error,
    refetch,
  } = useQuery({
    queryKey: ['configurations', clientId],
    queryFn: () =>
      fetchJson<IConfigurationListItem[]>(
        `/api/configurations?clientId=${encodeURIComponent(clientId)}`,
      ),
  });

  useEffect(() => {
    if (error) Sentry.captureException(error);
  }, [error]);

  const handleDelete = async (id: string) => {
    try {
      await deleteConfiguration({ id });
    } catch (error) {
      Sentry.captureException(error);
      toast.error(t('table.deleteFailed'));
      return;
    }
    setPendingDeleteId(null);
    await refetch();
  };

  if (isError) {
    return (
      <div className="flex flex-col items-center gap-3 py-12">
        <p role="alert" className="text-center text-body-sm text-negative">
          {t('table.loadError')}
        </p>
        <Button variant="secondary" loading={isFetching} onClick={() => void refetch()}>
          {tCommon('actions.retry')}
        </Button>
      </div>
    );
  }

  if (isPending) {
    return (
      <p className="py-12 text-center text-body-sm text-muted">{t('table.loading')}</p>
    );
  }

  if (configs.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-muted">
        <p className="mb-4">{t('table.empty')}</p>
        <OwnerAction licenseOwner={owner}>
          <Button onClick={() => router.push(licenseHref(tokenId, 'sharing', 'new'))}>
            {t('table.createFirst')}
          </Button>
        </OwnerAction>
      </div>
    );
  }

  const entryStateLabel = (entryState: string): string => {
    const component = ENTRY_STATE_COMPONENTS[entryState];
    return component ? t(`components.${component}`) : entryState;
  };

  // A configuration whose redirect URI is no longer on the license can't send
  // anyone back, so it is flagged where the URI is shown.
  const uriRemoved = (uri: string) => !!redirectUris && !redirectUris.includes(uri);
  const renderUri = (uri: string) => (
    <>
      {uri}
      {uriRemoved(uri) && (
        <span className="mt-1 block break-normal text-label text-negative">
          {t('table.uriNotOnLicense')}
        </span>
      )}
    </>
  );
  // undefined: a console-api too old to say; '' is the workspace default.
  const brandLabel = (brand: string | undefined) =>
    brand === undefined ? undefined : brand || t('form.brand.default');

  // The actions column re-renders with pendingDeleteId, so the inline delete
  // confirm swaps in per row. break-normal/nowrap undo the cell's break-all so
  // a squeezed row scrolls instead of breaking button labels mid-word.
  const renderActions = (config: IConfigurationListItem) => (
    <div className="flex flex-wrap gap-2 break-normal">
      {pendingDeleteId === config.id ? (
        <>
          <Button variant="destructive" onClick={() => void handleDelete(config.id)}>
            {tCommon('actions.confirm')}
          </Button>
          <Button variant="secondary" onClick={() => setPendingDeleteId(null)}>
            {tCommon('actions.cancel')}
          </Button>
        </>
      ) : (
        <>
          <Button
            variant="secondary"
            onClick={() => router.push(licenseHref(tokenId, 'sharing', config.id))}
          >
            {tCommon('actions.edit')}
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              const url = configurationLink(config.id);
              navigator.clipboard.writeText(url);
              toast.success(t('table.linkCopied'));
            }}
          >
            {t('table.copyLink')}
          </Button>
          <OwnerAction licenseOwner={owner}>
            <Button
              variant="destructive-ghost"
              onClick={() => setPendingDeleteId(config.id)}
            >
              {tCommon('actions.delete')}
            </Button>
          </OwnerAction>
        </>
      )}
    </div>
  );

  // Type, redirect URI and brand get their own columns once the card is wide
  // enough (a container query: the sidebar decides the card's width, not the
  // window); narrower, they sit under the name, which then has the row.
  return (
    <div className="@container w-full overflow-x-auto">
      <Table
        // The shared cell breaks anywhere (break-all, for long ids); names and
        // component labels wrap at words, with a gutter before the next column.
        columns={[
          {
            label: t('table.name'),
            name: 'configuration_name',
            className: 'pr-4',
            render: (config: IConfigurationListItem) => {
              const brand = brandLabel(config.brand_name);
              return (
                <>
                  <span className="break-normal">
                    {config.configuration_name || t('table.untitled')}
                  </span>
                  <span className="mt-1 flex flex-col gap-0.5 text-label text-muted @3xl:hidden">
                    <span className="break-normal">
                      {entryStateLabel(config.entry_state)}
                    </span>
                    {config.redirect_uri && <span>{renderUri(config.redirect_uri)}</span>}
                    {brand && (
                      <span className="break-normal">
                        {t('form.brand.label')}: {brand}
                      </span>
                    )}
                  </span>
                </>
              );
            },
          },
          {
            label: t('table.component'),
            name: 'entry_state',
            className: 'hidden pr-4 text-muted @3xl:table-cell',
            render: (config: IConfigurationListItem) => (
              <span className="break-normal">{entryStateLabel(config.entry_state)}</span>
            ),
          },
          {
            label: t('form.connection.redirectUri'),
            name: 'redirect_uri',
            className: 'hidden pr-4 @3xl:table-cell',
            render: (config: IConfigurationListItem) =>
              config.redirect_uri ? renderUri(config.redirect_uri) : '—',
          },
          {
            label: t('form.brand.label'),
            name: 'brand_name',
            className: 'hidden pr-4 break-normal @3xl:table-cell',
            render: (config: IConfigurationListItem) =>
              brandLabel(config.brand_name) ?? '—',
          },
          { label: t('table.actions'), name: 'id', render: renderActions },
        ]}
        data={configs}
      />
    </div>
  );
};
