import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNodeErrorText } from '@/app/nodes/components/nodeErrorText';
import { lastCheckedAt } from '@/app/nodes/components/RecordsTable';
import { nodeKeys } from '@/hooks/queries/useNodes';
import { useCheckRecords } from '@/hooks/useNodeActions';
import type { Node } from '@/types/node';
import { RATE_LIMIT_COOLDOWN_MS } from '@/utils/nodeErrors';

const ASK_EVERY_MS = 5_000;
const ASK_TIMES = 12;

/** "Check now": what RecordsTable needs for the button, and why a click failed. */
export const useRecordsCheck = (node: Node) => {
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

  // node-control says yes first and looks afterwards, and a running node is asked
  // for only once a minute: until there is a newer result, ask more often.
  const checkedAt = lastCheckedAt(node.records);
  const [asked, setAsked] = useState<{ since: string | null; left: number } | null>(null);
  const waiting = asked?.since === checkedAt && asked.left > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => {
      setAsked((now) => now && { ...now, left: now.left - 1 });
      void client.invalidateQueries({ queryKey: nodeKeys.node(node.id) });
    }, ASK_EVERY_MS);
    return () => clearTimeout(timer);
  }, [waiting, asked, client, node.id]);

  return {
    table: {
      onCheckNow: () =>
        check.mutate(undefined, {
          onSuccess: () => setAsked({ since: checkedAt, left: ASK_TIMES }),
          onError: ({ status }) => setCoolingDown(status === 429),
        }),
      checking: check.isPending,
      checkDisabled: coolingDown,
    },
    error: check.error && errorText(check.error, 'records-check'),
  };
};
