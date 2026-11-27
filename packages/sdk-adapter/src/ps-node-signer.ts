import { appErr, ok, type AppError, type Result } from '@research/shared-types';
import type { SignerAccount, SignerManager } from '@parity/product-sdk-signer';
import { bytesToHex, nacl, sha256, utf8ToBytes } from './dotns-utils.js';

export type PsNodeSignatureAlg = 'sr25519-substrate-bytes' | 'ed25519';

export interface PsNodeControllerIdentity {
  readonly alg: PsNodeSignatureAlg;
  /** Controller key string: `sr25519:<64hex>` or `ed25519:<64hex>`. */
  readonly key: string;
}

export interface PsNodeSignatureReceipt extends PsNodeControllerIdentity {
  /** Lowercase 128-hex signature (no `0x` prefix), ready for ps-node OpenAPI 3.1. */
  readonly signatureHex: string;
}

function deriveDeterministicEd25519Keypair(address: string) {
  const seed = sha256(utf8ToBytes(`dotverse:ps-node-controller-ed25519:v1:${address}`));
  return nacl.sign.keyPair.fromSeed(seed);
}

export function resolvePsNodeControllerIdentity(params: {
  readonly address: string;
  readonly isInsideHost: boolean;
  readonly isDevFallback?: boolean;
  readonly hostSignerAccount?: SignerAccount | null;
}): PsNodeControllerIdentity {
  if (
    params.isInsideHost &&
    !params.isDevFallback &&
    params.hostSignerAccount?.publicKey &&
    params.hostSignerAccount.publicKey.byteLength === 32
  ) {
    return {
      alg: 'sr25519-substrate-bytes',
      key: `sr25519:${bytesToHex(params.hostSignerAccount.publicKey)}`,
    };
  }
  const kp = deriveDeterministicEd25519Keypair(params.address);
  return {
    alg: 'ed25519',
    key: `ed25519:${bytesToHex(kp.publicKey)}`,
  };
}

/**
 * Signs a canonical ps-node protocol message (`personal-space:v1:<type>\n<JCS>`).
 * - Inside real Polkadot Host with live wallet: delegates to Host `signBytes` (`sr25519-substrate-bytes`, auto `<Bytes>` wrapped).
 * - In Mock / DevFallback mode: uses deterministic RFC 8032 Ed25519 controller key (natively accepted by `psnode`).
 */
export async function signPsNodeProtocolMessage(params: {
  readonly address: string;
  readonly message: string;
  readonly isInsideHost: boolean;
  readonly isDevFallback?: boolean;
  readonly signerManager?: SignerManager | null;
  readonly hostSignerAccount?: SignerAccount | null;
}): Promise<Result<PsNodeSignatureReceipt, AppError>> {
  const identity = resolvePsNodeControllerIdentity(params);
  if (identity.alg === 'sr25519-substrate-bytes' && params.hostSignerAccount) {
    try {
      const signer = params.signerManager?.getSigner() ?? (await params.hostSignerAccount.getSigner());
      const sigBytes = await signer.signBytes(utf8ToBytes(params.message));
      const cleanHex = bytesToHex(sigBytes).replace(/^0x/i, '').toLowerCase();
      if (cleanHex.length !== 128) {
        return appErr('SIGNATURE_REJECTED', `Unexpected sr25519 signature length: ${cleanHex.length}`);
      }
      return ok({ ...identity, signatureHex: cleanHex });
    } catch (cause) {
      return appErr('SIGNATURE_REJECTED', 'User rejected ps-node signature', cause);
    }
  }
  const kp = deriveDeterministicEd25519Keypair(params.address);
  const sig = nacl.sign.detached(utf8ToBytes(params.message), kp.secretKey);
  return ok({ ...identity, signatureHex: bytesToHex(sig) });
}
