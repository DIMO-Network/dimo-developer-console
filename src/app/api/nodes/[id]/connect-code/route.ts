import { nodeAction } from '@/services/nodeControl/route';

export const POST = nodeAction('connect-code', { answersNode: true });
