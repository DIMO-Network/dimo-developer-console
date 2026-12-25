import type { NextRequest } from 'next/server';
import { readJson } from '@/app/api/auth/sameOrigin';
import { nodeControlRequest } from '@/services/nodeControl/client';
import {
  invalid,
  publicNodes,
  withNode,
  type NodeRouteParams,
} from '@/services/nodeControl/route';
import type { MaintenanceWindow, Node } from '@/types/node';

type Patch = Pick<Node, 'channel' | 'maintenanceWindow' | 'notifyEmail'>;

const isInt = (value: unknown, min: number, max: number): value is number =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max;

// null resets to DIMO's default window; undefined means the value is refused.
const windowOf = (value: unknown): MaintenanceWindow | null | undefined => {
  if (value === null) return null;
  if (typeof value !== 'object') return undefined;
  const { weekday, startHourUTC, durationHours } = value as Record<string, unknown>;
  if (weekday !== null && !isInt(weekday, 0, 6)) return undefined;
  if (!isInt(startHourUTC, 0, 23) || !isInt(durationHours, 1, 8)) return undefined;
  return {
    weekday: weekday as MaintenanceWindow['weekday'],
    startHourUTC,
    durationHours,
  };
};

export const GET = (request: NextRequest, context: NodeRouteParams) =>
  withNode(request, context, (token, id) =>
    publicNodes(nodeControlRequest(token, 'GET', `/v1/nodes/${id}`)),
  );

export const PATCH = (request: NextRequest, context: NodeRouteParams) =>
  withNode(
    request,
    context,
    async (token, id) => {
      const body = await readJson(request);
      const patch: Partial<Patch> = {};
      if ('channel' in body) {
        // DIMO sets 'internal' itself.
        if (body.channel !== 'regular' && body.channel !== 'slow') {
          return invalid('channel');
        }
        patch.channel = body.channel;
      }
      if ('maintenanceWindow' in body) {
        const window = windowOf(body.maintenanceWindow);
        if (window === undefined) return invalid('maintenanceWindow');
        patch.maintenanceWindow = window;
      }
      if ('notifyEmail' in body) {
        // It can be changed, never cleared.
        if (typeof body.notifyEmail !== 'string' || !body.notifyEmail.trim()) {
          return invalid('notifyEmail');
        }
        patch.notifyEmail = body.notifyEmail;
      }
      return publicNodes(nodeControlRequest(token, 'PATCH', `/v1/nodes/${id}`, patch));
    },
    { write: true },
  );
