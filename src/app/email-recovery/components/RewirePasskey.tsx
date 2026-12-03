import { FC, useEffect, useRef } from 'react';
import { BubbleLoader } from '@/components/BubbleLoader';
import { usePasskey } from '@/hooks/usePasskey';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import * as Sentry from '@sentry/nextjs';
import { getUserInformation, saveRecoveredPasskey } from '@/actions/user';
import type { TurnkeyCredential } from '@/services/consoleSignIn';
import { getTurnkeyClient } from '@/services/turnkey';
import { useRecoveryFlow } from './RecoveryFlowContext';

interface IProps {
  onNext: (flow: string) => void;
}

export const RewirePasskey: FC<IProps> = ({ onNext }) => {
  const t = useTranslations('email-recovery');
  const tCommon = useTranslations('common');
  const { getNewUserPasskey } = usePasskey();
  const { recovery } = useRecoveryFlow();
  // Once per recovery: a second run would ask for a second passkey.
  const started = useRef(false);

  // Stamped by the session the emailed code opened (RecoveryCode).
  const registerNewPasskey = async ({
    credential,
    email,
  }: {
    credential: TurnkeyCredential;
    email: string;
  }): Promise<void> => {
    const userInformation = await getUserInformation(email);
    const subOrganizationId = userInformation?.subOrganizationId;

    const client = getTurnkeyClient({
      authKey: credential.credentialBundle,
      eKey: credential.privateKey,
    });

    const me = await client.getWhoami({ organizationId: subOrganizationId! });

    const { attestation, encodedChallenge } = await getNewUserPasskey(me!.username!);

    const { authenticators } = await client.getAuthenticators({
      organizationId: me!.organizationId,
      userId: me!.userId,
    });

    const signedRemoveAuthenticators = await client.stampDeleteAuthenticators({
      type: 'ACTIVITY_TYPE_DELETE_AUTHENTICATORS',
      timestampMs: Date.now().toString(),
      organizationId: me!.organizationId,
      parameters: {
        userId: me!.userId,
        authenticatorIds: authenticators!.map((auth) => auth.authenticatorId),
      },
    });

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

    await saveRecoveredPasskey({
      email: me!.username!,
      signedCreateAuthenticatorsRequest: signedCreateAuthenticators,
      signedAuthenticatorRemoval: signedRemoveAuthenticators,
    });
  };

  const handleRewirePasskey = async ({
    credential,
    email,
  }: {
    credential: TurnkeyCredential;
    email: string;
  }) => {
    try {
      await registerNewPasskey({ credential, email });
      toast.success(t('rewire.success'));
      onNext('rewire-passkey');
    } catch (error) {
      console.error('Error while rewiring passkey', error);
      toast.error(tCommon('errors.somethingWentWrong'));
      Sentry.captureException(error);
    }
  };

  useEffect(() => {
    const { credential, email } = recovery;
    if (!credential || !email || started.current) return;
    started.current = true;
    void handleRewirePasskey({ credential, email });
  }, [recovery]);

  return (
    <div className="email-recovery__form">
      <div className="email-recovery__header">
        <p className="text-title text-ink">{t('rewire.title')}</p>
      </div>
      <div className="email-recovery__input">
        <div className="otp-login-text">
          <p>{t('rewire.body')}</p>
        </div>
        <BubbleLoader isLoading={true} />
        <p className="text-center text-body-sm text-muted">{t('rewire.progress')}</p>
      </div>
    </div>
  );
};

export default RewirePasskey;
