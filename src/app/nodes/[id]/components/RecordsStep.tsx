'use client';

import React, { useEffect, useState, type FC } from 'react';
import { useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { InformationCircleIcon } from '@heroicons/react/24/outline';
import { useNodeErrorText } from '@/app/nodes/components/nodeErrorText';
import { lastCheckedAt, RecordsTable } from '@/app/nodes/components/RecordsTable';
import { BYO_STEPS } from '@/app/nodes/components/steps';
import { Body, ErrorLine, Hint, WizardLayout } from '@/app/nodes/components/ui';
import { Button } from '@/components/Button';
import { nodeKeys } from '@/hooks/queries/useNodes';
import { useCheckRecords } from '@/hooks/useNodeActions';
import type { Node } from '@/types/node';
import { RATE_LIMIT_COOLDOWN_MS } from '@/utils/nodeErrors';
import { hostnameTaken } from '@/utils/nodeLinks';
import { CancelSetup } from './CancelSetup';
import { StateNote } from './StateNote';

export const RecordsStep: FC<{ node: Node }> = ({ node }) => {
  const t = useTranslations('nodes');
  const tCommon = useTranslations('common');
  const client = useQueryClient();
  const errorText = useNodeErrorText();
  const check = useCheckRecords(node.id);
  const [coolingDown, setCoolingDown] = useState(false);

  useEffect(() => {
    if (!coolingDown) return;
    const timer = setTimeout(() => {
      setCoolingDown(false);
      check.reset();
    }, RATE_LIMIT_COOLDOWN_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- check is new each render
  }, [coolingDown]);

  const allFound =
    node.records.length > 0 && node.records.every(({ status }) => status === 'found');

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
        onCheckNow={() =>
          check.mutate(undefined, {
            onError: ({ status }) => setCoolingDown(status === 429),
          })
        }
        checking={check.isPending}
        checkDisabled={coolingDown}
        intro={
          <div className="flex flex-col gap-2">
            {check.error && (
              <ErrorLine>{errorText(check.error, 'records-check')}</ErrorLine>
            )}
            <Body>{t('records.intro')}</Body>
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
          {t('records.unlocks')}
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
            disabled={!allFound || !!node.stateMessage}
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
