// Off until the template backend (definitions worker writes, entitlement) is
// ready for production. Set NEXT_PUBLIC_TEMPLATE_EDITOR_ENABLED=true in an
// environment to turn the template editor on there; it is read at build time.
export const TEMPLATE_EDITOR_ENABLED =
  process.env.NEXT_PUBLIC_TEMPLATE_EDITOR_ENABLED === 'true';

// Off until part 1 enforces the signer check in an environment and the team
// live pass succeeds there (contracts Rollout 5). While off: no Grant, no Data
// access column, members don't get Vehicles; teams and the key registry stay.
export const TEAM_DATA_ACCESS_ENABLED =
  process.env.NEXT_PUBLIC_TEAM_DATA_ACCESS_ENABLED === 'true';

// Off until node-control's console API serves in an environment. While off:
// no Nodes entry in the menu, and every /nodes page and route answers as if
// it did not exist. node-control's own allowlist decides who may create one.
export const NODES_ENABLED = process.env.NEXT_PUBLIC_NODES_ENABLED === 'true';

// Off until nodes on DIMO's cloud can be created in an environment. While
// off, only "In your cloud" can be chosen.
export const NODES_MANAGED_ENABLED =
  process.env.NEXT_PUBLIC_NODES_MANAGED_ENABLED === 'true';

// Off until login.dimo.org's page for connecting a vehicle to a node is live.
// While off, a node's connect link is offered for fleets using dimocli only.
export const NODES_CONNECT_PAGE_ENABLED =
  process.env.NEXT_PUBLIC_NODES_CONNECT_PAGE_ENABLED === 'true';

// Not a flag: the domain of nodes on DIMO's cloud (<service>.<node>.<zone>),
// read at build time like the flags above. Empty when unset.
export const NODES_ZONE = (process.env.NEXT_PUBLIC_NODES_ZONE ?? '')
  .trim()
  .toLowerCase()
  .replace(/\.$/, '');
