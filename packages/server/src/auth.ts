import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type WebAuthnCredential,
} from '@simplewebauthn/server';
export type Flow = {
  signup: boolean;
  challenge: string;
  origin: string;
  device: string;
  name: string;
  piece: string;
};

export function begin({ origin, signup, name }: Pick<Flow, 'origin' | 'signup' | 'name'>) {
  const rpID = new URL(origin).hostname;
  if (!signup) return generateAuthenticationOptions({ rpID, userVerification: 'required' });
  return generateRegistrationOptions({
    rpID,
    rpName: 'Wheel & Deal',
    userName: name + ' · ' + crypto.randomUUID().slice(0, 6),
    userDisplayName: name,
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
}

export async function identity(f: Flow, data: any, lookup: (id: string) => WebAuthnCredential | undefined) {
  const common = { expectedChallenge: f.challenge, expectedOrigin: f.origin, expectedRPID: new URL(f.origin).hostname, requireUserVerification: true };
  if (f.signup) {
    const result = await verifyRegistrationResponse({ ...common, response: data });
    if (!result.verified) throw Error();
    const credential = result.registrationInfo.credential;
    return { id: 'passkey:' + credential.id, credential };
  }
  const credential = lookup('passkey:' + data.id);
  if (!credential) throw Error();
  const result = await verifyAuthenticationResponse({ ...common, response: data, credential });
  if (!result.verified) throw Error();
  return { id: 'passkey:' + credential.id, credential: { ...credential, counter: result.authenticationInfo.newCounter } };
}
