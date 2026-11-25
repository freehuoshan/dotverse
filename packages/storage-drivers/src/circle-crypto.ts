import {
  appErr,
  ok,
  type AppError,
  type EncryptedPayloadEnvelopeV1,
  type RecipientKeyBoxV1,
  type Result,
} from '@research/shared-types';
import {
  aesGcmDecrypt,
  aesGcmEncrypt,
  boxDecrypt,
  boxEncrypt,
  bytesToHex,
  hexToBytes,
  nacl,
  randomBytes,
  sha256,
  utf8ToBytes,
} from '@research/sdk-adapter';

export interface CircleRecipientInput {
  readonly address: string;
  readonly x25519PubKeyHex: string;
}

export interface EncryptCirclePayloadInput {
  readonly circleId: string;
  readonly plaintext: string;
  readonly senderPrivateKeyHex: string;
  readonly recipients: readonly CircleRecipientInput[];
}

export interface DecryptCirclePayloadInput {
  readonly envelope: EncryptedPayloadEnvelopeV1;
  readonly recipientAddress: string;
  readonly recipientPrivateKeyHex: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function normalizeSecretKey32(privateKeyHex: string): Uint8Array {
  const clean = privateKeyHex.startsWith('0x')
    ? privateKeyHex.slice(2)
    : privateKeyHex;
  if (clean.length === 64 && /^[0-9a-fA-F]+$/.test(clean)) {
    return hexToBytes(clean);
  }
  return sha256(utf8ToBytes(clean));
}

export function deriveX25519PublicKeyFromPrivate(privateKeyHex: string): string {
  const secretKey = normalizeSecretKey32(privateKeyHex);
  const keyPair = nacl.box.keyPair.fromSecretKey(secretKey);
  return bytesToHex(keyPair.publicKey);
}

/**
 * Production End-to-End Circle Encryption powered by @parity/product-sdk/crypto:
 * - Encrypts content with a random 256-bit DEK via `aesGcmEncrypt`.
 * - Wraps the DEK for each authorized circle member using NaCl Curve25519 `boxEncrypt` (`X25519`).
 */
export async function encryptForCircle(
  input: EncryptCirclePayloadInput
): Promise<Result<EncryptedPayloadEnvelopeV1, AppError>> {
  if (input.recipients.length === 0) {
    return appErr('DECRYPTION_FAILED', 'At least one circle recipient is required');
  }

  try {
    const senderSecretKey = normalizeSecretKey32(input.senderPrivateKeyHex);
    const senderKeyPair = nacl.box.keyPair.fromSecretKey(senderSecretKey);
    const dekBytes = randomBytes(32);

    const { ciphertext, nonce } = aesGcmEncrypt(
      utf8ToBytes(input.plaintext),
      dekBytes
    );

    const seenRecipients = new Set<string>();
    const recipientKeyBoxes: RecipientKeyBoxV1[] = [];
    for (const recipient of input.recipients) {
      const recipientPubHex = recipient.x25519PubKeyHex.trim().replace(/^0x/i, '').toLowerCase();
      if (!/^[0-9a-f]{64}$/.test(recipientPubHex)) continue; // Skip corrupted member keys instead of bricking circle (EC-14)
      const dedupeKey = `${recipient.address}:${recipientPubHex}`;
      if (seenRecipients.has(dedupeKey)) continue;
      seenRecipients.add(dedupeKey);
      const recipientPubBytes = hexToBytes(recipientPubHex);
      const packedBox = boxEncrypt(dekBytes, recipientPubBytes, senderKeyPair.secretKey);
      const boxNonce = packedBox.slice(0, 24);
      const wrappedDek = packedBox.slice(24);

      recipientKeyBoxes.push({
        recipientAddress: recipient.address,
        recipientX25519PubKey: recipientPubHex,
        wrappedDekHex: bytesToHex(wrappedDek),
        wrapNonceHex: bytesToHex(boxNonce),
      });
    }
    if (recipientKeyBoxes.length === 0) {
      return appErr('DECRYPTION_FAILED', 'No valid X25519 recipient public keys found for encryption');
    }

    return ok({
      schemaVersion: 1,
      algorithm: 'X25519-AES-256-GCM',
      circleId: input.circleId,
      ephemeralPubKey: bytesToHex(senderKeyPair.publicKey),
      nonce: bytesToHex(nonce),
      ciphertext: bytesToBase64(ciphertext),
      recipientKeyBoxes,
    });
  } catch (cause) {
    return appErr('DECRYPTION_FAILED', 'Failed to encrypt circle payload', cause);
  }
}

export async function decryptFromCircle(
  input: DecryptCirclePayloadInput
): Promise<Result<string, AppError>> {
  const { envelope, recipientAddress, recipientPrivateKeyHex } = input;
  try {
    const recipientSecretKey = normalizeSecretKey32(recipientPrivateKeyHex);
    const recipientKeyPair = nacl.box.keyPair.fromSecretKey(recipientSecretKey);
    const derivedPubHex = bytesToHex(recipientKeyPair.publicKey).toLowerCase();
    const keyBox =
      envelope.recipientKeyBoxes.find((box) => box.recipientAddress === recipientAddress) ??
      envelope.recipientKeyBoxes.find((box) => box.recipientX25519PubKey.toLowerCase() === derivedPubHex);
    if (!keyBox) {
      return appErr(
        'DECRYPTION_FAILED',
        `Recipient ${recipientAddress} is not authorized in this circle envelope`
      );
    }
    if (derivedPubHex !== keyBox.recipientX25519PubKey.toLowerCase()) {
      return appErr(
        'DECRYPTION_FAILED',
        'Provided private key does not match recipient X25519 public key'
      );
    }

    const senderPubBytes = hexToBytes(envelope.ephemeralPubKey);
    const wrapNonceBytes = hexToBytes(keyBox.wrapNonceHex);
    const wrappedDekBytes = hexToBytes(keyBox.wrappedDekHex);
    const packedBox = new Uint8Array(
      wrapNonceBytes.length + wrappedDekBytes.length
    );
    packedBox.set(wrapNonceBytes, 0);
    packedBox.set(wrappedDekBytes, wrapNonceBytes.length);

    const dekBytes = boxDecrypt(
      packedBox,
      senderPubBytes,
      recipientKeyPair.secretKey
    );
    const plaintextBytes = aesGcmDecrypt(
      base64ToBytes(envelope.ciphertext),
      dekBytes,
      hexToBytes(envelope.nonce)
    );

    return ok(new TextDecoder().decode(plaintextBytes));
  } catch (cause) {
    return appErr('DECRYPTION_FAILED', 'Failed to decrypt circle envelope', cause);
  }
}
