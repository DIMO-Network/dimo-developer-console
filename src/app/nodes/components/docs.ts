// Everything the Nodes pages link to outside the console. Each page must be on
// dimo-node-runner's main before NODES_ENABLED goes on in production.
const CUSTOMER_DOCS =
  'https://github.com/DIMO-Network/dimo-node-runner/blob/main/docs/customer';

export const BEFORE_YOU_START_URL = `${CUSTOMER_DOCS}/README.md#before-you-start`;
export const DELETE_THE_NODE_URL = `${CUSTOMER_DOCS}/revocation.md#delete-the-node`;
export const DELETE_WHAT_IS_LEFT_URL = `${CUSTOMER_DOCS}/revocation.md#delete-what-is-left`;
export const DELETE_BY_HAND_URL = `${CUSTOMER_DOCS}/revocation.md#delete-the-node-by-hand`;
export const USE_YOUR_NODE_URL = `${CUSTOMER_DOCS}/use-your-node.md`;
export const RUN_NODECTL_URL = `${CUSTOMER_DOCS}/run-nodectl-yourself.md`;
export const SUPPORT_EMAIL = 'developer-support@dimo.org';
