import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { ConfigurationList } from '@/app/license/[tokenId]/sharing/components/ConfigurationList';
import * as configurationsActions from '@/actions/configurations';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

jest.mock('@/actions/configurations', () => ({
  deleteConfiguration: jest.fn(),
}));

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }));
import { toast } from 'sonner';

const mockConfigs = [
  { id: 'abc123', configuration_name: 'My Config', entry_state: 'VEHICLE_MANAGER' },
  { id: 'def456', configuration_name: 'Another Config', entry_state: 'EMAIL_INPUT' },
];

const renderList = (redirectUris?: string[]) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ConfigurationList clientId="0xabc" tokenId={42} redirectUris={redirectUris} />
    </QueryClientProvider>,
  );

const rowOf = (name: string) => screen.getByText(name).closest('tr')!;

const respond = (body: unknown, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

describe('ConfigurationList', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn().mockResolvedValue(respond(mockConfigs));
  });

  it('lists the configurations from the route', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      respond([{ id: 'c1', configuration_name: 'Main', entry_state: 'EMAIL_INPUT' }]),
    );
    renderList();
    expect(await screen.findByText('Main')).toBeInTheDocument();
    // In its column, and under the name for a narrow card (CSS shows one).
    expect(screen.getAllByText('Login with DIMO')).toHaveLength(2);
    expect(global.fetch).toHaveBeenCalledWith('/api/configurations?clientId=0xabc');
  });

  it("shows each configuration's redirect URI and brand", async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      respond([
        {
          id: 'c1',
          configuration_name: 'Fleet',
          entry_state: 'VEHICLE_MANAGER',
          redirect_uri: 'https://app.test/callback',
          brand_name: 'Fleet App',
        },
        {
          id: 'c2',
          configuration_name: 'Plain',
          entry_state: 'EMAIL_INPUT',
          redirect_uri: 'https://app.test/callback',
          brand_name: '',
        },
      ]),
    );
    renderList(['https://app.test/callback']);
    await screen.findByText('Fleet');
    expect(
      screen.getByRole('columnheader', { name: 'Redirect URI' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Brand' })).toBeInTheDocument();
    expect(
      within(rowOf('Fleet')).getAllByText('https://app.test/callback'),
    ).not.toHaveLength(0);
    expect(within(rowOf('Fleet')).getByText('Fleet App')).toBeInTheDocument();
    // An empty brand is the workspace default.
    expect(within(rowOf('Plain')).getByText('Default')).toBeInTheDocument();
    expect(within(rowOf('Plain')).getByText('Brand: Default')).toBeInTheDocument();
    expect(screen.queryByText('Not on this license')).toBeNull();
  });

  it('flags a configuration whose redirect URI is no longer on the license', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      respond([
        {
          id: 'c1',
          configuration_name: 'Current',
          entry_state: 'EMAIL_INPUT',
          redirect_uri: 'https://app.test/callback',
          brand_name: '',
        },
        {
          id: 'c2',
          configuration_name: 'Stale',
          entry_state: 'EMAIL_INPUT',
          redirect_uri: 'https://old.app.test/callback',
          brand_name: '',
        },
      ]),
    );
    renderList(['https://app.test/callback']);
    await screen.findByText('Stale');
    expect(within(rowOf('Stale')).getAllByText('Not on this license')).not.toHaveLength(
      0,
    );
    expect(within(rowOf('Current')).queryByText('Not on this license')).toBeNull();
  });

  // Fields a console-api from before redirect_uri and brand_name doesn't send.
  it('shows a dash, not Default, when the API does not say', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      respond([{ id: 'c1', configuration_name: 'Main', entry_state: 'EMAIL_INPUT' }]),
    );
    renderList(['https://app.test/callback']);
    await screen.findByText('Main');
    expect(within(rowOf('Main')).getAllByText('—')).toHaveLength(2);
    expect(screen.queryByText('Default')).toBeNull();
    expect(screen.queryByText(/^Brand:/)).toBeNull();
    expect(screen.queryByText('Not on this license')).toBeNull();
  });

  it('says when the list could not be loaded', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(respond({}, 502));
    renderList();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load configurations.',
    );
    expect(screen.getByRole('alert')).not.toHaveTextContent(/reload/i);
  });

  it('loads the list again from Try again', async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce(respond({}, 502))
      .mockResolvedValueOnce(respond(mockConfigs));
    renderList();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('My Config')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('renders a list of configurations', async () => {
    renderList();
    await waitFor(() => {
      expect(screen.getByText('My Config')).toBeInTheDocument();
      expect(screen.getByText('Another Config')).toBeInTheDocument();
    });
  });

  it('renders empty state when no configurations exist', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(respond([]));
    renderList();
    await waitFor(() => {
      expect(screen.getByText(/no configurations yet/i)).toBeInTheDocument();
    });
  });

  it('never reads a failed load as a license with no configurations', async () => {
    (global.fetch as jest.Mock).mockRejectedValue(new Error('console-api is down'));
    renderList();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load configurations',
    );
    expect(screen.queryByText(/no configurations yet/i)).not.toBeInTheDocument();
  });

  it('says so when a delete fails, and keeps the row', async () => {
    (configurationsActions.deleteConfiguration as jest.Mock).mockRejectedValue(
      new Error('403'),
    );
    renderList();
    await screen.findByText('My Config');
    fireEvent.click(screen.getAllByRole('button', { name: /delete/i })[0]);
    fireEvent.click(screen.getByRole('button', { name: /confirm/i }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Failed to delete the configuration'),
    );
    expect(screen.getByText('My Config')).toBeInTheDocument();
  });

  it('shows confirm UI when delete is clicked', async () => {
    renderList();
    await waitFor(() => {
      expect(screen.getByText('My Config')).toBeInTheDocument();
    });
    const deleteButtons = screen.getAllByRole('button', { name: /delete/i });
    fireEvent.click(deleteButtons[0]);
    expect(screen.getByRole('button', { name: /confirm/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /cancel/i })).toBeInTheDocument();
  });

  it('reloads the list after a delete', async () => {
    (configurationsActions.deleteConfiguration as jest.Mock).mockResolvedValue(undefined);
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce(respond(mockConfigs))
      .mockResolvedValueOnce(respond([mockConfigs[1]]));
    renderList();
    await waitFor(() => {
      expect(screen.getByText('My Config')).toBeInTheDocument();
    });
    const deleteButtons = screen.getAllByRole('button', { name: /delete/i });
    fireEvent.click(deleteButtons[0]);
    fireEvent.click(screen.getByRole('button', { name: /confirm/i }));
    await waitFor(() => {
      expect(configurationsActions.deleteConfiguration).toHaveBeenCalledWith({
        id: 'abc123',
      });
    });
    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText('My Config')).not.toBeInTheDocument());
  });

  it('cancels delete when cancel is clicked', async () => {
    renderList();
    await waitFor(() => {
      expect(screen.getByText('My Config')).toBeInTheDocument();
    });
    const deleteButtons = screen.getAllByRole('button', { name: /delete/i });
    fireEvent.click(deleteButtons[0]);
    fireEvent.click(screen.getByRole('button', { name: /cancel/i }));
    expect(screen.queryByRole('button', { name: /confirm/i })).not.toBeInTheDocument();
  });
});
