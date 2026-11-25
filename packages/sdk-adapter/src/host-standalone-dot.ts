import {
  appErr,
  ok,
  type AppError,
  type Result,
  type SpaceRecordV1,
} from '@research/shared-types';
import { ss58ToH160 } from '@parity/product-sdk-address';
import type { CommonSignerTxCreator } from '@polkadot-api/signers-common';
import { encodeFunctionData, type Abi } from 'viem';
import {
  DOTNS_CONTENT_RESOLVER_ABI,
  DOTNS_REGISTRY_ABI,
  DOTNS_REGISTRY_LEGACY_SUBNODE_ABI,
  SPACE_REGISTRY_ABI,
} from './contract-abis.js';
import { commitAndRegisterFreshLabel } from './dotns-commit-reveal.js';
import {
  CANONICAL_HUB_DOMAIN,
  DOTNS_ADDRESSES,
  SHARED_PRODUCT_ICON_CID,
  computeNamehash,
  hexToBytes,
  validateStandaloneDotLabel,
} from './dotns-utils.js';
import type { HostReviveClient, PreparedReviveCallSpec } from './host-revive-client.js';
import type { StandaloneDotSetupParams } from './types.js';

const ZERO_H160 = '0x0000000000000000000000000000000000000000';

export async function executeStandaloneDotSetup(
  revive: HostReviveClient,
  callerSs58: string,
  signer: CommonSignerTxCreator,
  hasPoP: boolean,
  params: StandaloneDotSetupParams
): Promise<Result<SpaceRecordV1, AppError>> {
  const labelRes = validateStandaloneDotLabel(params.dotName, hasPoP);
  if (!labelRes.ok) return labelRes;
  const label = labelRes.value;
  const fullDotName = `${label}.dot`;

  const nodeRes = computeNamehash(fullDotName);
  if (!nodeRes.ok) return nodeRes;
  const appNodeRes = computeNamehash(`app.${fullDotName}`);
  if (!appNodeRes.ok) return appNodeRes;

  const callerH160 = ss58ToH160(callerSs58);
  const ownerRes = await revive.queryContract<`0x${string}`>(
    DOTNS_ADDRESSES.registry,
    DOTNS_REGISTRY_ABI as unknown as Abi,
    'owner',
    [nodeRes.value],
    callerSs58
  );
  const existingOwner = ownerRes.ok ? ownerRes.value.toLowerCase() : ZERO_H160;

  if (existingOwner !== ZERO_H160 && existingOwner !== callerH160.toLowerCase()) {
    return appErr(
      'CONTRACT_CALL_FAILED',
      `域名 ${fullDotName} 已被其他账户 (${existingOwner}) 注册，请更换尚未被占用的域名`
    );
  }

  if (existingOwner === ZERO_H160) {
    params.onProgress?.(`1/3 正在提交 ${fullDotName} 的 DotNS 预注册承诺 (Commit)...`);
    const regStep = await commitAndRegisterFreshLabel(
      revive,
      callerSs58,
      callerH160,
      signer,
      label,
      params.onProgress
    );
    if (!regStep.ok) return regStep;
  }

  params.onProgress?.(
    `3/3 正在原子写入共享单域模板 CID、Product Manifest 与 SpaceRegistry 永久指针...`
  );
  const liveHubMeta = await resolveLiveHubRelease(
    revive,
    callerSs58,
    params.contenthashHex
  );
  const resolvedContenthash = liveHubMeta.contenthashHex;
  const useV07Subnode = await probeSubnodeV07(revive, callerSs58, callerH160, nodeRes.value, label);

  const rootManifest = JSON.stringify({
    $v: 1,
    displayName: params.displayName.slice(0, 48) || label,
    description:
      params.description.slice(0, 140) || `Personal sovereign .dot space for ${fullDotName}`,
    icon: { cid: SHARED_PRODUCT_ICON_CID, format: 'png' },
  });
  const appExecManifest = liveHubMeta.executableJson;

  const subnodeCall: PreparedReviveCallSpec = useV07Subnode
    ? {
        contractAddress: DOTNS_ADDRESSES.registry,
        abi: DOTNS_REGISTRY_ABI as unknown as Abi,
        functionName: 'setSubnodeOwner',
        args: [
          {
            parentNode: nodeRes.value as `0x${string}`,
            subLabel: 'app',
            parentLabel: label,
            owner: callerH160,
            persist: true,
          },
        ],
      }
    : {
        contractAddress: DOTNS_ADDRESSES.registry,
        abi: DOTNS_REGISTRY_LEGACY_SUBNODE_ABI as unknown as Abi,
        functionName: 'setSubnodeOwner',
        args: [
          {
            parentNode: nodeRes.value as `0x${string}`,
            subLabel: 'app',
            parentLabel: label,
            owner: callerH160,
          },
        ],
      };

  const batch: PreparedReviveCallSpec[] = [
    {
      contractAddress: DOTNS_ADDRESSES.registry,
      abi: DOTNS_REGISTRY_ABI as unknown as Abi,
      functionName: 'setResolver',
      args: [nodeRes.value, DOTNS_ADDRESSES.contentResolver],
    },
    {
      contractAddress: DOTNS_ADDRESSES.contentResolver,
      abi: DOTNS_CONTENT_RESOLVER_ABI as unknown as Abi,
      functionName: 'setContenthash',
      args: [nodeRes.value, resolvedContenthash],
    },
    {
      contractAddress: DOTNS_ADDRESSES.contentResolver,
      abi: DOTNS_CONTENT_RESOLVER_ABI as unknown as Abi,
      functionName: 'setText',
      args: [nodeRes.value, 'manifest', rootManifest],
    },
    subnodeCall,
    {
      contractAddress: DOTNS_ADDRESSES.registry,
      abi: DOTNS_REGISTRY_ABI as unknown as Abi,
      functionName: 'setResolver',
      args: [appNodeRes.value, DOTNS_ADDRESSES.contentResolver],
      independentEstimate: false,
    },
    {
      contractAddress: DOTNS_ADDRESSES.contentResolver,
      abi: DOTNS_CONTENT_RESOLVER_ABI as unknown as Abi,
      functionName: 'setContenthash',
      args: [appNodeRes.value, resolvedContenthash],
      independentEstimate: false,
    },
    {
      contractAddress: DOTNS_ADDRESSES.contentResolver,
      abi: DOTNS_CONTENT_RESOLVER_ABI as unknown as Abi,
      functionName: 'setText',
      args: [appNodeRes.value, 'executable', appExecManifest],
      independentEstimate: false,
    },
    {
      contractAddress: DOTNS_ADDRESSES.spaceRegistry,
      abi: SPACE_REGISTRY_ABI as unknown as Abi,
      functionName: 'updateSpaceWithName',
      args: [nodeRes.value, fullDotName, params.manifestUri, params.interestsBloom],
    },
  ];

  const txRes = await revive.submitBatchedCalls(batch, callerSs58, signer);
  if (!txRes.ok) return txRes;

  return ok({
    owner: callerSs58,
    dotNode: nodeRes.value,
    dotName: fullDotName,
    manifestUri: params.manifestUri,
    interestsBloom: params.interestsBloom,
    popVerified: hasPoP,
    updatedAt: Date.now(),
  });
}

