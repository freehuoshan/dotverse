import { ok, type AppError, type Result } from '@research/shared-types';
import type { CommonSignerTxCreator } from '@polkadot-api/signers-common';
import type { Abi } from 'viem';
import {
  DOTNS_CONTROLLER_OLD_ABI,
  DOTNS_CONTROLLER_V06_ABI,
  POP_RULES_OLD_ABI,
  POP_RULES_V06_ABI,
} from './contract-abis.js';
import { DOTNS_ADDRESSES, bytesToHex, randomBytes } from './dotns-utils.js';
import type { HostReviveClient } from './host-revive-client.js';

function weiToNativePlancks(wei: bigint, ratio: bigint): bigint {
  if (wei <= 0n) return 0n;
  const base = wei / ratio;
  return wei % ratio === 0n ? base : base + 1n;
}

export async function commitAndRegisterFreshLabel(
  revive: HostReviveClient,
  callerSs58: string,
  callerH160: `0x${string}`,
  signer: CommonSignerTxCreator,
  label: string,
  onProgress?: (s: string) => void
): Promise<Result<void, AppError>> {
  const apiRes = await revive.getApi();
  if (!apiRes.ok) return apiRes;
  let ratio = 100_000_000n;
  try {
    const rawRatio = await apiRes.value.constants.Revive.NativeToEthRatio();
    ratio = BigInt(rawRatio);
  } catch {
    // Default Paseo 10->18 ratio
  }

  const secretHex: `0x${string}` = `0x${bytesToHex(randomBytes(32))}`;
  const pvRes = await revive.queryContract<bigint>(
    DOTNS_ADDRESSES.popRules,
    POP_RULES_V06_ABI as unknown as Abi,
    'pricingVersion',
    [],
    callerSs58
  );

  let controllerAbi: Abi;
  let regTuple: Record<string, unknown>;
  let priceWei = 0n;

  if (pvRes.ok) {
    const pRes = await revive.queryContract<bigint>(
      DOTNS_ADDRESSES.popRules,
      POP_RULES_V06_ABI as unknown as Abi,
      'price',
      [label],
      callerSs58
    );
    priceWei = pRes.ok ? pRes.value : 0n;
    controllerAbi = DOTNS_CONTROLLER_V06_ABI as unknown as Abi;
    regTuple = {
      label,
      owner: callerH160,
      secret: secretHex,
      reserved: false,
      maxPrice: (priceWei * 115n) / 100n,
      pricingVersion: pvRes.value,
    };
  } else {
    const spRes = await revive.queryContract<bigint>(
      DOTNS_ADDRESSES.popRules,
      POP_RULES_OLD_ABI as unknown as Abi,
      'startingPrice',
      [],
      callerSs58
    );
    priceWei = spRes.ok ? spRes.value : 0n;
    controllerAbi = DOTNS_CONTROLLER_OLD_ABI as unknown as Abi;
    regTuple = { label, owner: callerH160, secret: secretHex, reserved: false };
  }

  const commitHashRes = await revive.queryContract<`0x${string}`>(
    DOTNS_ADDRESSES.registrarController,
    controllerAbi,
    'makeCommitment',
    [regTuple],
    callerSs58
  );
  if (!commitHashRes.ok) return commitHashRes;

  const minAgeRes = await revive.queryContract<bigint>(
    DOTNS_ADDRESSES.registrarController,
    controllerAbi,
    'minCommitmentAge',
    [],
    callerSs58
  );
  const minAgeSec = minAgeRes.ok ? Number(minAgeRes.value) : 6;

  const commitTx = await revive.submitBatchedCalls(
    [
      {
        contractAddress: DOTNS_ADDRESSES.registrarController,
        abi: controllerAbi,
        functionName: 'commit',
        args: [commitHashRes.value],
      },
    ],
    callerSs58,
    signer
  );
  if (!commitTx.ok) return commitTx;

  const waitMs = Math.max(minAgeSec + 6, 12) * 1000;
  onProgress?.(
    `2/3 Commit 已上链，等待 ${Math.ceil(waitMs / 1000)} 秒成熟窗口后正式铸造 ${label}.dot...`
  );
  await new Promise((r) => setTimeout(r, waitMs));

  const valuePlancks = weiToNativePlancks((priceWei * 105n) / 100n, ratio);
  const regTx = await revive.submitBatchedCalls(
    [
      {
        contractAddress: DOTNS_ADDRESSES.registrarController,
        abi: controllerAbi,
        functionName: 'register',
        args: [regTuple],
        value: valuePlancks,
      },
    ],
    callerSs58,
    signer
  );
  if (!regTx.ok) return regTx;
  return ok(undefined);
}
