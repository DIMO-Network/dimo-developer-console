jest.mock('next/headers', () => ({ cookies: jest.fn() }));
jest.mock('jose', () => ({ createRemoteJWKSet: jest.fn(), jwtVerify: jest.fn() }));
jest.mock('@/services/user', () => ({
  existUserByEmailOrAddress: jest.fn(),
  getUserByToken: jest.fn(),
}));
import { getConsoleUser, getUser } from '@/actions/user';
import * as userActions from '@/actions/user';
import { existUserByEmailOrAddress, getUserByToken } from '@/services/user';

const onConsole = { existItem: true, role: 'owner', currentWallet: '0x1' };

// The sign-in asks console-api alone; accounts is asked in the browser, on v2.
describe('getConsoleUser', () => {
  it('says whether the console has an account for the email, and its wallet', async () => {
    (existUserByEmailOrAddress as jest.Mock).mockResolvedValue(onConsole);
    await expect(getConsoleUser('dev@x.test')).resolves.toEqual({
      exists: true,
      currentWallet: '0x1',
    });
    expect(existUserByEmailOrAddress).toHaveBeenCalledWith('dev@x.test');
  });

  it('answers no account for someone the console does not know', async () => {
    (existUserByEmailOrAddress as jest.Mock).mockResolvedValue({ existItem: false });
    await expect(getConsoleUser('new@x.test')).resolves.toEqual({
      exists: false,
      currentWallet: null,
    });
  });

  it('takes an email and nothing else', async () => {
    expect(getConsoleUser.length).toBe(1);
    await expect(getConsoleUser({} as unknown as string)).rejects.toThrow();
    expect(existUserByEmailOrAddress).not.toHaveBeenCalled();
  });

  it("no longer has the v1 lookup's or recovery's actions", () => {
    expect(userActions).not.toHaveProperty('getUserInformation');
    expect(userActions).not.toHaveProperty('createUserGlobalAccount');
    expect(userActions).not.toHaveProperty('saveRecoveredPasskey');
  });

  // A Server Action is a public endpoint: one nothing calls only widens it.
  it('has no lookup by email or address beside getConsoleUser', () => {
    expect(userActions).not.toHaveProperty('existUserEmailOrAddress');
  });
});

describe('getUser', () => {
  it('answers null when the lookup fails', async () => {
    (getUserByToken as jest.Mock).mockRejectedValue(new Error('401'));

    await expect(getUser()).resolves.toBeNull();
  });
});