async function probeSubnodeV07(
  revive: HostReviveClient,
  callerSs58: string,
  callerH160: `0x${string}`,
  parentNode: string,
  parentLabel: string
): Promise<boolean> {
  const apiRes = await revive.getApi();
  if (!apiRes.ok) return false;
  const dataHex = encodeFunctionData({
    abi: DOTNS_REGISTRY_ABI,
    functionName: 'setSubnodeOwner',
    args: [
      {
        parentNode: parentNode as `0x${string}`,
        subLabel: 'app',
        parentLabel,
        owner: callerH160,
        persist: true,
      },
    ],
  });
  const dry = await apiRes.value.apis.ReviveApi.call(
    callerSs58,
    DOTNS_ADDRESSES.registry,
    0n,
    undefined,
    undefined,
    hexToBytes(dataHex.slice(2)),
    { at: 'best' }
  );
  return dry.result.success && (dry.result.value.flags & 1) === 0;
}

const DEFAULT_EXEC_JSON = JSON.stringify({
  $v: 1,
  kind: 'app',
  appVersion: [0, 9, 2],
});

async function resolveLiveHubRelease(
  revive: HostReviveClient,
  callerSs58: string,
  fallbackHex: string
): Promise<{ readonly contenthashHex: string; readonly executableJson: string }> {
  const hubAppNode = computeNamehash(`app.${CANONICAL_HUB_DOMAIN}`);
  if (!hubAppNode.ok) {
    return { contenthashHex: fallbackHex, executableJson: DEFAULT_EXEC_JSON };
  }
  const [chRes, execRes] = await Promise.all([
    revive.queryContract<`0x${string}`>(
      DOTNS_ADDRESSES.contentResolver,
      DOTNS_CONTENT_RESOLVER_ABI as unknown as Abi,
      'contenthash',
      [hubAppNode.value],
      callerSs58
    ),
    revive.queryContract<string>(
      DOTNS_ADDRESSES.contentResolver,
      DOTNS_CONTENT_RESOLVER_ABI as unknown as Abi,
      'text',
      [hubAppNode.value, 'executable'],
      callerSs58
    ),
  ]);
  const contenthashHex =
    chRes.ok && chRes.value && chRes.value.toLowerCase().startsWith('0xe301') && chRes.value.length > 20
      ? chRes.value
      : fallbackHex;
  const executableJson =
    execRes.ok && execRes.value && execRes.value.includes('appVersion')
      ? execRes.value
      : DEFAULT_EXEC_JSON;
  return { contenthashHex, executableJson };
}
