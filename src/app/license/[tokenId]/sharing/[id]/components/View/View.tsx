'use client';

import { useTranslations } from 'next-intl';
import { useQuery as useRestQuery } from '@tanstack/react-query';
import { fetchJson } from '@/utils/fetchJson';
import { Loader } from '@/components/Loader';
import { Button } from '@/components/Button';
import { useEffect, useRef, useState } from 'react';
import { PageSubtitle } from '@/components/PageSubtitle';
import { ConfigurationForm } from '@/app/license/[tokenId]/sharing/components/ConfigurationForm';
import { FormProvider, useForm } from 'react-hook-form';
import { DynamicFormProps } from '@/app/license/[tokenId]/sharing/components/ConfigurationForm/types';
import {
  buildConfiguration,
  toFormValues,
} from '@/app/license/[tokenId]/sharing/utils/configuration';
import { IConfiguration, updateConfiguration } from '@/actions/configurations';
import { toast } from 'sonner';
import { useLicenseShell } from '@/app/license/[tokenId]/components/LicenseShellContext';

export const View = ({ params }: { params: Promise<{ id: string }> }) => {
  const t = useTranslations('configurator');
  const tCommon = useTranslations('common');
  const { license, setTrail } = useLicenseShell();
  const [configurationId, setConfigurationId] = useState<string>();

  useEffect(() => {
    const getConfigurationId = async () => {
      const { id: configurationId } = await params;
      setConfigurationId(configurationId);
    };
    void getConfigurationId();
  }, [params]);

  const methods = useForm<DynamicFormProps>({
    mode: 'onChange',
    reValidateMode: 'onChange',
    defaultValues: {
      component: 'LoginWithDimo',
    },
  });

  const { reset } = methods;

  const {
    data: saved,
    error: loadError,
    refetch: retryLoad,
    isFetching: retrying,
  } = useRestQuery({
    queryKey: ['configuration', configurationId],
    enabled: !!configurationId,
    // Fill the form once, like a one-shot load: a refetch must not reset edits.
    staleTime: Infinity,
    // Never reuse a past visit's record: saves don't update this cache.
    gcTime: 0,
    refetchOnWindowFocus: false,
    queryFn: () =>
      fetchJson<IConfiguration>(
        `/api/configurations/${encodeURIComponent(configurationId!)}`,
      ),
  });

  const [filled, setFilled] = useState(false);
  const [fillFailed, setFillFailed] = useState(false);
  const filledFor = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!saved || !configurationId || filledFor.current === configurationId) return;
    filledFor.current = configurationId;
    try {
      const raw = saved.configuration;
      const savedConfiguration: Record<string, unknown> =
        typeof raw === 'string' ? JSON.parse(raw) : raw;
      reset(toFormValues(savedConfiguration, saved));
      setFilled(true);
    } catch (error) {
      console.error(error);
      setFillFailed(true);
      toast.error(t('edit.loadFailed'));
    }
  }, [saved, configurationId, reset, t]);

  const trail = saved ? saved.configuration_name || t('table.untitled') : null;
  useEffect(() => {
    setTrail(trail);
    return () => setTrail(null);
  }, [trail, setTrail]);

  useEffect(() => {
    if (!loadError) return;
    console.error(loadError);
    toast.error(t('edit.loadFailed'));
  }, [loadError, t]);

  const submit = async (data: DynamicFormProps) => {
    try {
      const body = {
        id: configurationId!,
        client_id: data.client_id,
        configuration_name: data.configuration_name,
        configuration: buildConfiguration(data),
      };

      await updateConfiguration(body);

      toast.success(t('edit.updated'));
    } catch (error) {
      console.error(error);
      toast.error(t('edit.updateFailed'));
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageSubtitle subtitle={t('edit.subtitle')} />
      {(loadError || fillFailed) && (
        <div className="flex flex-col items-start gap-3">
          <p role="alert">{t('edit.loadFailed')}</p>
          {/* A failed request can succeed next time; a record that didn't parse won't. */}
          {loadError && !fillFailed && (
            <Button
              variant="secondary"
              loading={retrying}
              onClick={() => void retryLoad()}
            >
              {tCommon('actions.retry')}
            </Button>
          )}
        </div>
      )}
      {!loadError && !fillFailed && !filled && <Loader isLoading />}
      {filled && (
        <FormProvider {...methods}>
          <ConfigurationForm license={license} submit={submit} editing />
        </FormProvider>
      )}
    </div>
  );
};

export default View;
