import nacl from 'tweetnacl';

export type AndroidReleasePayload = {
  schemaVersion: 1;
  appId: string;
  version: string;
  versionCode: number;
  minimumAndroidApi: number;
  apkUrl: string;
  releaseUrl: string;
  sha256: string;
  releaseNotes: string[];
};

export type AndroidReleaseCompatibility = 'available' | 'current' | 'unsupported';

type SignedAndroidReleaseManifest = {
  payload: AndroidReleasePayload;
  signature: {
    algorithm: 'Ed25519';
    value: string;
  };
};

const EXPECTED_APP_ID = 'online.nabees.moviehub';
const GITHUB_RELEASE_APK_PATH = /\/releases\/download\/v[^/]+\/Nabees-Moviehub\.apk$/;
const GITHUB_RELEASE_PAGE_PATH = /\/releases\/tag\/v[^/]+$/;

function decodeBase64(value: string): Uint8Array {
  if (typeof atob !== 'function') {
    throw new Error('This device cannot verify release signatures.');
  }
  const decoded = atob(value);
  const bytes = new Uint8Array(decoded.length);
  for (let index = 0; index < decoded.length; index += 1) {
    bytes[index] = decoded.charCodeAt(index);
  }
  return bytes;
}

function encodeUtf8(value: string): Uint8Array {
  const encoded = encodeURIComponent(value).replace(/%([0-9A-F]{2})/g, (_match, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16)));
  const bytes = new Uint8Array(encoded.length);
  for (let index = 0; index < encoded.length; index += 1) {
    bytes[index] = encoded.charCodeAt(index);
  }
  return bytes;
}

function isValidPayload(value: unknown): value is AndroidReleasePayload {
  if (!value || typeof value !== 'object') return false;
  const payload = value as Partial<AndroidReleasePayload>;
  return payload.schemaVersion === 1
    && payload.appId === EXPECTED_APP_ID
    && typeof payload.version === 'string'
    && /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(payload.version)
    && Number.isSafeInteger(payload.versionCode)
    && Number(payload.versionCode) > 0
    && Number.isSafeInteger(payload.minimumAndroidApi)
    && Number(payload.minimumAndroidApi) >= 24
    && typeof payload.apkUrl === 'string'
    && typeof payload.releaseUrl === 'string'
    && typeof payload.sha256 === 'string'
    && /^[a-f0-9]{64}$/i.test(payload.sha256)
    && Array.isArray(payload.releaseNotes)
    && payload.releaseNotes.length <= 12
    && payload.releaseNotes.every((note) => typeof note === 'string' && note.length > 0 && note.length <= 500);
}

function isAllowedReleaseUrl(value: string, pathPattern: RegExp): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'github.com' && pathPattern.test(url.pathname);
  } catch {
    return false;
  }
}

function canonicalPayload(payload: AndroidReleasePayload): AndroidReleasePayload {
  return {
    schemaVersion: payload.schemaVersion,
    appId: payload.appId,
    version: payload.version,
    versionCode: payload.versionCode,
    minimumAndroidApi: payload.minimumAndroidApi,
    apkUrl: payload.apkUrl,
    releaseUrl: payload.releaseUrl,
    sha256: payload.sha256,
    releaseNotes: payload.releaseNotes,
  };
}

export function getAndroidReleaseCompatibility(
  payload: AndroidReleasePayload,
  installedVersionCode: number,
  androidApiLevel: number,
): AndroidReleaseCompatibility {
  if (androidApiLevel < payload.minimumAndroidApi) return 'unsupported';
  return payload.versionCode > installedVersionCode ? 'available' : 'current';
}

export async function fetchSignedAndroidReleaseManifest(
  manifestUrl: string,
  publicKeyBase64: string,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<AndroidReleasePayload> {
  const response = await fetcher(manifestUrl, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    signal,
  });
  if (!response.ok) throw new Error(`Release check returned HTTP ${response.status}.`);
  const declaredSize = Number(response.headers.get('content-length') || 0);
  if (declaredSize > 64 * 1024) throw new Error('The release manifest is too large.');
  const body = await response.text();
  if (body.length > 64 * 1024) throw new Error('The release manifest is too large.');

  let manifest: unknown;
  try {
    manifest = JSON.parse(body);
  } catch {
    throw new Error('The release manifest could not be read.');
  }
  return verifyAndroidReleaseManifest(manifest, publicKeyBase64);
}

export function verifyAndroidReleaseManifest(
  value: unknown,
  publicKeyBase64: string,
): AndroidReleasePayload {
  if (!value || typeof value !== 'object') {
    throw new Error('The release manifest is not valid.');
  }
  const envelope = value as Partial<SignedAndroidReleaseManifest>;
  if (!isValidPayload(envelope.payload)
    || envelope.signature?.algorithm !== 'Ed25519'
    || typeof envelope.signature.value !== 'string') {
    throw new Error('The release manifest is incomplete or unsupported.');
  }

  const payload = canonicalPayload(envelope.payload);
  const signature = decodeBase64(envelope.signature.value);
  const publicKey = decodeBase64(publicKeyBase64);
  const isVerified = nacl.sign.detached.verify(encodeUtf8(JSON.stringify(payload)), signature, publicKey);
  if (!isVerified) {
    throw new Error('The release signature could not be verified.');
  }
  if (!isAllowedReleaseUrl(payload.apkUrl, GITHUB_RELEASE_APK_PATH)
    || !isAllowedReleaseUrl(payload.releaseUrl, GITHUB_RELEASE_PAGE_PATH)) {
    throw new Error('The release links are not from the trusted download host.');
  }
  return payload;
}
