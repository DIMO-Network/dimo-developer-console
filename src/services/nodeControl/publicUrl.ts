import 'server-only';

// The default in the runner's template, and what production uses.
const DIMO_NODE_CONTROL = 'https://node-control.dimo.xyz';

/**
 * The address a customer's runner asks for its jobs: the node-control this
 * console itself talks to. It is public, in the runner's template and in every
 * setup link. An owner checks a link against it, and so does the page.
 */
export const nodeControlPublicUrl = (): string => {
  try {
    const { protocol, origin } = new URL(process.env.NODE_CONTROL_URL ?? '');
    return protocol === 'https:' ? origin : DIMO_NODE_CONTROL;
  } catch {
    return DIMO_NODE_CONTROL;
  }
};
