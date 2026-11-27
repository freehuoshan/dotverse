import { createHostTxCreator } from '@parity/product-sdk-host/tx-creator';
import { getTruApi } from '@parity/product-sdk-host';
import {
  ContactHandle,
  HostCreateTransactionError,
  HostCreateTransactionResponse,
  MESSAGE_TYPE_REQUEST,
  MESSAGE_TYPE_RESPONSE,
  PROTOCOL_ERROR_TRAIT_ID,
  ProductAccountId,
  TxPayloadExtension,
  V01HostCreateTransactionError,
  asProductId,
  decodeWireMessage,
  encodeWireMessage,
  scale as S,
} from '@parity/truapi';
import type { CommonSignerTxCreator } from '@polkadot-api/signers-common';

const SIGNING_TRAIT_ID = 13;
const CREATE_TX_METHOD_ID = 0;

export type V1TxMode = 'v1-contacts' | 'v1-legacy';
type LatchedMode = 'v2' | V1TxMode;

export interface HostTxPayloadInput {
  readonly genesisHash: `0x${string}`;
  readonly callData: `0x${string}`;
  readonly extensions: ReadonlyArray<{
    readonly id: string;
    readonly extra: `0x${string}`;
    readonly additionalSigned: `0x${string}`;
  }>;
  readonly txExtVersion: number;
}

const ProductAccountTxPayloadWithContacts = S.Struct({
  signer: ProductAccountId,
  genesisHash: S.Hex(32),
  callData: S.Hex(),
  extensions: S.Vector(TxPayloadExtension),
  txExtVersion: S.u8,
  contacts: S.Vector(ContactHandle),
});

const ProductAccountTxPayloadLegacy = S.Struct({
  signer: ProductAccountId,
  genesisHash: S.Hex(32),
  callData: S.Hex(),
  extensions: S.Vector(TxPayloadExtension),
  txExtVersion: S.u8,
});

const VersionedCreateTxV1Contacts = S.indexedTaggedUnion({
  V1: [0, ProductAccountTxPayloadWithContacts],
});

const VersionedCreateTxV1Legacy = S.indexedTaggedUnion({
  V1: [0, ProductAccountTxPayloadLegacy],
});

const DesktopV29CreateTxError = S.TaggedUnion({
  FailedToDecode: S._void,
  Rejected: S._void,
  NotSupported: S.Struct({ reason: S.str }),
  PermissionDenied: S._void,
  Unknown: S.Struct({ reason: S.str }),
  UnknownContact: S._void,
});

const VersionedCreateTxResponseAny = S.indexedTaggedUnion({
  V1: [0, HostCreateTransactionResponse],
  V2: [1, HostCreateTransactionResponse],
});

const CreateTxResultV29Codec = S.Result(
  VersionedCreateTxResponseAny,
  S.CallError(S.indexedTaggedUnion({ V1: [0, DesktopV29CreateTxError], V2: [1, HostCreateTransactionError] }))
);

const CreateTxResultV21Codec = S.Result(
  VersionedCreateTxResponseAny,
  S.CallError(S.indexedTaggedUnion({ V1: [0, V01HostCreateTransactionError] }))
);

let v1Counter = 0;
let latchedMode: LatchedMode = 'v2';
let lastHostSigningError: string | null = null;
let lastSignedAt: number | null = null;
let lastSignedTxHex: `0x${string}` | null = null;

export function getLastHostSigningError(): string | null { return lastHostSigningError; }
export function getLastHostSigningTrace() {
  return { mode: latchedMode, resolvedAt: lastSignedAt, txHex: lastSignedTxHex };
}
export function clearLastHostSigningError(): void {
  lastHostSigningError = null;
  lastSignedAt = null;
  lastSignedTxHex = null;
}
function recordSignedTx(txHex: `0x${string}`): `0x${string}` {
  lastSignedAt = Date.now();
  lastSignedTxHex = txHex;
  return txHex;
}

export function encodeV1CreateTransactionFrame(
  requestId: string,
  dotNsIdentifier: string,
  req: HostTxPayloadInput,
  withContacts = true
): Uint8Array {
  const basePayload = {
    signer: {
      dotNsIdentifier: asProductId(dotNsIdentifier),
      derivationIndex: { tag: 'Index' as const, value: 0 },
    },
    genesisHash: req.genesisHash,
    callData: req.callData,
    extensions: [...req.extensions],
    txExtVersion: req.txExtVersion,
  };
  const payloadBytes = withContacts
    ? VersionedCreateTxV1Contacts.enc({
        tag: 'V1',
        value: { ...basePayload, contacts: [] },
      })
    : VersionedCreateTxV1Legacy.enc({
        tag: 'V1',
        value: basePayload,
      });

  const encoded = encodeWireMessage({
    requestId,
    payload: {
      traitId: SIGNING_TRAIT_ID,
      methodId: CREATE_TX_METHOD_ID,
      messageType: MESSAGE_TYPE_REQUEST,
      value: payloadBytes,
    },
  });
  if (encoded.isErr()) throw encoded.error;
  return encoded.value;
}

