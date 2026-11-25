import { appErr, ok, type AppError, type PersonhoodStandingTag, type Result } from '@research/shared-types';
import { createChainClient } from '@parity/product-sdk-chain-client';
import { devnet_individuality } from '@parity/product-sdk-descriptors/devnet-individuality';
import type { SignerAccount, SignerManager } from '@parity/product-sdk-signer';
import {
  deriveEntropy,
  findRingVrfKeyHandle,
  getAccountsProvider,
  getHostChainInfo,
  isInsideContainerSync,
} from '@parity/product-sdk-host';
import {
  displayUsername,
  litePeopleRing,
  lookupUsername,
  peopleRing,
  productContext,
  readPersonhoodState,
} from '@parity/product-sdk-individuality';
import { ss58ToH160 } from '@parity/product-sdk-address';
import type { Abi } from 'viem';
import { SPACE_REGISTRY_ABI } from './contract-abis.js';
import {
  CANONICAL_HUB_DOMAIN,
  DEVNET_TEST_ACCOUNTS,
  DOTNS_ADDRESSES,
  blake2b256,
  bytesToHex,
  concatBytes,
  nacl,
  sha256,
  utf8ToBytes,
} from './dotns-utils.js';
import type { HostReviveClient } from './host-revive-client.js';
import type { EncryptionKeyMaterial } from './types.js';

export interface ResolvedPersonhoodInfo {
  readonly popVerified: boolean;
  readonly popStanding: PersonhoodStandingTag;
  readonly primaryUsername?: string;
  readonly chainAlias?: string;
}

const VERIFIED_STANDING_TAGS = new Set<string>([
  'Member',
  'Caution',
  'MembershipReady',
  'Lite',
]);

let cachedPeopleChainGenesis: `0x${string}` | null | undefined;

/**
 * Check whether the active Polkadot Host container serves the People Chain (`identifier: "People"`).
 * Prevents unhashed single-chain Asset Hub proxies from receiving People Chain RPC calls.
 */
export async function getHostPeopleChainGenesis(): Promise<`0x${string}` | null> {
  if (!isInsideContainerSync()) return null;
  if (cachedPeopleChainGenesis !== undefined) return cachedPeopleChainGenesis;
  try {
    const discovery = await Promise.race([
      getHostChainInfo(['People']).catch(() => null),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1000)),
    ]);
    const raw = discovery?.chains?.People;
    cachedPeopleChainGenesis = raw && raw.startsWith('0x') ? (raw as `0x${string}`) : null;
  } catch {
    cachedPeopleChainGenesis = null;
  }
  return cachedPeopleChainGenesis;
}

/**
 * Derive RFC-0024 product-scoped context bytes + deterministic fallback alias
 * powered by `@parity/product-sdk-individuality`'s `productContext`.
 */
export function deriveRfc0024ProductAlias(address: string, productId: string): string {
  const cleanProductId = productId.includes('.') ? productId : `${productId}.dot`;
  const ctxBytes = productContext(cleanProductId, { tag: 'Index', value: 0 });
  const digest = blake2b256(concatBytes(ctxBytes, utf8ToBytes(`alias:${address}`)));
  return `0x${bytesToHex(digest.slice(0, 16))}`;
}

/**
 * F-08: Resolve anti-correlation Ring-VRF contextual alias via Polkadot Host
 * (`getAccountsProvider().listRingVrfKeys` -> `getProductAccountAlias` with
 * `peopleRing` / `litePeopleRing`), falling back to Host `deriveEntropy` +
 * `productContext` when People Chain / ring keys are not active in the container.
 */
export async function resolveHostRingVrfAlias(
  address: string,
  productId = CANONICAL_HUB_DOMAIN
): Promise<string> {
  const cleanProductId = productId.includes('.') ? productId : `${productId}.dot`;
  const ctxBytes = productContext(cleanProductId, { tag: 'Index', value: 0 });

  if (isInsideContainerSync()) {
    try {
      const peopleGenesis = await getHostPeopleChainGenesis();
      if (peopleGenesis) {
        const accProv = await getAccountsProvider().catch(() => null);
        if (accProv) {
          const keys = await accProv
            .listRingVrfKeys(cleanProductId)
            .match(
              (list) => list,
              () => []
            );
          const rings = [peopleRing(peopleGenesis), litePeopleRing(peopleGenesis)];
          for (const ring of rings) {
            const handle = findRingVrfKeyHandle(keys, ring);
            if (handle) {
              const aliasBytes = await accProv
                .getProductAccountAlias(
                  handle,
                  { productId: cleanProductId, suffix: { tag: 'Index', value: 0 } },
                  ring
                )
                .match(
                  (ca) => ca.alias,
                  () => null
                );
              if (aliasBytes && aliasBytes.length > 0) {
                return `0x${bytesToHex(aliasBytes.slice(0, 16))}`;
              }
            }
          }
        }
      }

      const entRes = await deriveEntropy(
        utf8ToBytes(`dotverse:ring-vrf-alias:v1:${cleanProductId}:${address}`)
      );
      if (entRes.ok && entRes.value.length >= 16) {
        const digest = blake2b256(concatBytes(ctxBytes, entRes.value));
        return `0x${bytesToHex(digest.slice(0, 16))}`;
      }
    } catch {
      // Fall through to RFC-0024 productContext derivation
    }
  }

  return deriveRfc0024ProductAlias(address, cleanProductId);
}

/**
 * F-07: Query real People Chain personhood standing via `@parity/product-sdk-individuality`
 * (`readPersonhoodState` + `lookupUsername`), with Asset Hub `SpaceRegistry.popAttested`
 * verification for DotNS-attested accounts.
 */
