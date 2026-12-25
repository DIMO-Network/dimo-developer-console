export type NodeState =
  | 'pending-records'
  | 'pending-connect'
  | 'deploying'
  | 'running'
  | 'needs-connection-update'
  | 'disconnected'
  | 'failed'
  | 'destroying'
  | 'retired';
export type HostnameState = 'pending' | 'active' | 'moved' | 'retired';
export type RecordStatus = 'found' | 'missing' | 'mismatch';
export type RecordPurpose = 'ownership' | 'traffic' | 'certificate';
export type NodeMode = 'managed' | 'byo';
export type NodeCloud = 'aws' | 'gcp';
export type Channel = 'internal' | 'regular' | 'slow';
export type JobCommand = 'create' | 'upgrade' | 'verify' | 'destroy';
export type RunCommand = JobCommand | 'preview' | 'drift';
export type RunState = 'queued' | 'running' | 'succeeded' | 'failed' | 'refused';
export type Refusal =
  | 'destroy-not-allowed'
  | 'release-floor'
  | 'bad-signature'
  | 'bad-image'
  | 'expired'
  | 'bad-job';
export type ErrorCode =
  | 'unauthenticated'
  | 'not-allowed'
  | 'not-found'
  | 'invalid'
  | 'id-taken'
  | 'limit-reached'
  | 'wrong-state'
  | 'rate-limited'
  | 'unavailable';

export interface DnsRecord {
  purpose: RecordPurpose;
  type: 'TXT' | 'CNAME';
  name: string;
  value: string;
  status: RecordStatus;
  checkedAt: string | null;
  message?: string;
} // message: e.g. 'proxied by Cloudflare: turn proxying off' (a BYO customer's own DNS)
export interface NodeHost {
  service: string;
  url: string;
} // service: dq | din | dauth | vt | storage-node | …
export interface ReleaseRef {
  seq: number;
  name: string;
  createdAt: string;
}
export interface MaintenanceWindow {
  weekday: 0 | 1 | 2 | 3 | 4 | 5 | 6 | null;
  startHourUTC: number;
  durationHours: number;
} // 0 = Sunday, null = daily; 0–23; 1–8
export interface NodeConnection {
  state: 'not-connected' | 'connected' | 'stale' | 'disconnected';
  lastPollAt: string | null;
  allowDestroy: boolean | null; // the runner's last reported destroy consent; null = not reported yet. Never a default for a consent command: only the owner's own choice is
  paused: boolean;
} // the runner's last `paused` signal
export interface Node {
  id: string;
  state: NodeState;
  mode: NodeMode;
  cloud: NodeCloud;
  region: string;
  hostname: string | null;
  hostnameState: HostnameState | null;
  hosts: NodeHost[];
  records: DnsRecord[];
  release: ReleaseRef | null;
  availableRelease: ReleaseRef | null;
  channel: Channel;
  maintenanceWindow: MaintenanceWindow | null;
  connection: NodeConnection;
  templateVersion: number | null;
  lastHeartbeatAt: string | null;
  certificateNotAfter: string | null;
  createdAt: string;
  exportUntil: string | null; // managed teardown: data export window end
  notifyEmail?: string; // where owner notices go; the owner can change it. Absent only after erasure
  stateMessage?: string; // why the node is failed or waiting (vending, account limits) when no run explains it
  connectUrl?: string; // the link that lets a vehicle's controller send its data here through DIMO's relay; absent until the node can take data
  aws?: {
    accountId: string | null; // the bound account; null before the runner enrolled
    expectedAccountId?: string; // the owner entered it at creation: enrollment binds only this one
    stackName: string;
  };
  gcp?: { project: string; bootstrapCommand: string };
}
export interface CreateNodeInput {
  nodeId: string;
  mode: NodeMode;
  cloud: NodeCloud;
  region: string;
  notifyEmail: string; // required; the console defaults it to the account email
  hostname?: string;
  gcpProject?: string;
  awsAccountId?: string;
} // BYO AWS only: enrollment binds only this account
export interface ConnectInfo {
  awsQuickCreateURL?: string;
  awsStackUpdateURL?: string;
  gcpCloudShellCommand?: string;
  gcpCloudShellURL?: string;
  jobSigningPublicKey?: string;
} // the JobSigningPublicKey value the link sets, shown to paste if the console doesn't pre-fill it (FR M38)
export interface CreateNodeResult {
  nodeId: string;
  enrollmentToken?: string;
  records: DnsRecord[];
  connect: ConnectInfo;
}
export interface ReconnectResult {
  enrollmentToken?: string;
  connect: ConnectInfo;
}
export interface RunEvent {
  state: 'running' | 'succeeded' | 'failed';
  step?: string;
  stepIndex?: number;
  stepTotal?: number;
  message?: string;
  time: string;
}
export interface Run {
  runId: string;
  nodeId: string;
  command: RunCommand;
  state: RunState;
  releaseSeq: number | null;
  queuedAt: string;
  startedAt: string | null;
  endedAt: string | null;
  refusal?: Refusal;
  message?: string;
}
export interface RunWithEvents extends Run {
  events: RunEvent[];
}
export interface NodeControlError {
  code: string;
  message: string;
  field?: string;
} // code: an ErrorCode; show unknown codes generically
