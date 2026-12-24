'use client';
import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import * as Sentry from '@sentry/nextjs';

import { BuildForForm, CompanyInfoForm, WalletCreation } from '@/app/sign-up/components';
import { completeUserData } from '@/app/sign-up/actions';
import { explainSignUpRefusal, SignUpRefusedError } from '@/app/sign-up/signUpResult';
import { IAuth } from '@/types/auth';
import { toast } from 'sonner';
import { useErrorHandler } from '@/hooks/useErrorHandler';
import { getUser } from '@/actions/user';
import { hardNavigate } from '@/utils/hardNavigate';
import { Anchor } from '@/components/Anchor';

import './View.css';

const signUpFlows = {
  'wallet-creation': {
    Component: WalletCreation,
    order: 1,
  },
  'build-for': {
    Component: BuildForForm,
    order: 2,
  },
  'company-information': {
    Component: CompanyInfoForm,
    order: 3,
  },
};

const View = () => {
  const t = useTranslations('sign-up');
  const tCommon = useTranslations('common');
  useErrorHandler();
  const router = useRouter();
  const searchParams = useSearchParams();
  const currentFlow = searchParams.get('flow') ?? 'wallet-creation';
  const [flow, setFlow] = useState(currentFlow);
  const [authData, setAuthData] = useState<Partial<IAuth>>({});
  const [isLoading, setIsLoading] = useState<boolean>(false);

  const { Component: SignUpFlow } =
    signUpFlows[flow as keyof typeof signUpFlows] ?? signUpFlows['wallet-creation'];

  // Whether the page is being left, so the button stays off until it is.
  const handleCompleteUserData = async (auth: Partial<IAuth>): Promise<boolean> => {
    setIsLoading(true);
    const result = await completeUserData(auth);
    if (!result.ok) {
      explainSignUpRefusal(
        new SignUpRefusedError(result.reason),
        () => router.replace('/sign-in'),
        t,
      );
      return false;
    }
    // Not router.replace: someone who left sign-up unfinished was sent from /app
    // back here, and the router would reuse that redirect without asking again.
    hardNavigate('/app');
    return true;
  };

  const handleNext = async (actualFlow: string, inputAuth?: Partial<IAuth>) => {
    let leaving = false;
    try {
      setIsLoading(true);
      if (currentFlow !== 'wallet-creation') {
        const user = await getUser();
        if (!user) {
          // Most likely the session ended: loading the step again lets the proxy
          // send them to sign in, and say why.
          leaving = true;
          hardNavigate(`/sign-up?flow=${currentFlow}`);
          return;
        }
        inputAuth = {
          ...inputAuth,
          ...user,
        };
      }

      const newUserData = {
        ...authData,
        ...inputAuth,
        company: {
          ...authData.company,
          ...(inputAuth?.company ?? {}),
        },
      } as Partial<IAuth>;
      setAuthData(newUserData);
      const currentProcess = signUpFlows[actualFlow as keyof typeof signUpFlows];
      const processes = Object.keys(signUpFlows).reduce(
        (acc, elm) => ({
          ...acc,
          [signUpFlows[elm as keyof typeof signUpFlows].order]: elm,
        }),
        {},
      );
      const nextProcess =
        processes[(currentProcess.order + 1) as keyof typeof processes] ?? 'complete';
      if (nextProcess !== 'complete') setFlow(nextProcess);
      else leaving = await handleCompleteUserData(newUserData);
    } catch (error) {
      console.error('Something went wrong while the completing user information', error);
      Sentry.captureException(error);
      toast.error(tCommon('errors.somethingWentWrong'));
    } finally {
      if (!leaving) setIsLoading(false);
    }
  };

  return (
    <div className="sign-up">
      <div className="sign-up__content">
        {SignUpFlow && (
          <SignUpFlow onNext={handleNext} auth={authData} isLoading={isLoading} />
        )}
        <div className="sign-up__extra-links mt-6">
          <div className="flex flex-row">
            <p className="terms-caption">
              {t.rich('view.termsAgreement', {
                terms: (chunks) => (
                  <Anchor
                    href="https://dimo.org/terms"
                    className="grey underline"
                    target="_blank"
                  >
                    {chunks}
                  </Anchor>
                ),
                privacy: (chunks) => (
                  <Anchor
                    href="https://dimo.org/privacy"
                    className="grey underline"
                    target="_blank"
                  >
                    {chunks}
                  </Anchor>
                ),
              })}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default View;
