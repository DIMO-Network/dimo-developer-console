'use client';
import { FC } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { shortAddress } from '@/services/subjects/did';
import type { VehicleDetail } from '@/services/subjects/graph';
import { useUtcDate } from '@/hooks/useFreshnessText';
import { licenseHref } from '@/app/license/[tokenId]/licenseRoutes';

type Translate = ReturnType<typeof useTranslations<'vehicles'>>;

export const vehicleName = (vehicle: VehicleDetail, t: Translate) =>
  [vehicle.definition?.make, vehicle.definition?.model, vehicle.definition?.year]
    .filter(Boolean)
    .join(' ') || t('header.fallbackName', { tokenId: String(vehicle.tokenId) });

export const VehicleHeader: FC<{
  vehicle: VehicleDetail;
  otherLicenses: { tokenId: number; label: string }[];
}> = ({ vehicle, otherLicenses }) => {
  const t = useTranslations('vehicles');
  const { utcDate } = useUtcDate();
  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-title text-ink">{vehicleName(vehicle, t)}</h1>
          <span className="rounded-chip bg-control px-2 py-0.5 text-label text-muted">
            #{vehicle.tokenId}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-label text-muted">
          <span>
            {t.rich('header.owner', {
              short: shortAddress(vehicle.owner),
              address: (chunks) => (
                <span className="font-mono text-code text-fg">{chunks}</span>
              ),
            })}
          </span>
          <span>{t('header.minted', { date: utcDate(vehicle.mintedAt) })}</span>
        </div>
      </div>
      {otherLicenses.length > 0 && (
        <div className="flex flex-wrap items-center gap-2.5 text-label text-muted">
          <span>{t('header.alsoSharedWith')}</span>
          {otherLicenses.map((l) => (
            <Link
              key={l.tokenId}
              href={licenseHref(l.tokenId, 'vehicles', vehicle.tokenId)}
              className="text-ink underline transition-colors hover:text-muted"
            >
              {l.label}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
};
