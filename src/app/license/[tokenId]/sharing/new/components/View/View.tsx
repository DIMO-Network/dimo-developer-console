'use client';

import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import { PageSubtitle } from '@/components/PageSubtitle';
import { ConfigurationForm } from '@/app/license/[tokenId]/sharing/components/ConfigurationForm';
import { FormProvider, useForm } from 'react-hook-form';
import { DynamicFormProps } from '@/app/license/[tokenId]/sharing/components/ConfigurationForm/types';
import { buildConfiguration } from '@/app/license/[tokenId]/sharing/utils/configuration';
import { saveConfiguration } from '@/actions/configurations';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { licenseHref } from '@/app/license/[tokenId]/licenseRoutes';
import { useLicenseShell } from '@/app/license/[tokenId]/components/LicenseShellContext';

export const View = () => {
  const t = useTranslations('configurator');
  const tLicense = useTranslations('license');
  const { tokenId, license, setTrail } = useLicenseShell();
  const router = useRouter();
  const trail = tLicense('shell.newSharingLink');

  useEffect(() => {
    setTrail(trail);
    return () => setTrail(null);
  }, [trail, setTrail]);

  const methods = useForm<DynamicFormProps>({
    mode: 'onChange',
    reValidateMode: 'onChange',
    defaultValues: {
      component: 'ShareVehiclesWithDimo',
      permissionsMode: 'template',
      language: '',
      emailRequest: 'optional',
    },
  });

  const submit = async (data: DynamicFormProps) => {
    try {
      const body = {
        client_id: data.client_id,
        configuration_name: data.configuration_name,
        configuration: buildConfiguration(data),
      };

      const { id } = await saveConfiguration(body);

      toast.success(t('new.created'));

      router.replace(licenseHref(tokenId, 'sharing', id));
    } catch (error) {
      console.log(error);
      toast.error(t('new.createFailed'));
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageSubtitle subtitle={t('new.subtitle')} />
      <FormProvider {...methods}>
        <ConfigurationForm license={license} submit={submit} />
      </FormProvider>
    </div>
  );
};

export default View;
