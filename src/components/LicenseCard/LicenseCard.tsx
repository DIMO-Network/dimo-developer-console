import { useFormatter, useTranslations } from 'next-intl';
import { FragmentType, gql, useFragment } from '@/gql';
import { Card } from '@/components/Card';
import classNames from 'classnames';
import { Anchor } from '@/components/Anchor';
import Link from 'next/link';
import { useIdentityQuery } from '@/hooks/useIdentityQuery';
import { useQuery as useRestQuery } from '@tanstack/react-query';
import { BubbleLoader } from '@/components/BubbleLoader';
import { ContentCopyIcon, WarningAmberIcon } from '@/components/Icons';
import { GET_VEHICLE_COUNT_BY_CLIENT_ID } from '@/app/license/[tokenId]/vehicleCountQuery';
import type { IConfigurationListItem } from '@/actions/configurations';
import { fetchJson } from '@/utils/fetchJson';
import { toast } from 'sonner';
import { useRouter } from 'next/navigation';

import '@/components/Button/Button.css';
import './LicenseCard.css';
import { licenseHref } from '@/app/license/[tokenId]/licenseRoutes';
import { useVehiclesTabVisible } from '@/app/license/[tokenId]/useVehiclesTabVisible';

export const DEVELOPER_LICENSE_SUMMARY_FRAGMENT = gql(`
  fragment DeveloperLicenseSummaryFragment on DeveloperLicense {
    alias
    tokenId
    clientId
    owner
  }
`);

const DIMO_LOGIN_BASE =
  process.env.NEXT_PUBLIC_VERCEL_ENV === 'production'
    ? 'https://login.dimo.org'
    : 'https://login.dev.dimo.org';

export const LicenseCard = (props: {
  license: FragmentType<typeof DEVELOPER_LICENSE_SUMMARY_FRAGMENT>;
  className?: string;
}) => {
  const license = useFragment(DEVELOPER_LICENSE_SUMMARY_FRAGMENT, props.license);
  const router = useRouter();
  const t = useTranslations('common');
  const format = useFormatter();
  const vehiclesVisible = useVehiclesTabVisible();
  const { data: vehicleData, loading: vehicleLoading } = useIdentityQuery(
    GET_VEHICLE_COUNT_BY_CLIENT_ID,
    {
      variables: { clientId: license.clientId },
    },
  );

  // A GET rather than the server action: the cards on a page load side by side
  // instead of queueing one after another.
  const {
    data: configs,
    isPending: sharingLinkLoading,
    isError: sharingLinkFailed,
  } = useRestQuery({
    queryKey: ['configurations', license.clientId],
    queryFn: () =>
      fetchJson<IConfigurationListItem[]>(
        `/api/configurations?clientId=${encodeURIComponent(license.clientId)}`,
      ),
    enabled: Boolean(license.clientId),
  });
  const configCount = configs?.length ?? null;
  const sharingLink = configs?.[0]?.id
    ? `${DIMO_LOGIN_BASE}/?configurationId=${configs[0].id}`
    : null;

  const vehicleCount = vehicleData?.vehicles?.totalCount ?? 0;
  const hasVehicles = vehicleCount > 0;

  return (
    <Card
      className={classNames('license-card cursor-pointer', props.className)}
      onClick={() => router.push(`/license/${license.tokenId}`)}
    >
      <div className="content">
        {/* Header */}
        <div className="flex w-full flex-row items-start justify-between gap-3">
          <p className="title min-w-0 wrap-break-word">{license.alias}</p>
          <span className="license-card-token-id">#{license.tokenId}</span>
        </div>

        {/* Stats */}
        <div className="flex flex-row flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <div className="flex flex-col gap-1">
            <span className="text-label text-muted">
              {t('licenseCard.vehiclesConnected')}
            </span>
            {vehicleLoading ? (
              <BubbleLoader isLoading isSmall />
            ) : !vehiclesVisible ? (
              <span className="license-card-metric">{format.number(vehicleCount)}</span>
            ) : (
              <Anchor
                href={licenseHref(license.tokenId, 'vehicles')}
                className="license-card-metric"
                onClick={(e) => e.stopPropagation()}
              >
                {format.number(vehicleCount)}
              </Anchor>
            )}
          </div>

          {!vehicleLoading && !hasVehicles && (
            <div className="flex flex-row items-center gap-1.5 pb-1 text-label text-muted">
              <WarningAmberIcon className="h-4 w-4 text-warning" />
              {t('licenseCard.noVehicles')}
            </div>
          )}
        </div>

        {/* Sharing link */}
        {sharingLinkLoading ? (
          <BubbleLoader isLoading isSmall />
        ) : sharingLinkFailed ? (
          <span className="text-label text-muted">
            {t('licenseCard.sharingUnavailable')}
          </span>
        ) : configCount !== null && configCount > 1 ? (
          <Anchor
            href={licenseHref(license.tokenId, 'sharing')}
            className="license-card-link"
            onClick={(e) => e.stopPropagation()}
          >
            {t('licenseCard.configurations', { count: configCount })}
          </Anchor>
        ) : sharingLink ? (
          <button
            onClick={(e) => {
              e.stopPropagation();
              navigator.clipboard.writeText(sharingLink);
              toast.success(t('licenseCard.sharingCopied'));
            }}
            className="license-card-link"
            title={sharingLink}
          >
            <ContentCopyIcon className="h-4 w-4 shrink-0" />
            {t('licenseCard.sharingLink')}
          </button>
        ) : (
          <Anchor
            href={licenseHref(license.tokenId, 'sharing')}
            className="license-card-link"
            onClick={(e) => e.stopPropagation()}
          >
            {t('licenseCard.notConfigured')}
          </Anchor>
        )}

        {/* CTA */}
        <Link
          href={`/license/${license.tokenId}`}
          className="button secondary w-full"
          onClick={(e) => e.stopPropagation()}
        >
          <span className="content">{t('licenseCard.details')}</span>
        </Link>
      </div>
    </Card>
  );
};
