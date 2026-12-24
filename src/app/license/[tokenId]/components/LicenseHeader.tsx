'use client';
import { useState } from 'react';
import { PencilIcon } from '@heroicons/react/16/solid';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { CopyableRow } from '@/components/CopyableRow';
import { WorkspaceNameModal } from '@/components/WorkspaceNameModal';
import { HeaderStats } from './HeaderStats';
import { useLicenseShell } from './LicenseShellContext';

export const LicenseHeader = ({ trail }: { trail: string | null }) => {
  const t = useTranslations('license');
  const { tokenId, summary, isOwner } = useLicenseShell();
  const [isRenameOpen, setIsRenameOpen] = useState(false);
  const name = summary.alias ?? t('details.fallbackName', { tokenId });

  return (
    <div className="license-header">
      <nav
        aria-label={t('breadcrumbLabel')}
        className="flex items-center gap-1.5 text-label text-muted"
      >
        <Link href="/licenses" className="transition-colors hover:text-ink">
          {t('breadcrumbLicenses')}
        </Link>
        <span>/</span>
        {trail === null ? (
          <span className="text-ink">{name}</span>
        ) : (
          <>
            <Link
              href={`/license/${tokenId}`}
              className="transition-colors hover:text-ink"
            >
              {name}
            </Link>
            <span>/</span>
            <span className="text-ink">{trail}</span>
          </>
        )}
      </nav>
      <div className="license-header__identity">
        <span className="license-header__name">{name}</span>
        <span className="license-header__token-id">#{tokenId}</span>
        {isOwner && (
          <button
            className="license-header__rename-btn"
            onClick={() => setIsRenameOpen(true)}
            title={t('details.rename')}
          >
            <PencilIcon className="h-4 w-4" />
          </button>
        )}
      </div>
      <div className="license-header__meta">
        <div className="license-header__client-id">
          <span className="license-header__client-id-label">{t('shell.clientId')}</span>
          <CopyableRow
            value={summary.clientId}
            onCopySuccessMessage={t('details.clientIdCopied')}
          />
        </div>
        <HeaderStats tokenId={tokenId} clientId={summary.clientId} isOwner={isOwner} />
      </div>
      <WorkspaceNameModal
        isOpen={isRenameOpen}
        setIsOpen={setIsRenameOpen}
        license={summary}
      />
    </div>
  );
};
