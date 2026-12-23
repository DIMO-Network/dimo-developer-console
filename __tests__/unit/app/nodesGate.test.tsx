import React from 'react';
import { render, screen } from '@testing-library/react';

jest.mock('@/layouts/AuthorizedLayout/AuthorizedRouteLayout', () => ({
  authorizedRouteLayout:
    () =>
    ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const access = jest.fn();
jest.mock('@/hooks/queries/useNodes', () => ({ useNodesAccess: () => access() }));

const flags = { NODES_ENABLED: true };
jest.mock('@/utils/featureFlags', () => ({
  get NODES_ENABLED() {
    return flags.NODES_ENABLED;
  },
}));

import Layout from '@/app/nodes/layout';
import NewLayout from '@/app/nodes/new/layout';

const renderSection = (
  state: { allowed: boolean; hasNodes: boolean; isLoading?: boolean },
  enabled = true,
) => {
  access.mockReturnValue({ isLoading: false, ...state });
  flags.NODES_ENABLED = enabled;
  render(
    <Layout>
      <p>nodes page</p>
    </Layout>,
  );
};

const UNAVAILABLE = 'Nodes are not available yet';

describe('nodes section gate', () => {
  it('shows the unavailable notice when the flag is off', () => {
    renderSection({ allowed: true, hasNodes: true }, false);
    expect(screen.getByText(UNAVAILABLE)).toBeInTheDocument();
    expect(screen.queryByText('nodes page')).not.toBeInTheDocument();
  });

  it('shows the unavailable notice to a caller who may not create and has no nodes', () => {
    renderSection({ allowed: false, hasNodes: false });
    expect(screen.getByText(UNAVAILABLE)).toBeInTheDocument();
    expect(screen.queryByText('nodes page')).not.toBeInTheDocument();
  });

  it('renders the nodes pages for an allowed caller', () => {
    renderSection({ allowed: true, hasNodes: false });
    expect(screen.getByText('nodes page')).toBeInTheDocument();
  });

  it('renders the nodes pages for a de-listed owner who still has nodes', () => {
    renderSection({ allowed: false, hasNodes: true });
    expect(screen.getByText('nodes page')).toBeInTheDocument();
  });

  it('says nodes are temporarily unavailable when access is not known', () => {
    access.mockReturnValue({
      allowed: false,
      hasNodes: false,
      isLoading: false,
      isError: true,
    });
    flags.NODES_ENABLED = true;
    render(
      <Layout>
        <p>nodes page</p>
      </Layout>,
    );
    expect(screen.getByText('Nodes are temporarily unavailable.')).toBeInTheDocument();
    expect(screen.queryByText(UNAVAILABLE)).not.toBeInTheDocument();
  });

  it('shows the loader while access is loading', () => {
    renderSection({ allowed: false, hasNodes: false, isLoading: true });
    expect(screen.queryByText('nodes page')).not.toBeInTheDocument();
    expect(screen.queryByText(UNAVAILABLE)).not.toBeInTheDocument();
    expect(document.querySelector('.loader')).toBeInTheDocument();
  });
});

describe('create gate', () => {
  const renderNew = (allowed: boolean) => {
    access.mockReturnValue({ allowed, hasNodes: true, isLoading: false });
    flags.NODES_ENABLED = true;
    render(
      <NewLayout>
        <p>new node</p>
      </NewLayout>,
    );
  };

  it('keeps an account that may not create out of the deploy pages', () => {
    renderNew(false);
    expect(screen.getByText("Your account can't deploy new nodes")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to nodes' })).toHaveAttribute(
      'href',
      '/nodes',
    );
    expect(screen.queryByText('new node')).not.toBeInTheDocument();
  });

  it('lets an allowed account in', () => {
    renderNew(true);
    expect(screen.getByText('new node')).toBeInTheDocument();
  });
});
