'use client';
import { FC } from 'react';
import { useTranslations } from 'next-intl';
import { Anchor } from '@/components/Anchor';
import { Button } from '@/components/Button';

interface IProps {
  // The page it shows on, for its form styles.
  page: 'sign-in' | 'sign-up';
  onRetry: () => void;
  busy?: boolean;
  // accounts refused the deploy for good (AccountNotDeployedError.refused): a
  // retry can't help, so developer support takes its place.
  refused?: boolean;
}

// The account signed in or signed up, but its wallet (smart account) isn't
// deployed, and DIMO auth must not rely on an undeployed account's signature:
// nothing goes on until a retry deploys it (useDeployRetry).
export const DeployFailed: FC<IProps> = ({
  page,
  onRetry,
  busy = false,
  refused = false,
}) => {
  const t = useTranslations('sign-up');
  return (
    <div className={`${page}__form`}>
      <div className={`${page}__header`}>
        <p className="text-title text-ink">{t('wallet.deployFailed.title')}</p>
      </div>
      <div className="otp-login-text">
        {refused ? (
          <p role="alert">
            {t.rich('wallet.deployFailed.refused', {
              support: (chunks) => (
                <Anchor
                  href="mailto:developer-support@dimo.org"
                  className="grey underline"
                >
                  {chunks}
                </Anchor>
              ),
            })}
          </p>
        ) : (
          <p role="alert">{t('wallet.deployFailed.body')}</p>
        )}
      </div>
      {!refused && (
        <Button variant="brand" type="button" onClick={onRetry} loading={busy}>
          {t('wallet.deployFailed.tryAgain')}
        </Button>
      )}
    </div>
  );
};

export default DeployFailed;
