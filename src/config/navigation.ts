import React from 'react';
import {
  CarRentalIcon,
  ComputerIcon,
  HomeIcon,
  IntegrationIcon,
  MonitorHeartIcon,
  SettingsIcon,
  SummarizeIcon,
  ConnectionsIcon,
  DeveloperBoardIcon,
} from '@/components/Icons';
import { TEMPLATE_EDITOR_ENABLED } from '@/utils/featureFlags';

const LICENSE_VEHICLE_DETAIL_REGEX = /^\/license\/\d+\/vehicles\/\d+$/;
// The license and every page under its tabs.
const LICENSE_REGEX = /^\/license\/\d+(\/(vehicles|sharing|api-keys)(\/.*)?)?$/;
const TEMPLATE_EDIT_REGEX = /^\/templates\/[^/]+$/;
const CREATE_WEBHOOK_REGEX = /^\/webhooks\/create\/[^/]+$/;
const EDIT_WEBHOOK_REGEX = /^\/webhooks\/edit\/[^/]+\/[^/]+$/;
const CREATE_CONNECTION_REGEX = /^\/connections\/create\/[^/]+$/;
const CONNECTION_DETAILS_REGEX = /^\/connections\/[^/]+$/;
const NEW_NODE_REGEX = /^\/nodes\/new(\/.*)?$/;
const NODE_REGEX = /^\/nodes\/[^/]+$/;

export const getPageTitle = (path: string) => {
  const staticPageTitle = pageTitles[path];
  if (staticPageTitle) return staticPageTitle;
  // Ahead of LICENSE_REGEX, which matches it too.
  if (LICENSE_VEHICLE_DETAIL_REGEX.test(path)) return 'navigation.pageTitles.vehicle';
  if (LICENSE_REGEX.test(path)) return 'navigation.pageTitles.licenseDetails';
  if (CREATE_WEBHOOK_REGEX.test(path)) return 'navigation.pageTitles.createWebhook';
  if (EDIT_WEBHOOK_REGEX.test(path)) return 'navigation.pageTitles.editWebhook';
  if (CREATE_CONNECTION_REGEX.test(path)) return 'navigation.pageTitles.createConnection';
  if (CONNECTION_DETAILS_REGEX.test(path))
    return 'navigation.pageTitles.connectionDetails';
  // Ordered before TEMPLATE_EDIT_REGEX, which would otherwise match
  // /templates/new and title the create page "Edit template".
  if (path === '/templates/new') return 'navigation.pageTitles.newTemplate';
  if (TEMPLATE_EDIT_REGEX.test(path)) return 'navigation.pageTitles.editTemplate';
  // Ahead of NODE_REGEX, which matches /nodes/new too.
  if (NEW_NODE_REGEX.test(path)) return 'navigation.pageTitles.newNode';
  if (NODE_REGEX.test(path)) return 'navigation.pageTitles.node';
};

// Message keys in the common namespace; the header translates them.
const pageTitles: Record<string, string> = {
  '/': 'navigation.pageTitles.home',
  '/app': 'navigation.pageTitles.home',
  '/licenses': 'navigation.pageTitles.licenses',
  '/webhooks': 'navigation.pageTitles.webhooks',
  '/templates': 'navigation.pageTitles.templates',
  '/connections': 'navigation.pageTitles.connections',
  '/nodes': 'navigation.pageTitles.nodes',
  '/settings': 'navigation.pageTitles.settings',
  '/support': 'navigation.pageTitles.support',
};

export type NavItem = {
  labelKey: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  icon: React.FC<any>;
  iconClassName: string;
  link: string | (() => void);
  external: boolean;
  disabled: boolean;
  hidden?: boolean;
};

export type NavSection = {
  labelKey: string;
  items: NavItem[];
};

export const bottomMenu: NavItem[] = [
  {
    labelKey: 'navigation.items.settings',
    icon: SettingsIcon,
    iconClassName: 'h-5 w-5',
    link: '/settings',
    external: false,
    disabled: false,
  },
];

export const getNavSections = (
  includeConnections: boolean = true,
  {
    isMember = false,
    showNodes = false,
  }: { isMember?: boolean; showNodes?: boolean } = {},
): NavSection[] => [
  {
    labelKey: 'navigation.sections.workspace',
    items: [
      {
        labelKey: 'navigation.items.home',
        icon: HomeIcon,
        iconClassName: 'h-4 w-4',
        link: '/app',
        external: false,
        disabled: false,
      },
      {
        labelKey: 'navigation.items.licenses',
        icon: DeveloperBoardIcon,
        iconClassName: 'h-4 w-4',
        link: '/licenses',
        external: false,
        disabled: false,
      },
      {
        labelKey: 'navigation.items.webhooks',
        icon: IntegrationIcon,
        iconClassName: 'h-4 w-4',
        link: '/webhooks',
        external: false,
        disabled: false,
        // Owner-only (Task 9): a member's webhook outlives their membership,
        // and connection keys are secrets.
        hidden: isMember,
      },
      {
        labelKey: 'navigation.items.templates',
        icon: CarRentalIcon,
        iconClassName: 'h-4 w-4',
        link: '/templates',
        external: false,
        disabled: !TEMPLATE_EDITOR_ENABLED,
      },
      ...(includeConnections
        ? [
            {
              labelKey: 'navigation.items.connections',
              icon: ConnectionsIcon,
              iconClassName: 'h-4 w-4',
              link: '/connections',
              external: false,
              disabled: false,
              // Owner-only (Task 9): a member's webhook outlives their membership,
              // and connection keys are secrets.
              hidden: isMember,
            },
          ]
        : []),
      {
        labelKey: 'navigation.items.nodes',
        icon: ComputerIcon,
        iconClassName: 'h-4 w-4',
        link: '/nodes',
        external: false,
        disabled: false,
        // Only for an account that may deploy a node or already has one.
        hidden: !showNodes,
      },
    ],
  },
  {
    labelKey: 'navigation.sections.resources',
    items: [
      {
        labelKey: 'navigation.items.documentation',
        icon: SummarizeIcon,
        iconClassName: 'h-4 w-4',
        link: 'https://dimo.org/docs',
        external: true,
        disabled: false,
      },
      {
        labelKey: 'navigation.items.apiStatus',
        icon: MonitorHeartIcon,
        iconClassName: 'h-4 w-4',
        link: 'https://stats.uptimerobot.com/snU0rkEEah',
        external: true,
        disabled: false,
      },
    ],
  },
];
