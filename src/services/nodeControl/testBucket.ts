import 'server-only';

/**
 * A second bucket the AWS setup links may take the runner's template from, for
 * testing a template before it is published: "<prefix>" for the buckets
 * "<prefix>-<region>", as node-control's own setting has it. Read on the
 * server, and never on in production, whatever the environment says there.
 */
export const testTemplateBucket = (): string | null => {
  const prefix = process.env.NODES_TEST_TEMPLATE_BUCKET?.trim() ?? '';
  return process.env.VERCEL_ENV !== 'production' &&
    /^[a-z0-9][a-z0-9-]{1,40}[a-z0-9]$/.test(prefix)
    ? prefix
    : null;
};