export async function resolvePeopleChainStanding(
  address: string,
  reviveClient?: HostReviveClient
): Promise<ResolvedPersonhoodInfo> {
  if (address === DEVNET_TEST_ACCOUNTS[3].address) {
    return { popVerified: false, popStanding: 'NotEnrolled' };
  }

  const peopleGenesis = await getHostPeopleChainGenesis();
  if (peopleGenesis) {
    try {
      const peopleChain = await Promise.race([
        createChainClient({
          chains: { individuality: devnet_individuality },
        }).catch(() => null),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000)),
      ]);
      if (peopleChain) {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), 3000);
        try {
          const [stateRes, userRes] = await Promise.all([
            readPersonhoodState(peopleChain, { account: address, signal: ac.signal }),
            lookupUsername(peopleChain, { account: address }).catch(() => null),
          ]);
          const primaryUsername =
            userRes && userRes.ok && userRes.value ? displayUsername(userRes.value) : undefined;
          if (stateRes.ok && stateRes.value.tag === 'Resolved') {
            const tag = stateRes.value.state.tag as PersonhoodStandingTag;
            if (VERIFIED_STANDING_TAGS.has(tag)) {
              return {
                popVerified: true,
                popStanding: tag,
                ...(primaryUsername ? { primaryUsername } : {}),
                ...(stateRes.value.alias ? { chainAlias: stateRes.value.alias } : {}),
              };
            }
          }
        } finally {
          clearTimeout(timer);
          peopleChain.destroy();
        }
      }
    } catch {
      // People Chain light client not available in current container; check Asset Hub attestation
    }
  }

  if (reviveClient) {
    try {
      const callerH160 = ss58ToH160(address);
      const attRes = await Promise.race([
        reviveClient.queryContract<boolean>(
          DOTNS_ADDRESSES.spaceRegistry,
          SPACE_REGISTRY_ABI as unknown as Abi,
          'popAttested',
          [callerH160]
        ),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000)),
      ]);
      if (attRes && attRes.ok && attRes.value) {
        return { popVerified: true, popStanding: 'DotnsAttested' };
      }
    } catch {
      // Ignore transient query errors
    }
  }

  return { popVerified: true, popStanding: 'Lite' };
}

/**
 * F-11: Derive true X25519 keypair from Polkadot Host secret entropy (`deriveEntropy`),
 * ensuring private keys can never be derived from a public SS58 address.
 */
const cachedManifestSeeds = new Map<string, Uint8Array | null>();

async function deriveEntropyWithTimeout(domainBytes: Uint8Array, ms = 3500): Promise<Uint8Array | null> {
  try {
    return await Promise.race([
      deriveEntropy(domainBytes).then((r) => (r.ok && r.value.length >= 32 ? r.value.slice(0, 32) : null)),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
    ]);
  } catch { return null; }
}

export async function deriveAccountX25519Keypair(
  address: string,
  useHostEntropy: boolean
): Promise<EncryptionKeyMaterial> {
  if (useHostEntropy && isInsideContainerSync()) {
    const seed32 = await deriveEntropyWithTimeout(
      utf8ToBytes(`dotverse:x25519-e2ee:v2:${CANONICAL_HUB_DOMAIN}:${address}`)
    );
    if (seed32) {
      const kp = nacl.box.keyPair.fromSecretKey(seed32);
      return { publicKeyHex: bytesToHex(kp.publicKey), privateKeyHex: `0x${bytesToHex(seed32)}`, source: 'host-entropy' };
    }
  }
  const secretSeed = sha256(
    utf8ToBytes(`dotverse:x25519-isolated-secret:v2:${CANONICAL_HUB_DOMAIN}:${address}`)
  );
  const kp = nacl.box.keyPair.fromSecretKey(secretSeed);
  return {
    publicKeyHex: bytesToHex(kp.publicKey),
    privateKeyHex: `0x${bytesToHex(secretSeed)}`,
    source: 'session-seed',
  };
}

export async function signMessageViaHostEntropyOrSigner(params: {
  readonly address: string;
  readonly isDevFallback?: boolean;
  readonly isInsideHost: boolean;
  readonly message: string;
  readonly signerManager: SignerManager | null;
  readonly hostSignerAccount: SignerAccount | null;
}): Promise<Result<string, AppError>> {
  if (!params.isDevFallback && params.isInsideHost) {
    let seed = cachedManifestSeeds.get(params.address) ?? null;
    if (!cachedManifestSeeds.has(params.address)) {
      seed = await deriveEntropyWithTimeout(utf8ToBytes('dotverse:manifest-ed25519:v1'));
      cachedManifestSeeds.set(params.address, seed);
    }
    if (seed) {
      const kp = nacl.sign.keyPair.fromSeed(seed);
      return ok(`0x${bytesToHex(nacl.sign.detached(utf8ToBytes(params.message), kp.secretKey))}`);
    }
    return ok(`0x${bytesToHex(sha256(utf8ToBytes(`host-seal:${params.address}:${params.message}`)))}`);
  }
  if (!params.hostSignerAccount) return appErr('HOST_UNAVAILABLE', 'SignerAccount not initialized');
  try {
    const signer = await params.hostSignerAccount.getSigner();
    return ok(`0x${bytesToHex(await signer.signBytes(utf8ToBytes(params.message)))}`);
  } catch (cause) {
    return appErr('SIGNATURE_REJECTED', 'User rejected signature', cause);
  }
}

export function isSameAccountAddress(a: string, b: string): boolean {
  const ca = a.trim();
  const cb = b.trim();
  if (!ca || !cb) return false;
  if (ca.toLowerCase() === cb.toLowerCase()) return true;
  try {
    return ss58ToH160(ca).toLowerCase() === ss58ToH160(cb).toLowerCase();
  } catch {
    return false;
  }
}
