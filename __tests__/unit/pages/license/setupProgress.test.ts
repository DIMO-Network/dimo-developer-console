import { countApiKeys, setupProgress } from '@/app/license/[tokenId]/setupProgress';
import type { LicenseSignerRecord, SignerKind } from '@/types/team';

const rec = (kind: SignerKind, note: string | null = null): LicenseSignerRecord => ({
  signerAddress: '0x0000000000000000000000000000000000000000',
  kind,
  note,
  holders: [],
  createdAt: '2026-01-01T00:00:00Z',
  createdBy: null,
  disabledAt: null,
  disabledBy: null,
});

describe('countApiKeys', () => {
  it('counts a signer the registry has never seen (keys from before the registry)', () =>
    expect(countApiKeys({ signers: ['0xAAA'], registry: new Map() })).toBe(1));

  it('does not count the console key or member wallets', () =>
    expect(
      countApiKeys({
        signers: ['0xAAA', '0xBBB'],
        registry: new Map([
          ['0xaaa', rec('API_KEY', 'Console')],
          ['0xbbb', rec('MEMBER')],
        ]),
      }),
    ).toBe(0));

  it('matches addresses case-insensitively', () =>
    expect(
      countApiKeys({
        signers: ['0xAAA'],
        registry: new Map([['0xaaa', rec('API_KEY')]]),
      }),
    ).toBe(1));
});

describe('setupProgress', () => {
  it('is complete with a redirect URI and an API key, whatever the sharing links', () => {
    const p = setupProgress({
      tokenId: 42,
      redirectUriCount: 1,
      apiKeyCount: 1,
      sharingLinkCount: 0,
    });
    expect(p).toMatchObject({
      complete: true,
      requiredDone: 2,
      requiredTotal: 2,
    });
    expect(p.steps.find((s) => s.id === 'sharingLink')).toMatchObject({
      required: false,
      done: false,
      href: '/license/42/sharing/new',
    });
  });

  it('points the redirect URI step at Sharing and the API key step at API keys', () => {
    const p = setupProgress({
      tokenId: 42,
      redirectUriCount: 0,
      apiKeyCount: 0,
      sharingLinkCount: 3,
    });
    expect(p).toMatchObject({ complete: false, requiredDone: 0 });
    expect(p.steps.slice(0, 2).map((s) => s.href)).toEqual([
      '/license/42/sharing',
      '/license/42/api-keys',
    ]);
  });
});
