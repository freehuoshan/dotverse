import { appErr, ok, type AppError, type Result } from '@research/shared-types';
import { CANONICAL_HUB_DOMAIN, type PolkadotProductAdapter } from '@research/sdk-adapter';
import {
  createPsNodeDriver,
  getPsNodeMemorySession,
  type PsNodeDelegationCheck,
  type PsNodeInfo,
  type PsNodeMemorySession,
  type PsNodeSignerBridge,
} from '@research/storage-drivers';

export interface PsNodeProbeReport {
  readonly info: PsNodeInfo;
  readonly delegation: PsNodeDelegationCheck | null;
  readonly loggedIn: boolean;
  readonly spaceId?: string;
}

function buildSignerBridge(adapter: PolkadotProductAdapter): Result<PsNodeSignerBridge, AppError> {
  if (!adapter.getPsNodeControllerIdentity || !adapter.signPsNodeMessage) {
    return appErr('HOST_UNAVAILABLE', '当前钱包适配器不支持 ps-node 控制器签名');
  }
  return ok({
    getControllerIdentity: () => adapter.getPsNodeControllerIdentity!(),
    signMessage: (message: string) => adapter.signPsNodeMessage!(message),
  });
}

function makeDriver(adapter: PolkadotProductAdapter, origin: string, spaceId?: string) {
  const acct = adapter.getCurrentAccount()?.address;
  return createPsNodeDriver({
    origin,
    ...(spaceId ? { spaceId } : {}),
    ...(acct ? { accountAddress: acct } : {}),
    ...(adapter.ensureRemoteOrigin
      ? { ensureRemoteOrigin: (u: string) => adapter.ensureRemoteOrigin!(u) }
      : {}),
  });
}

export function hasActivePsNodeSession(adapter: PolkadotProductAdapter, origin: string): boolean {
  const acct = adapter.getCurrentAccount()?.address;
  return Boolean(getPsNodeMemorySession(acct, origin));
}

export async function probePsNodeOrigin(
  adapter: PolkadotProductAdapter,
  origin: string,
  spaceId?: string
): Promise<Result<PsNodeProbeReport, AppError>> {
  const driver = makeDriver(adapter, origin, spaceId);
  const res = await driver.probeNode();
  if (!res.ok) return res;
  const resolvedSpaceId = res.value.info.space_id ?? driver.getSpaceId();
  return ok({
    info: res.value.info,
    delegation: res.value.delegation,
    loggedIn: Boolean(driver.getActiveSession()),
    ...(resolvedSpaceId ? { spaceId: resolvedSpaceId } : {}),
  });
}

export async function claimAndLoginPsNode(
  adapter: PolkadotProductAdapter,
  origin: string,
  pairingCode: string
): Promise<Result<PsNodeMemorySession, AppError>> {
  const signer = buildSignerBridge(adapter);
  if (!signer.ok) return signer;
  const driver = makeDriver(adapter, origin);
  return driver.claimAndLogin({
    pairingCode,
    signer: signer.value,
    productId: CANONICAL_HUB_DOMAIN,
  });
}

export async function loginPsNodeWithChallenge(
  adapter: PolkadotProductAdapter,
  origin: string,
  spaceId?: string
): Promise<Result<PsNodeMemorySession, AppError>> {
  const signer = buildSignerBridge(adapter);
  if (!signer.ok) return signer;
  const driver = makeDriver(adapter, origin, spaceId);
  return driver.loginWithChallenge({
    ...(spaceId ? { spaceId } : {}),
    signer: signer.value,
    productId: CANONICAL_HUB_DOMAIN,
  });
}

export async function logoutPsNodeSession(
  adapter: PolkadotProductAdapter,
  origin: string
): Promise<Result<void, AppError>> {
  return makeDriver(adapter, origin).logout();
}
