import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mockProcess = jest.fn();
jest.mock('@/hooks/useContractGA', () => ({
  useContractGA: () => ({ processTransactions: mockProcess }),
}));
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }));
const mockWait = jest.fn();
jest.mock('@/utils/waitForLicense', () => ({
  ...jest.requireActual('@/utils/waitForLicense'),
  waitForLicense: (...args: unknown[]) => mockWait(...args),
}));
import { toast } from 'sonner';
import { WorkspaceNameModal } from '@/components/WorkspaceNameModal/WorkspaceNameModal';
import { LICENSE_NAME_QUERIES } from '@/utils/waitForLicense';

const license = { tokenId: 42, alias: 'Fleet' };

const rename = (value: string) => {
  const setIsOpen = jest.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <WorkspaceNameModal isOpen setIsOpen={setIsOpen} license={license} />
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByPlaceholderText('Enter developer license name'), {
    target: { value },
  });
  fireEvent.click(screen.getByText('Save changes'));
  return { setIsOpen };
};

describe('WorkspaceNameModal', () => {
  beforeEach(() => {
    mockProcess.mockReset();
    mockWait.mockReset().mockResolvedValue('synced');
    (toast.success as jest.Mock).mockReset();
    (toast.error as jest.Mock).mockReset();
  });

  it('stops a name the contract would refuse before it costs a transaction', async () => {
    rename('x'.repeat(33));

    expect(await screen.findByText(/at most 32/)).toBeInTheDocument();
    expect(mockProcess).not.toHaveBeenCalled();
  });

  it('counts bytes, as the contract does, not letters', async () => {
    rename('é'.repeat(17));

    expect(await screen.findByText(/at most 32/)).toBeInTheDocument();
    expect(mockProcess).not.toHaveBeenCalled();
  });

  it('sends the longest name the contract accepts', async () => {
    mockProcess.mockResolvedValue({ success: true });
    const { setIsOpen } = rename('x'.repeat(32));

    await waitFor(() => expect(setIsOpen).toHaveBeenCalledWith(false));
    expect(mockProcess).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalled();
  });

  it('does not report a rename that reverted as done', async () => {
    mockProcess.mockResolvedValue({ success: false });
    const { setIsOpen } = rename('New name');

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Failed to update developer license name'),
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(setIsOpen).not.toHaveBeenCalled();
    expect(mockWait).not.toHaveBeenCalled();
  });

  it('holds the dialog until Identity has the new name, then closes without asking for a refresh', async () => {
    mockProcess.mockResolvedValue({ success: true });
    let indexed!: (sync: string) => void;
    mockWait.mockReturnValue(new Promise((resolve) => (indexed = resolve)));
    const { setIsOpen } = rename('New name');

    await waitFor(() => expect(mockWait).toHaveBeenCalled());
    const [, tokenId, isReady, options] = mockWait.mock.calls[0];
    expect(tokenId).toBe(42);
    // Ready once Identity answers with this name: not the old one, and not an
    // earlier rename's that is still landing.
    expect(isReady({ tokenId: 42, alias: 'Fleet' })).toBe(false);
    expect(isReady({ tokenId: 42, alias: 'Earlier rename' })).toBe(false);
    expect(isReady({ tokenId: 42, alias: 'New name' })).toBe(true);
    expect(options).toEqual({ refresh: LICENSE_NAME_QUERIES });
    expect(setIsOpen).not.toHaveBeenCalled();

    // Not dismissable while it waits: the save would close a reopened dialog.
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(setIsOpen).not.toHaveBeenCalled();

    indexed('synced');
    await waitFor(() => expect(setIsOpen).toHaveBeenCalledWith(false));
    expect(toast.success).toHaveBeenCalledWith('Developer license renamed', undefined);
  });

  it('closes and says the name is on its way when Identity is slow', async () => {
    mockProcess.mockResolvedValue({ success: true });
    mockWait.mockResolvedValue('pending');
    const { setIsOpen } = rename('New name');

    await waitFor(() => expect(setIsOpen).toHaveBeenCalledWith(false));
    expect(toast.success).toHaveBeenCalledWith('Developer license renamed', {
      description: expect.stringContaining('update on its own'),
    });
  });

  it('closes without a transaction when the name did not change', async () => {
    const { setIsOpen } = rename('Fleet');

    await waitFor(() => expect(setIsOpen).toHaveBeenCalledWith(false));
    expect(mockProcess).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });
});
