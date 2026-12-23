'use client';

import React, { type FC } from 'react';
import { useTranslations } from 'next-intl';
import { useWatch } from 'react-hook-form';
import { DEFAULT_REGION } from '@/app/nodes/components/regions';
import { serviceLabelKey } from '@/app/nodes/components/services';
import { MANAGED_STEPS } from '@/app/nodes/components/steps';
import { Body, Hint, NodeSection, WizardLayout } from '@/app/nodes/components/ui';
import { BreakableText } from '@/components/BreakableText';
import { SegmentedControl } from '@/components/SegmentedControl';
import { NODES_ZONE } from '@/utils/featureFlags';
import { managedHosts, validateNodeId } from '@/utils/nodeValidation';
import {
  CreateActions,
  NodeNameField,
  NotifyEmailField,
  RegionField,
} from '../../components/CreateFields';
import { useCreateNodeForm, type CommonFields } from '../../components/useCreateNodeForm';

const DEFAULTS: CommonFields = {
  nodeId: '',
  region: DEFAULT_REGION.aws,
  notifyEmail: '',
};

export const ManagedSetup: FC = () => {
  const t = useTranslations('nodes');
  const { form, rules, onSubmit, formError, submitting, checking } = useCreateNodeForm(
    DEFAULTS,
    ({ nodeId, region, notifyEmail }) => ({
      nodeId,
      mode: 'managed',
      cloud: 'aws',
      region,
      notifyEmail: notifyEmail.trim(),
    }),
  );
  const {
    register,
    control,
    formState: { errors },
  } = form;
  const name = useWatch({ control, name: 'nodeId' });

  return (
    <WizardLayout
      trail={[
        { label: t('wizard.newNode'), href: '/nodes/new' },
        { label: t('wizard.nameRegion') },
      ]}
      title={t('choose.managed.title')}
      steps={MANAGED_STEPS}
      current={1}
    >
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        <NodeNameField
          registration={register('nodeId', rules.nodeId)}
          error={errors.nodeId?.message}
        />
        <div role="group" aria-label={t('managed.cloud')} className="flex flex-col gap-2">
          <span className="text-label text-muted">{t('managed.cloud')}</span>
          <SegmentedControl
            value="aws"
            options={[{ value: 'aws', label: 'Amazon Web Services' }]}
          />
          <Hint>{t('managed.gcpLater')}</Hint>
        </div>
        <RegionField
          registration={register('region')}
          cloud="aws"
          error={errors.region?.message}
        />
        <NotifyEmailField
          registration={register('notifyEmail', rules.notifyEmail)}
          error={errors.notifyEmail?.message}
        />
        <NodeSection title={t('managed.addresses')}>
          {NODES_ZONE ? (
            <>
              <Body>{t('managed.addressesLive')}</Body>
              <AddressPreview nodeId={name} />
            </>
          ) : (
            <Body>{t('managed.addressesLater')}</Body>
          )}
        </NodeSection>
        <Body>{t('managed.duration')}</Body>
        <CreateActions
          submitLabel={t('form.deployNode')}
          submitting={submitting}
          checking={checking}
          error={formError}
        />
      </form>
    </WizardLayout>
  );
};

const AddressPreview: FC<{ nodeId: string }> = ({ nodeId }) => {
  const t = useTranslations('nodes');
  // Until the name can be used, the addresses show where it goes.
  const id = validateNodeId(nodeId) === null ? nodeId : '…';
  return (
    <dl className="flex flex-col divide-y divide-outline border-t border-outline">
      {managedHosts(id, NODES_ZONE).map((host) => {
        const labelKey = serviceLabelKey(host.split('.')[0]);
        return (
          <div key={host} className="flex flex-col gap-1 py-3 sm:flex-row sm:gap-4">
            <dt className="text-body-sm text-muted sm:w-36 sm:shrink-0">
              {labelKey && t(labelKey)}
            </dt>
            <dd className="min-w-0 font-mono text-code text-fg">
              <BreakableText text={host} long="break" />
            </dd>
          </div>
        );
      })}
    </dl>
  );
};