export function decodeV1CreateTransactionResponse(
  valueBytes: Uint8Array,
  mode: V1TxMode = 'v1-contacts'
): `0x${string}` {
  const decoded =
    mode === 'v1-contacts'
      ? CreateTxResultV29Codec.dec(valueBytes)
      : CreateTxResultV21Codec.dec(valueBytes);
  if (decoded.success) {
    return decoded.value.value.transaction as `0x${string}`;
  }
  const errVal = decoded.value;
  if (errVal.tag === 'Cancelled' || errVal.tag === 'Denied') {
    lastHostSigningError = `CallError.${errVal.tag}`;
    throw new Error(`Transaction signing rejected by user (${errVal.tag})`);
  }
  if (errVal.tag === 'Domain') {
    const dom = errVal.value.value;
    const reason = 'value' in dom && dom.value && 'reason' in dom.value ? dom.value.reason : dom.tag;
    lastHostSigningError = `Domain.${dom.tag}: ${reason}`;
    if (dom.tag === 'Rejected' || dom.tag === 'PermissionDenied') {
      throw new Error(`Transaction signing rejected (${dom.tag})`);
    }
    throw new Error(`Host createTransaction V1 failed: ${reason}`);
  }
  const reason = 'value' in errVal && errVal.value && 'reason' in errVal.value ? errVal.value.reason : errVal.tag;
  lastHostSigningError = `${errVal.tag}: ${reason}`;
  throw new Error(`Host createTransaction V1 error (${errVal.tag}): ${reason}`);
}

function sendRawV1OverHostPort(
  dotNsIdentifier: string,
  req: HostTxPayloadInput,
  mode: V1TxMode
): Promise<`0x${string}`> {
  const win = typeof window !== 'undefined' ? (window as unknown as { __HOST_API_PORT__?: MessagePort }) : null;
  const port = win?.__HOST_API_PORT__ ?? null;
  const requestId = `v1tx:${++v1Counter}`;
  const wireBytes = encodeV1CreateTransactionFrame(
    requestId,
    dotNsIdentifier,
    req,
    mode === 'v1-contacts'
  );

  return new Promise<`0x${string}`>((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Host V1 transaction signing timed out after 120s'));
    }, 120_000);

    const onFrame = (raw: unknown) => {
      if (!(raw instanceof Uint8Array)) return;
      const parsed = decodeWireMessage(raw);
      if (parsed.isErr() || parsed.value.requestId !== requestId) return;
      if (parsed.value.payload.messageType !== MESSAGE_TYPE_RESPONSE) return;
      cleanup();
      if (parsed.value.payload.traitId === PROTOCOL_ERROR_TRAIT_ID) {
        reject(new Error('MalformedFrame: UnsupportedVersion on V1 frame'));
        return;
      }
      try {
        resolve(decodeV1CreateTransactionResponse(parsed.value.payload.value, mode));
      } catch (err) {
        reject(err);
      }
    };

    const onPortMsg = (ev: MessageEvent) => onFrame(ev.data);
    const onWinMsg = (ev: MessageEvent) => onFrame(ev.data);

    const cleanup = () => {
      clearTimeout(timer);
      port?.removeEventListener('message', onPortMsg);
      if (typeof window !== 'undefined') window.removeEventListener('message', onWinMsg);
    };

    if (port) {
      port.addEventListener('message', onPortMsg);
      port.postMessage(wireBytes);
    } else if (typeof window !== 'undefined' && window.parent && window.parent !== window) {
      window.addEventListener('message', onWinMsg);
      const origin = window.location?.ancestorOrigins?.[0] ?? '*';
      window.parent.postMessage(wireBytes, origin === 'null' ? '*' : origin);
    } else {
      cleanup();
      reject(new Error('Host MessagePort unavailable for V1 transaction fallback'));
    }
  });
}

const isCodecMismatch = (msg: string): boolean =>
  /MalformedFrame|variant doesn't exist|UnsupportedVersion|Unsupported|Could not decode|Not enough data|trailing bytes/i.test(
    msg
  );

export function createDualVersionHostSigner(
  publicKey: Uint8Array,
  dotNsIdentifier: string,
  fallbackSignBytes: (data: Uint8Array) => Promise<Uint8Array>
): CommonSignerTxCreator {
  return createHostTxCreator(
    publicKey,
    async (request) => {
      if (latchedMode === 'v2') {
        const truApi = await getTruApi();
        if (truApi) {
          const v2Res = await truApi.signing.createTransaction({
            ...request,
            signer: {
              dotNsIdentifier: asProductId(dotNsIdentifier),
              derivationIndex: { tag: 'Index', value: 0 },
            },
            contacts: [],
          });
          if (v2Res.isOk()) return recordSignedTx(v2Res.value.transaction as `0x${string}`);
          const errStr =
            v2Res.error instanceof Error ? v2Res.error.message : JSON.stringify(v2Res.error);
          if (!isCodecMismatch(errStr)) {
            lastHostSigningError = `V2: ${errStr}`;
            throw new Error(`createTransaction failed: ${errStr}`);
          }
          latchedMode = 'v1-contacts';
        }
      }
      if (latchedMode === 'v1-contacts') {
        try {
          return recordSignedTx(await sendRawV1OverHostPort(dotNsIdentifier, request, 'v1-contacts'));
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (!isCodecMismatch(msg)) throw err;
          latchedMode = 'v1-legacy';
        }
      }
      return recordSignedTx(await sendRawV1OverHostPort(dotNsIdentifier, request, 'v1-legacy'));
    },
    fallbackSignBytes,
    0
  );
}
