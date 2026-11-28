// Client-side AES-256-GCM encryption for sensitive banking metadata & private notes,
// salted PBKDF2 PIN hashing, and WebAuthn platform biometric authentication.

const ENC_PREFIX = 'enc:v1:';
const SALT_NAMESPACE = 'strata-obsidian-vault-v1';

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toBase64Url(bytes: Uint8Array): string {
  return toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array<ArrayBuffer> {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  return fromBase64(padded);
}

async function deriveAesKey(secretMaterial: string, saltBytes: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secretMaterial),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: 120_000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptField(plaintext: string, userScopeId: string): Promise<string> {
  const trimmed = plaintext.trim();
  if (!trimmed) return '';
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    return trimmed;
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(`${SALT_NAMESPACE}:${userScopeId}`, salt);
  const encoded = new TextEncoder().encode(trimmed);
  const cipherBuffer = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  const cipherBytes = new Uint8Array(cipherBuffer);
  return `${ENC_PREFIX}${toBase64(salt)}.${toBase64(iv)}.${toBase64(cipherBytes)}`;
}

export async function decryptField(payload: string | undefined, userScopeId: string): Promise<string> {
  if (!payload) return '';
  if (!payload.startsWith(ENC_PREFIX)) return payload;
  if (typeof crypto === 'undefined' || !crypto.subtle) return '';
  try {
    const parts = payload.slice(ENC_PREFIX.length).split('.');
    if (parts.length !== 3) return '';
    const salt = fromBase64(parts[0]);
    const iv = fromBase64(parts[1]);
    const cipherBytes = fromBase64(parts[2]);
    const key = await deriveAesKey(`${SALT_NAMESPACE}:${userScopeId}`, salt);
    const plainBuffer = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipherBytes);
    return new TextDecoder().decode(plainBuffer);
  } catch {
    return '[Encrypted with another vault key]';
  }
}

export async function hashPin(pin: string, existingSalt?: string): Promise<{ hash: string; salt: string }> {
  const saltBytes = existingSalt ? fromBase64(existingSalt) : crypto.getRandomValues(new Uint8Array(16));
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey('raw', encoder.encode(pin), { name: 'PBKDF2' }, false, [
    'deriveBits',
  ]);
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: 100_000,
      hash: 'SHA-256',
    },
    baseKey,
    256
  );
  return {
    hash: toBase64(new Uint8Array(derived)),
    salt: toBase64(saltBytes),
  };
}

export async function verifyPin(pin: string, expectedHash: string, salt: string): Promise<boolean> {
  const { hash } = await hashPin(pin, salt);
  if (hash.length !== expectedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < hash.length; i++) {
    diff |= hash.charCodeAt(i) ^ expectedHash.charCodeAt(i);
  }
  return diff === 0;
}

export async function isBiometricAvailable(): Promise<boolean> {
  if (typeof window === 'undefined' || !window.PublicKeyCredential) return false;
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export async function registerBiometricCredential(userId: string, userEmail: string): Promise<string> {
  if (!window.PublicKeyCredential || !navigator.credentials) {
    throw new Error('WebAuthn is not supported in this browser.');
  }
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const userHandle = new TextEncoder().encode(userId.slice(0, 48));

  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: {
        name: 'Strata Private Finance',
      },
      user: {
        id: userHandle,
        name: userEmail,
        displayName: userEmail.split('@')[0] || 'Strata Member',
      },
      pubKeyCredParams: [
        { alg: -7, type: 'public-key' }, // ES256
        { alg: -257, type: 'public-key' }, // RS256
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred',
      },
      timeout: 60_000,
      attestation: 'none',
    },
  })) as PublicKeyCredential | null;

  if (!credential) {
    throw new Error('Biometric registration was cancelled.');
  }
  return toBase64Url(new Uint8Array(credential.rawId));
}

export async function verifyBiometricCredential(credentialId: string): Promise<boolean> {
  if (!window.PublicKeyCredential || !navigator.credentials) {
    return false;
  }
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge,
      allowCredentials: [
        {
          id: fromBase64Url(credentialId),
          type: 'public-key',
          transports: ['internal'],
        },
      ],
      userVerification: 'required',
      timeout: 60_000,
    },
  });
  return Boolean(assertion);
}
