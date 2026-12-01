import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import configuration from '@/config';

const mockPayFee = jest.fn();
const mockMint = jest.fn();
jest.mock('@/hooks/useTransactions', () => ({
  usePayLicenseFee: () => mockPayFee,
  useMintLicense: () => mockMint,
}));
jest.mock('@/hooks/useGlobalAccount', () => ({
  useGlobalAccount: () => ({ currentUser: { smartContractAddress: '0xme' } }),
}));
jest.mock('@/hooks/useMixPanel', () => ({
  useMixPanel: () => ({ trackEvent: jest.fn() }),
}));
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('@sentry/nextjs', () => ({
  captureException: jest.fn(),
  captureMessage: jest.fn(),
}));
const mockWait = jest.fn();
jest.mock('@/utils/waitForLicense', () => ({
  ...jest.requireActual('@/utils/waitForLicense'),
  waitForLicense: (...args: unknown[]) => mockWait(...args),
}));
import { toast } from 'sonner';
import { Form } from '@/app/app/create/components/Form/Form';
import { LICENSE_LIST_QUERIES } from '@/utils/waitForLicense';

// The Issued event's second topic is the new token id, as a uint256.
const issued = (tokenId: number) => ({
  logs: [
    {
      topics: [configuration.ISSUED_TOPIC, `0x${tokenId.toString(16).padStart(64, '0')}`],
    },
  ],
});

const create = (name: string) => {
  const onSuccess = jest.fn();
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <Form onSuccess={onSuccess} />
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByPlaceholderText('My project'), {
    target: { value: name },
  });
  fireEvent.click(screen.getByRole('continue-button'));
  return { onSuccess, unmount: view.unmount };
};

describe('create developer license form', () => {
  beforeEach(() => {
    mockPayFee.mockReset().mockResolvedValue({});
    mockMint.mockReset().mockResolvedValue(issued(4321));
    mockWait.mockReset().mockResolvedValue('synced');
    (toast.success as jest.Mock).mockReset();
    (toast.error as jest.Mock).mockReset();
  });

  it('waits for the new license to be listable before closing, and never asks for a refresh', async () => {
    let indexed!: (sync: string) => void;
    mockWait.mockReturnValue(new Promise((resolve) => (indexed = resolve)));
    const { onSuccess } = create('Fleet');

    expect(await screen.findByText('Adding it to your licenses…')).toBeInTheDocument();
    const [, tokenId, isReady, options] = mockWait.mock.calls[0];
    expect(tokenId).toBe(4321);
    expect(options).toEqual({ refresh: LICENSE_LIST_QUERIES });
    expect(isReady(null)).toBe(false);
    expect(isReady({ tokenId: 4321 })).toBe(true);
    expect(onSuccess).not.toHaveBeenCalled();

    indexed('synced');
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith(
      'Developer license “Fleet” created',
      undefined,
    );
    expect(JSON.stringify((toast.success as jest.Mock).mock.calls)).not.toMatch(
      /refresh/i,
    );
  });

  it('closes and says the license is on its way when Identity is slow', async () => {
    mockWait.mockResolvedValue('pending');
    const { onSuccess } = create('Fleet');

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith('Developer license “Fleet” created', {
      description: expect.stringContaining('appear in your list on its own'),
    });
  });

  it('reports a license minted without an Issued log as created, not failed', async () => {
    mockMint.mockResolvedValue({ logs: [] });
    const { onSuccess } = create('Fleet');

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith('Developer license “Fleet” created');
    expect(toast.error).not.toHaveBeenCalled();
    expect(mockWait).not.toHaveBeenCalled();
  });

  it('does not close a dialog that was dismissed and opened again mid-wait', async () => {
    let indexed!: (sync: string) => void;
    mockWait.mockReturnValue(new Promise((resolve) => (indexed = resolve)));
    const { onSuccess, unmount } = create('Fleet');
    await screen.findByText('Adding it to your licenses…');

    unmount();
    indexed('synced');

    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(onSuccess).not.toHaveBeenCalled();
  });
});
