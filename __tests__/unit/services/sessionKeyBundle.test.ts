/**
 * @jest-environment node
 */
import {
  decryptCredentialBundle,
  generateP256KeyPair,
  getPublicKey,
} from '@turnkey/crypto';
import { uint8ArrayFromHexString, uint8ArrayToHexString } from '@turnkey/encoding';
import { sessionKeyBundle } from '@/services/sessionKeyBundle';
import { getTurnkeyClient } from '@/services/turnkey';

jest.mock('@/config/turnkey', () => ({
  turnkeyConfig: { apiBaseUrl: 'https://api.turnkey.test' },
}));

const compressedPublicKey = (privateKey: string) =>
  uint8ArrayToHexString(getPublicKey(uint8ArrayFromHexString(privateKey), true));

describe('sessionKeyBundle', () => {
  it("wraps the session key in Turnkey's credential-bundle format, to a fresh key of its own", () => {
    const session = generateP256KeyPair();

    const { credentialBundle, privateKey } = sessionKeyBundle(session.privateKey);

    expect(privateKey).not.toBe(session.privateKey);
    expect(decryptCredentialBundle(credentialBundle, privateKey)).toBe(
      session.privateKey,
    );
  });

  it('makes a new bundle and key each time', () => {
    const session = generateP256KeyPair();
    const first = sessionKeyBundle(session.privateKey);
    const second = sessionKeyBundle(session.privateKey);
    expect(second.privateKey).not.toBe(first.privateKey);
    expect(second.credentialBundle).not.toBe(first.credentialBundle);
  });

  // What every page's Turnkey client is built from: the stored bundle and key.
  it('opens to a Turnkey client that stamps with the session key itself', async () => {
    const session = generateP256KeyPair();
    const { credentialBundle, privateKey } = sessionKeyBundle(session.privateKey);

    const client = getTurnkeyClient({ authKey: credentialBundle, eKey: privateKey });
    const { stamp } = await client.stampGetWhoami({ organizationId: 'sub-1' });

    const header = JSON.parse(
      Buffer.from(stamp.stampHeaderValue, 'base64url').toString('utf8'),
    );
    expect(header.publicKey).toBe(compressedPublicKey(session.privateKey));
    expect(header.publicKey).toBe(session.publicKey);
  });
});
