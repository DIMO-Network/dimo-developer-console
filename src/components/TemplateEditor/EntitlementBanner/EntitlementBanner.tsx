import { useTranslations } from 'next-intl';
import React, { type FC } from 'react';
import Link from 'next/link';
import { Button } from '@/components/Button';
import { WarningAmberIcon } from '@/components/Icons';
// `import type`, not a value import: templateEntitlement reaches next/headers
// through getUserByToken, and pulling it into a client component would break the
// build. The type is erased; the module is never bundled.
import type { Entitlement } from '@/services/templateEntitlement';
import { entitlementReasonText } from '@/utils/entitlementReason';

// Each title says what the reader can do, not what they are. The reason line
// below says why. Nothing here repeats "read only" -- that is appended once,
// from canPublish, so a tier can never read as open while being closed.
interface Props {
  entitlement: Entitlement;
  /** Re-checks access in place, offered when the check itself failed. */
  onRetry?: () => void;
  retrying?: boolean;
}

export const EntitlementBanner: FC<Props> = ({ entitlement, onRetry, retrying }) => {
  const t = useTranslations('common');
  const title = t(`templateEditor.entitlement.${entitlement.kind}`);
  return (
    <div role="status" className="flex items-start gap-3 rounded-card bg-card p-4">
      {!entitlement.canPublish && (
        <span data-testid="read-only-warning" className="mt-0.5 flex shrink-0">
          <WarningAmberIcon className="size-4 text-warning" />
        </span>
      )}
      <div className="flex flex-col gap-1">
        <span className="text-body-sm font-medium text-ink">
          {entitlement.canPublish
            ? title
            : t('templateEditor.entitlement.readOnly', { title })}
        </span>
        <span className="text-body-sm text-muted">
          {/* The English reason when a response predates reasonDetail. */}
          {entitlement.reasonDetail
            ? entitlementReasonText(
                entitlement.reasonDetail,
                entitlement.mintedVehicles,
                t,
              )
            : entitlement.reason}
        </span>
        {entitlement.kind === 'license-required' && (
          // Coming back to the template afterwards loads it afresh, and the
          // template page also re-checks when its tab is shown again (a license
          // made in another tab), so the editor unlocks with no reload.
          <Link href="/licenses" className="text-body-sm text-ink underline">
            {t('templateEditor.entitlement.createLicense')}
          </Link>
        )}
        {!entitlement.canSetHardwareTemplateId && (
          <span className="text-body-sm text-muted">
            {t('templateEditor.entitlement.hardwareLocked')}
          </span>
        )}
        {onRetry && (
          <div className="pt-2">
            <Button
              type="button"
              variant="secondary"
              loading={retrying}
              onClick={onRetry}
            >
              {t('actions.retry')}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
};
