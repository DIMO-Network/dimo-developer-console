'use client';

import { useTranslations } from 'next-intl';
import { type FC, useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useQueryClient } from '@tanstack/react-query';
import { Abi, encodeFunctionData } from 'viem';
import * as Sentry from '@sentry/nextjs';

import { Button } from '@/components/Button';
import { Label } from '@/components/Label';
import { Modal } from '@/components/Modal';
import { toast } from 'sonner';
import { TextError } from '@/components/TextError';
import { TextField } from '@/components/TextField';
import { Title } from '@/components/Title';
import { useContractGA } from '@/hooks/useContractGA';
import { isLicenseAliasTooLong, LICENSE_ALIAS_TOO_LONG_KEY } from '@/utils/licenseAlias';
import { assertUserOperation } from '@/utils/userOperation';
import { LICENSE_NAME_QUERIES, waitForLicense } from '@/utils/waitForLicense';

import configuration from '@/config';
import DimoLicenseContract from '@/contracts/DimoLicenseContract.json';

import './WorkspaceNameModal.css';

interface IProps {
  isOpen: boolean;
  setIsOpen: (s: boolean) => void;
  license: { tokenId: number; alias?: string | null };
}

interface IFormInputs {
  workspaceName: string;
}

export const WorkspaceNameModal: FC<IProps> = ({ isOpen, setIsOpen, license }) => {
  const t = useTranslations('common');
  const [isLoading, setIsLoading] = useState(false);
  const { processTransactions } = useContractGA();
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors },
  } = useForm<IFormInputs>({
    mode: 'onChange',
    reValidateMode: 'onChange',
    defaultValues: {
      workspaceName: license.alias ?? '',
    },
  });

  // Seed from the alias as it is when the dialog opens, not as it was when the
  // page mounted, or it reopens on the old name after a rename. Only on
  // opening: a name that lands while it is open must not wipe what is typed.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (isOpen && !wasOpen.current) reset({ workspaceName: license.alias ?? '' });
    wasOpen.current = isOpen;
  }, [isOpen, license.alias, reset]);

  const setLicenseAlias = async (licenseAlias: string) => {
    const transaction = {
      to: configuration.DLC_ADDRESS,
      value: BigInt(0),
      data: encodeFunctionData({
        abi: DimoLicenseContract,
        functionName: 'setLicenseAlias',
        args: [license.tokenId, licenseAlias],
      }),
    };
    assertUserOperation(
      await processTransactions([transaction], { abi: DimoLicenseContract as Abi }),
    );
  };

  const close = () => {
    setIsOpen(false);
    setIsLoading(false);
  };

  const onSubmit = async ({ workspaceName }: IFormInputs) => {
    const previousAlias = license.alias ?? null;
    if (workspaceName === previousAlias) return close();

    setIsLoading(true);
    try {
      await setLicenseAlias(workspaceName);
    } catch (error) {
      setIsLoading(false);
      if (error instanceof Error) {
        if (error.message === 'AliasAlreadyInUse') {
          setError('workspaceName', {
            message: t('workspaceName.inUse'),
          });
        }
      }
      toast.error(t('workspaceName.failed'));
      Sentry.captureException(error);
      return;
    }

    // The rename is on chain. Hold the dialog until Identity reports this
    // name, so the header behind it already shows it when the dialog closes.
    // This name, not just a different one: an earlier rename may still be
    // landing.
    const sync = await waitForLicense(
      queryClient,
      license.tokenId,
      (indexed) => indexed?.alias === workspaceName,
      { refresh: LICENSE_NAME_QUERIES },
    );
    toast.success(
      t('workspaceName.updated'),
      sync === 'pending' ? { description: t('workspaceName.stillSyncing') } : undefined,
    );
    close();
  };

  return (
    <Modal
      isOpen={isOpen}
      // Not dismissable mid-save: the save closes the dialog when it finishes,
      // and would close a reopened one.
      setIsOpen={(open) => {
        if (!isLoading) setIsOpen(open);
      }}
      className="workspace-name-modal"
    >
      <form className="workspace-name-content" onSubmit={handleSubmit(onSubmit)}>
        <div className="workspace-name-header">
          <Title className="text-panel-title" component="h3">
            {t('workspaceName.title')}
          </Title>
        </div>
        <div className="fields-container">
          <div className="field">
            <Label htmlFor="workspaceName">
              {t('workspaceName.label')}
              <TextField
                {...register('workspaceName', {
                  required: t('workspaceName.required'),
                  validate: (name) =>
                    !isLicenseAliasTooLong(name) || t(LICENSE_ALIAS_TOO_LONG_KEY),
                })}
                id="workspaceName"
                placeholder={t('workspaceName.placeholder')}
                defaultValue={license.alias ?? ''}
                className="field"
              />
              <p className={'font-normal text-muted'}>{t('workspaceName.description')}</p>
              {errors?.workspaceName && (
                <TextError errorMessage={errors.workspaceName.message!} />
              )}
            </Label>
          </div>
        </div>
        <div className={'flex flex-col gap-4 pt-6'}>
          <Button
            type="submit"
            variant="primary"
            className="save-button"
            loading={isLoading}
          >
            {t('actions.saveChanges')}
          </Button>
          <Button
            type="reset"
            variant="secondary"
            className="save-button"
            disabled={isLoading}
            onClick={() => setIsOpen(false)}
          >
            {t('actions.cancel')}
          </Button>
        </div>
      </form>
    </Modal>
  );
};

export default WorkspaceNameModal;
