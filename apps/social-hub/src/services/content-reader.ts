import {
  appErr,
  ok,
  type AppError,
  type ArticleDocumentV1,
  type BookListDocumentV1,
  type BookNoteDocumentV1,
  type ContentIndexEntryV1,
  type ContentVisibility,
  type EncryptedPayloadEnvelopeV1,
  type MediaPostDocumentV1,
  type Result,
  type ShortPostDocumentV1,
  type StorageDriverType,
  type UserByosStorageSettingsV1,
  type VideoPostDocumentV1,
} from '@research/shared-types';
import type { PolkadotProductAdapter } from '@research/sdk-adapter';
import {
  computeContentSha256,
  createArweaveDriver,
  createGoogleDriveDriver,
  createIpfsDriver,
  createKvUploadCheckpointStore,
  createPsNodeDriver,
  createR2Driver,
  decryptFromCircle,
  type CircleRecipientInput,
  type ExternalContentStorageDriver,
  type GatewayCredentialsConfig,
} from '@research/storage-drivers';

function buildSharedAdapterHooks(adapter: PolkadotProductAdapter): Pick<
  GatewayCredentialsConfig,
  'ensureRemoteOrigin' | 'checkpointStore' | 'accountAddress'
> {
  const acct = adapter.getCurrentAccount()?.address;
  return {
    ...(adapter.ensureRemoteOrigin ? { ensureRemoteOrigin: (u: string) => adapter.ensureRemoteOrigin!(u) } : {}),
    checkpointStore: createKvUploadCheckpointStore(adapter.localKv),
    ...(acct ? { accountAddress: acct } : {}),
  };
}

export function createDriverByType(
  type: StorageDriverType,
  adapter: PolkadotProductAdapter
): ExternalContentStorageDriver {
  const creds: GatewayCredentialsConfig = {
    ...buildSharedAdapterHooks(adapter),
    onChainMirror: {
      put: (uri, json) => adapter.chain.putContentBlob(uri, json),
      get: (uri) => adapter.chain.getContentBlob(uri),
    },
  };
  if (type === 'ipfs') return createIpfsDriver('https://gateway.pinata.cloud/ipfs/', creds);
  if (type === 'r2') return createR2Driver('https://pub-demo.r2.dev/', creds);
  if (type === 'gdrive') return createGoogleDriveDriver('https://script.google.com/macros/s/demo/exec', creds);
  return createArweaveDriver('https://arweave.net/', creds);
}

export function createDriverFromByosSettings(
  settings: UserByosStorageSettingsV1 | null,
  fallbackType: StorageDriverType,
  adapter: PolkadotProductAdapter
): ExternalContentStorageDriver {
  if (settings && settings.mode === 'byos') {
    const useR2S3 =
      settings.driverType === 'r2' &&
      settings.r2AuthMode !== 'worker' &&
      Boolean(settings.r2AccessKeyId?.trim()) &&
      Boolean(settings.r2SecretAccessKey?.trim());
    const byosCreds: GatewayCredentialsConfig = {
      ...buildSharedAdapterHooks(adapter),
      enableNetworkHttp: true,
      ...(settings.uploadEndpoint ? { uploadEndpoint: settings.uploadEndpoint } : {}),
      ...(settings.authorizationToken ? { authorizationToken: settings.authorizationToken } : {}),
      ...(useR2S3
        ? {
            r2AccessKeyId: settings.r2AccessKeyId!.trim(),
            r2SecretAccessKey: settings.r2SecretAccessKey!.trim(),
          }
        : {}),
    };
    if (settings.driverType === 'ps-node') {
      const acct = adapter.getCurrentAccount()?.address;
      return createPsNodeDriver({
        origin: settings.publicGatewayPrefix,
        ...(settings.psNodeSpaceId ? { spaceId: settings.psNodeSpaceId } : {}),
        ...(acct ? { accountAddress: acct } : {}),
        ...(adapter.ensureRemoteOrigin ? { ensureRemoteOrigin: (u: string) => adapter.ensureRemoteOrigin!(u) } : {}),
      });
    }
    if (settings.driverType === 'ipfs') return createIpfsDriver(settings.publicGatewayPrefix, byosCreds);
    if (settings.driverType === 'r2') return createR2Driver(settings.publicGatewayPrefix, byosCreds);
    if (settings.driverType === 'gdrive') return createGoogleDriveDriver(settings.publicGatewayPrefix, byosCreds);
    return createArweaveDriver(settings.publicGatewayPrefix, byosCreds);
  }
  return createDriverByType(settings?.driverType ?? fallbackType, adapter);
}

