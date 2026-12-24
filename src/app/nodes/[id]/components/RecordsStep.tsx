'use client';

import React, { type FC } from 'react';
import { useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { InformationCircleIcon } from '@heroicons/react/24/outline';
import {
  allFound,
  lastCheckedAt,
  RecordsTable,
} from '@/app/nodes/components/RecordsTable';
import { BYO_STEPS } from '@/app/nodes/components/steps';
import { Body, ErrorLine, Hint, WizardLayout } from '@/app/nodes/components/ui';
import { Button } from '@/components/Button';
import { nodeKeys } from '@/hooks/queries/useNodes';
import type { Node } from '@/types/node';
import { hostnameTaken } from '@/utils/nodeLinks';
import { CancelSetup } from './CancelSetup';
import { StateNote } from './StateNote';
import { useRecordsCheck } from './useRecordsCheck';

export const RecordsStep: FC<{ node: Node }> = ({ node }) => {
  const t = useTranslations('nodes');
  const tCommon = useTranslations('common');
  const client = useQueryClient();
  const check = useRecordsCheck(node);

  // No record brings this one further.
  const taken = hostnameTaken(node);

  return (
    <WizardLayout
      trail={[{ label: node.id }]}
      title={t('wizard.records')}
      steps={BYO_STEPS}
      current={2}
    >
      <StateNote node={node} />
      <RecordsTable
        records={node.records}
        hostname={node.hostname ?? node.id}
        hostnameState={node.hostnameState}
        checkedAt={lastCheckedAt(node.records)}
        {...check.table}
        intro={
          <div className="flex flex-col gap-2">
            {check.error && <ErrorLine>{check.error}</ErrorLine>}
            <Body>{t('records.intro')}</Body>
            <Body>{t('records.stay')}</Body>
            <Body>{t('records.nameHint')}</Body>
          </div>
        }
      />
      {!taken && (
        <p className="flex items-center gap-3 rounded-card bg-control px-4 py-3 text-body-sm text-fg">
          <InformationCircleIcon
            aria-hidden="true"
            className="size-5 shrink-0 text-muted"
          />
          {/* Its runner can be connected already, and then nothing is left to unlock. */}
          {t(
            node.connection.state === 'not-connected'
              ? 'records.unlocks'
              : 'records.deploys',
          )}
        </p>
      )}
      <Hint>{t('records.setupExpires')}</Hint>
      <div className="mt-2 flex flex-wrap justify-between gap-4">
        <CancelSetup id={node.id} />
        {/* The page moves on by itself once node-control sees the records. */}
        {!taken && (
          <Button
            className="min-w-40"
            // Found or not, something else holds the node up.
            disabled={
              !node.records.length || !allFound(node.records) || !!node.stateMessage
            }
            onClick={() =>
              void client.invalidateQueries({ queryKey: nodeKeys.node(node.id) })
            }
          >
            {tCommon('actions.next')}
          </Button>
        )}
      </div>
    </WizardLayout>
  );
};
