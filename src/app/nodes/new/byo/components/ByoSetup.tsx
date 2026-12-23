'use client';

import React, { type FC } from 'react';
import { useTranslations } from 'next-intl';
import { useWatch } from 'react-hook-form';
import { BEFORE_YOU_START_URL } from '@/app/nodes/components/docs';
import { Field } from '@/app/nodes/components/Field';
import { CLOUD_NAMES, DEFAULT_REGION } from '@/app/nodes/components/regions';
import { BYO_STEPS } from '@/app/nodes/components/steps';
import { ExternalLink, Hint, WizardLayout } from '@/app/nodes/components/ui';
import { SegmentedControl } from '@/components/SegmentedControl';
import { TextField } from '@/components/TextField';
import type { CreateNodeInput, NodeCloud } from '@/types/node';
import {
  normalizeHostname,
  validateAdminArn,
  validateAwsAccountId,
  validateGcpProject,
  validateHostname,
} from '@/utils/nodeValidation';
import {
  CreateActions,
  NodeNameField,
  NotifyEmailField,
  RegionField,
} from '../../components/CreateFields';
import { useCreateNodeForm, type CommonFields } from '../../components/useCreateNodeForm';

interface ByoFields extends CommonFields {
  cloud: NodeCloud;
  hostname: string;
  // Only while their cloud is chosen.
  gcpProject?: string;
  awsAccountId?: string;
  adminPrincipalArn?: string;
}

const DEFAULTS: ByoFields = {
  nodeId: '',
  cloud: 'aws',
  region: DEFAULT_REGION.aws,
  hostname: '',
  notifyEmail: '',
  gcpProject: '',
  awsAccountId: '',
  adminPrincipalArn: '',
};

// The other cloud's fields, and the optional ones left empty, stay out.
const toInput = (fields: ByoFields): CreateNodeInput => {
  const awsAccountId = fields.awsAccountId?.trim();
  const adminPrincipalArn = fields.adminPrincipalArn?.trim();
  return {
    nodeId: fields.nodeId,
    mode: 'byo',
    cloud: fields.cloud,
    region: fields.region,
    hostname: normalizeHostname(fields.hostname),
    notifyEmail: fields.notifyEmail.trim(),
    ...(fields.cloud === 'gcp'
      ? { gcpProject: fields.gcpProject?.trim() }
      : {
          ...(awsAccountId && { awsAccountId }),
          ...(adminPrincipalArn && { adminPrincipalArn }),
        }),
  };
};

const EXAMPLE_HOSTNAME = 'nodes.example.com';
const trimmed =
  <T,>(check: (value: string) => T) =>
  (value: string) =>
    check(value.trim());

export const ByoSetup: FC = () => {
  const t = useTranslations('nodes');
  const { form, rules, rule, onSubmit, formError, submitting } = useCreateNodeForm(
    DEFAULTS,
    toInput,
  );
  const {
    register,
    control,
    setValue,
    formState: { errors },
  } = form;
  const cloud = useWatch({ control, name: 'cloud' });
  const hostname = normalizeHostname(useWatch({ control, name: 'hostname' }));
  const code = {
    autoComplete: 'off',
    autoCapitalize: 'none',
    spellCheck: false,
  } as const;

  return (
    <WizardLayout
      trail={[
        { label: t('wizard.newNode'), href: '/nodes/new' },
        { label: t('wizard.cloudHostname') },
      ]}
      title={t('wizard.cloudHostname')}
      steps={BYO_STEPS}
      current={1}
    >
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        <div role="group" aria-label={t('byo.cloud')} className="flex flex-col gap-2">
          <span className="text-label text-muted">{t('byo.cloud')}</span>
          <SegmentedControl
            value={cloud}
            onChange={(next: NodeCloud) => {
              setValue('cloud', next);
              setValue('region', DEFAULT_REGION[next]);
            }}
            options={(['aws', 'gcp'] as const).map((value) => ({
              value,
              label: CLOUD_NAMES[value],
            }))}
          />
          <p className="text-body-sm text-muted">
            {cloud === 'aws' ? t('byo.prerequisitesAws') : t('byo.prerequisitesGcp')}{' '}
            <ExternalLink href={BEFORE_YOU_START_URL}>
              {t('byo.beforeYouStart')}
            </ExternalLink>
          </p>
        </div>
        <NodeNameField
          registration={register('nodeId', rules.nodeId)}
          error={errors.nodeId?.message}
        />
        {/* Its own options per cloud: remounted, so the select shows the new default. */}
        <RegionField key={cloud} registration={register('region')} cloud={cloud} />
        {cloud === 'gcp' ? (
          <Field
            key="gcpProject"
            label={t('byo.gcpProject')}
            error={errors.gcpProject?.message}
            help={t('byo.gcpProjectHelp')}
          >
            <TextField
              {...register('gcpProject', {
                ...rule('gcpProject', trimmed(validateGcpProject)),
                shouldUnregister: true,
              })}
              {...code}
              aria-invalid={!!errors.gcpProject}
            />
          </Field>
        ) : (
          <>
            <Field
              key="awsAccountId"
              label={t('byo.awsAccount')}
              error={errors.awsAccountId?.message}
              help={t('byo.awsAccountHelp')}
            >
              <TextField
                {...register('awsAccountId', {
                  ...rule('awsAccountId', trimmed(validateAwsAccountId)),
                  shouldUnregister: true,
                })}
                {...code}
                inputMode="numeric"
                aria-invalid={!!errors.awsAccountId}
              />
            </Field>
            <Field
              key="adminPrincipalArn"
              label={t('byo.adminArn')}
              error={errors.adminPrincipalArn?.message}
              help={t('byo.adminArnHelp')}
            >
              <TextField
                {...register('adminPrincipalArn', {
                  ...rule('adminPrincipalArn', trimmed(validateAdminArn)),
                  shouldUnregister: true,
                })}
                {...code}
                aria-invalid={!!errors.adminPrincipalArn}
              />
            </Field>
          </>
        )}
        <div className="flex flex-col gap-1.5">
          <Field
            label={t('byo.hostname')}
            error={errors.hostname?.message}
            help={t('byo.hostnameHelp', { hostname: hostname || EXAMPLE_HOSTNAME })}
          >
            <TextField
              {...register('hostname', rule('hostname', validateHostname))}
              {...code}
              placeholder={EXAMPLE_HOSTNAME}
              aria-invalid={!!errors.hostname}
            />
          </Field>
          <Hint>{t('byo.hostnameDedicated')}</Hint>
        </div>
        <NotifyEmailField
          registration={register('notifyEmail', rules.notifyEmail)}
          error={errors.notifyEmail?.message}
        />
        <NextAction submitting={submitting} error={formError} />
      </form>
    </WizardLayout>
  );
};

const NextAction: FC<{ submitting: boolean; error: string | null }> = (props) => {
  const tCommon = useTranslations('common');
  return <CreateActions submitLabel={tCommon('actions.next')} {...props} />;
};