export type ReadableContentDocument =
  | ArticleDocumentV1
  | BookNoteDocumentV1
  | BookListDocumentV1
  | MediaPostDocumentV1
  | ShortPostDocumentV1
  | VideoPostDocumentV1;

/**
 * F-11: Resolve dynamic circle members' registered X25519 public keys from chain/manifest
 * directory instead of deriving private keys from public SS58 addresses.
 */
export async function resolveDynamicCircleRecipients(
  adapter: PolkadotProductAdapter,
  circleId: string
): Promise<readonly CircleRecipientInput[]> {
  const byAddr = new Map<string, CircleRecipientInput>();
  const active = adapter.getCurrentAccount();
  if (active) {
    byAddr.set(active.address, {
      address: active.address,
      x25519PubKeyHex: active.x25519PublicKeyHex,
    });
  }
  const membersRes = await adapter.chain.getCircleMembers(circleId);
  if (membersRes.ok) {
    for (const m of membersRes.value) {
      byAddr.set(m.address, {
        address: m.address,
        x25519PubKeyHex: m.x25519PublicKeyHex,
      });
    }
  }
  return Array.from(byAddr.values());
}

/**
 * F-11 & F-12: Resolve encryption key material and recipients for both `circle` (group E2EE)
 * and `private` (author-only self-E2EE) content visibility modes.
 */
export async function resolveEncryptionContextForVisibility(
  adapter: PolkadotProductAdapter,
  visibility: ContentVisibility,
  circleId?: string
): Promise<
  Result<
    {
      readonly circleId?: string;
      readonly senderPrivateKeyHex?: string;
      readonly circleRecipients?: readonly CircleRecipientInput[];
    },
    AppError
  >
> {
  if (visibility === 'public') return ok({});
  const account = adapter.getCurrentAccount();
  if (!account) {
    return appErr('HOST_UNAVAILABLE', '请先连接账户以派生端到端加密密钥');
  }
  const keyMatRes = await adapter.getEncryptionKeyMaterial();
  if (!keyMatRes.ok) return keyMatRes;

  if (visibility === 'private') {
    return ok({
      circleId: 'private-self',
      senderPrivateKeyHex: keyMatRes.value.privateKeyHex,
      circleRecipients: [
        { address: account.address, x25519PubKeyHex: keyMatRes.value.publicKeyHex },
      ],
    });
  }

  const targetCircleId = circleId ?? '0xcircle_readers01';
  const recipients = await resolveDynamicCircleRecipients(adapter, targetCircleId);
  return ok({
    circleId: targetCircleId,
    senderPrivateKeyHex: keyMatRes.value.privateKeyHex,
    circleRecipients: recipients,
  });
}

function isEncryptedEnvelope(
  payload: unknown
): payload is EncryptedPayloadEnvelopeV1 {
  return (
    typeof payload === 'object' &&
    payload !== null &&
    'algorithm' in payload &&
    (payload as { algorithm: unknown }).algorithm === 'X25519-AES-256-GCM'
  );
}

export async function fetchAndOpenContentItem(
  adapter: PolkadotProductAdapter,
  driver: ExternalContentStorageDriver,
  entry: ContentIndexEntryV1
): Promise<Result<ReadableContentDocument, AppError>> {
  const rawRes = await driver.getJson<unknown>(entry.contentUri, entry.contentHash);
  if (!rawRes.ok) return rawRes;

  const actualHash = computeContentSha256(JSON.stringify(rawRes.value));
  if (actualHash !== entry.contentHash) {
    return appErr(
      'INVALID_SCHEMA',
      `SHA-256 contentHash mismatch for ${entry.id}`
    );
  }

  if (isEncryptedEnvelope(rawRes.value)) {
    const account = adapter.getCurrentAccount();
    if (!account) {
      return appErr('DECRYPTION_FAILED', 'Connect account to decrypt circle content');
    }
    const keyMatRes = await adapter.getEncryptionKeyMaterial();
    if (!keyMatRes.ok) return keyMatRes;
    const decRes = await decryptFromCircle({
      envelope: rawRes.value,
      recipientAddress: account.address,
      recipientPrivateKeyHex: keyMatRes.value.privateKeyHex,
    });
    if (!decRes.ok) return decRes;
    try {
      return ok(JSON.parse(decRes.value) as ReadableContentDocument);
    } catch (cause) {
      return appErr('INVALID_SCHEMA', 'Decrypted payload is not valid JSON', cause);
    }
  }

  return ok(rawRes.value as ReadableContentDocument);
}
