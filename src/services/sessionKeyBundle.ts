import { generateP256KeyPair, hpkeEncrypt } from '@turnkey/crypto';
import { bs58check, uint8ArrayFromHexString } from '@turnkey/encoding';

// Turnkey's current sign-ins (STAMP_LOGIN for a passkey, OTP_LOGIN_V2 for an
// emailed code) make the console's own P-256 key the session's API key: there
// is no bundle from Turnkey any more. The console keeps a session as a
// credential bundle and the key it was encrypted to (the shared session, the
// renewal dialog, and every Turnkey client built from them), so the new key is
// wrapped the way Turnkey wrapped the old ones: HPKE to a fresh key, bs58check
// encoded, which is what decryptCredentialBundle reads. The bundle never leaves
// the browser.
export const sessionKeyBundle = (
  sessionPrivateKey: string,
): { credentialBundle: string; privateKey: string } => {
  const embedded = generateP256KeyPair();
  const credentialBundle = bs58check.encode(
    hpkeEncrypt({
      plainTextBuf: uint8ArrayFromHexString(sessionPrivateKey),
      targetKeyBuf: uint8ArrayFromHexString(embedded.publicKeyUncompressed),
    }),
  );
  return { credentialBundle, privateKey: embedded.privateKey };
};
