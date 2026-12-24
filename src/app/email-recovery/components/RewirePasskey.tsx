import { FC, useEffect, useRef, useState } from 'react';
import { BubbleLoader } from '@/components/BubbleLoader';
import { Button } from '@/components/Button';
import { TextError } from '@/components/TextError';
import { usePasskey } from '@/hooks/usePasskey';
import {
  isReportableCodeError,
  useEmailCodeErrorMessage,
} from '@/hooks/useEmailCodeErrorMessage';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import * as Sentry from '@sentry/nextjs';
import { replacePasskeys } from '@/services/accountSession';
import {
  AccountNeedsSupportError,
  TooManyCodeTriesError,
} from '@/services/emailCodeErrors';
import type { TurnkeyCredential } from '@/services/consoleSignIn';
import { getTurnkeyClient } from '@/services/turnkey';
import { useRecoveryFlow } from './RecoveryFlowContext';

interface IProps {
  onNext: (flow: string) => void;
}

// accounts keeps no account for the email: it would refuse the recovery, so
// it stops before the passkey prompt.
class NoAccountError extends Error {}

// What stopped the recovery: before a passkey was made ('failed', the prompt
// closed among them), after ('saveFailed': the device may keep a passkey that
// doesn't sign in), no account, a code session too near its end to finish, a
// save accounts refused for good ('needsSupport': no Try again, which would
// only ask for another passkey), or too many requests ('tooMany').
type Failure =
  'failed' | 'saveFailed' | 'noAccount' | 'expired' | 'needsSupport' | 'tooMany';

// The prompt, the stamps and accounts' forwarding take this long at most.
const SESSION_MARGIN_SECONDS = 30;

export const RewirePasskey: FC<IProps> = ({ onNext }) => {
  const t = useTranslations('email-recovery');
  const { getNewUserPasskey } = usePasskey();
  const { recovery, restart } = useRecoveryFlow();
  // Once on its own: a second run would ask for a second passkey. Try again
  // runs it on request.
  const started = useRef(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  // For 'tooMany': how long accounts said to wait, already translated.
  const [wait, setWait] = useState<string | null>(null);
  const codeErrorMessage = useEmailCodeErrorMessage();

  // Stamped by the session the emailed code opened (RecoveryCode).
  // `onPasskeyMade` marks the point after which the device holds a new passkey.
  const registerNewPasskey = async ({
    credential,
    subOrganizationId,
    onPasskeyMade,
  }: {
    credential: TurnkeyCredential;
    subOrganizationId: string | null;
    onPasskeyMade: () => void;
  }): Promise<void> => {
    if (!subOrganizationId) throw new NoAccountError();

    const client = getTurnkeyClient({
      authKey: credential.credentialBundle,
      eKey: credential.privateKey,
    });

    const me = await client.getWhoami({ organizationId: subOrganizationId });

    const { attestation, encodedChallenge } = await getNewUserPasskey(me!.username!);
    onPasskeyMade();

    const { authenticators } = await client.getAuthenticators({
      organizationId: me!.organizationId,
      userId: me!.userId,
    });

    // Nothing to remove from an account with no passkeys: accounts refuses an
    // empty removal.
    const authenticatorIds = (authenticators ?? []).map((auth) => auth.authenticatorId);
    const signedRemoveAuthenticators =
      authenticatorIds.length > 0
        ? await client.stampDeleteAuthenticators({
            type: 'ACTIVITY_TYPE_DELETE_AUTHENTICATORS',
            timestampMs: Date.now().toString(),
            organizationId: me!.organizationId,
            parameters: {
              userId: me!.userId,
              authenticatorIds,
            },
          })
        : null;

    // The new passkey, with Turnkey's current activity for adding one (the
    // recovery activity it replaces retires).
    const signedCreateAuthenticators = await client.stampCreateAuthenticators({
      type: 'ACTIVITY_TYPE_CREATE_AUTHENTICATORS_V2',
      timestampMs: Date.now().toString(),
      organizationId: me!.organizationId,
      parameters: {
        userId: me!.userId,
        authenticators: [
          {
            authenticatorName: 'DIMO PASSKEY',
            challenge: encodedChallenge,
            attestation,
          },
        ],
      },
    });

    // accounts v2 records it: POST /api/v2/me/passkeys with the code's session.
    await replacePasskeys(credential.session, {
      signedCreateAuthenticatorsRequest: signedCreateAuthenticators,
      signedAuthenticatorRemoval: signedRemoveAuthenticators,
    });
  };

  const rewirePasskey = async () => {
    const { credential, subOrganizationId, email } = recovery;
    if (!credential || !email) return;
    if (credential.expiry - Date.now() / 1000 < SESSION_MARGIN_SECONDS) {
      setFailure('expired');
      return;
    }
    setFailure(null);
    let passkeyMade = false;
    try {
      await registerNewPasskey({
        credential,
        subOrganizationId,
        onPasskeyMade: () => {
          passkeyMade = true;
        },
      });
      toast.success(t('rewire.success'));
      onNext('rewire-passkey');
    } catch (error) {
      if (error instanceof NoAccountError) {
        setFailure('noAccount');
        return;
      }
      // NotAllowedError: the person closed the passkey prompt, or it timed out.
      // Too many requests is accounts answering as designed.
      if ((error as Error)?.name !== 'NotAllowedError' && isReportableCodeError(error)) {
        console.error('Error while rewiring passkey', error);
        Sentry.captureException(error);
      }
      if (error instanceof AccountNeedsSupportError) {
        setFailure('needsSupport');
        return;
      }
      if (error instanceof TooManyCodeTriesError) {
        setWait(codeErrorMessage(error));
        setFailure('tooMany');
        return;
      }
      setFailure(passkeyMade ? 'saveFailed' : 'failed');
    }
  };

  useEffect(() => {
    if (!recovery.credential || !recovery.email || started.current) return;
    started.current = true;
    void rewirePasskey();
  }, [recovery]);

  const failureMessage = (): string | null => {
    switch (failure) {
      case 'failed':
        return t('rewire.failed');
      case 'saveFailed':
        return t('rewire.saveFailed');
      case 'noAccount':
        return t('rewire.noAccount');
      case 'expired':
        return t('rewire.expired');
      case 'needsSupport':
        return t('rewire.needsSupport');
      case 'tooMany':
        return wait;
      default:
        return null;
    }
  };
  const message = failureMessage();
  const canTryAgain =
    failure === 'failed' || failure === 'saveFailed' || failure === 'tooMany';

  return (
    <div className="email-recovery__form">
      <div className="email-recovery__header">
        <p className="text-title text-ink">{t('rewire.title')}</p>
      </div>
      <div className="email-recovery__input">
        <div className="otp-login-text">
          <p>{t('rewire.body')}</p>
        </div>
        {message ? (
          <>
            <TextError errorMessage={message} />
            {canTryAgain && (
              <Button type="button" variant="brand" onClick={() => void rewirePasskey()}>
                {t('rewire.tryAgain')}
              </Button>
            )}
            <Button type="button" variant="secondary" onClick={restart}>
              {t('rewire.startOver')}
            </Button>
          </>
        ) : (
          <>
            <BubbleLoader isLoading={true} />
            <p className="text-center text-body-sm text-muted">{t('rewire.progress')}</p>
          </>
        )}
      </div>
    </div>
  );
};

export default RewirePasskey;
