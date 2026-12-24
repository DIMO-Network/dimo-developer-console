import { NoAccountError, type EmailCodeProof } from '@dimo-network/transactions/accounts';
import { generateP256KeyPair } from '@turnkey/crypto';

// Tests only. What the SDK's loginWithEmail proves for a code (EmailCodeProof),
// shaped as the real one is: a fresh session key, a verification token that
// names it (the claims signUpWithEmail reads), and the login signature.

const b64url = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

export const emailCodeProof = (): EmailCodeProof => {
  const key = generateP256KeyPair();
  return {
    verificationToken: `${b64url({ alg: 'ES256', typ: 'JWT' })}.${b64url({
      id: `token-${key.publicKey.slice(2, 10)}`,
      public_key: key.publicKey,
      contact: 'hidden',
    })}.dmVyaWZpY2F0aW9uLXNpZ25hdHVyZQ`,
    sessionKey: { privateKey: key.privateKey, publicKey: key.publicKey },
    clientSignature: {
      publicKey: key.publicKey,
      scheme: 'CLIENT_SIGNATURE_SCHEME_API_P256',
      message: '{"login":{}}',
      signature: `${key.publicKey.slice(2, 10)}${'5'.repeat(120)}`,
    },
  };
};

// accounts' 404 for a proven code with no account, as loginWithEmail throws it.
export const noAccountFor = (proof: EmailCodeProof) =>
  new NoAccountError('no account for this email', undefined, proof);

// What must never reach a log, a report, analytics, a URL, a cookie or a
// Server Action: the session's private key, the verification token, and the
// signature made with the key.
export const secretsOf = (proof: EmailCodeProof): string[] => [
  proof.sessionKey.privateKey,
  proof.verificationToken,
  proof.clientSignature.signature,
];
