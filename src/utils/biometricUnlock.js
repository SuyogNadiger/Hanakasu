function randomBytes(length) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

function decodeCredentialId(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
}

export async function registerBiometricUnlock(userName) {
  if (!window.PublicKeyCredential || !navigator.credentials) {
    throw new Error("Biometric unlock is not supported by this browser.");
  }

  const credential = await navigator.credentials.create({
    publicKey: {
      challenge: randomBytes(32),
      rp: { name: "Hanakasu Mantri" },
      user: {
        id: randomBytes(16),
        name: userName || "Hanakasu Mantri user",
        displayName: userName || "Hanakasu Mantri",
      },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
      ],
      authenticatorSelection: {
        authenticatorAttachment: "platform",
        residentKey: "preferred",
        userVerification: "required",
      },
      timeout: 60000,
    },
  });

  if (!credential) {
    throw new Error("The device did not create a biometric credential.");
  }
  return credential.id;
}

export async function authenticateWithBiometric(credentialId) {
  if (!credentialId || !navigator.credentials) {
    throw new Error("Biometric unlock is not configured on this device.");
  }

  const credential = await navigator.credentials.get({
    publicKey: {
      challenge: randomBytes(32),
      allowCredentials: [
        {
          id: decodeCredentialId(credentialId),
          type: "public-key",
        },
      ],
      userVerification: "required",
      timeout: 60000,
    },
  });

  return Boolean(credential && credential.id === credentialId);
}
