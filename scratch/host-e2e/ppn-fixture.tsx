import React from 'react';
import { createRoot } from 'react-dom/client';
import { appErr, ok, type AppError, type Result } from '@research/shared-types';
import { HostSdkAdapter } from '@research/sdk-adapter';
import { getHostProvider } from '@parity/product-sdk-host';
import { createClient } from 'polkadot-api';
import { bytesToHex, decodeFunctionResult, encodeFunctionData, hexToBytes } from 'viem';
import { mapRawCircle, type RawCircleTuple } from '../../packages/sdk-adapter/src/host-circle-ops.js';
import { App } from '../../apps/social-hub/src/App.js';
import { SocialHubController } from '../../apps/social-hub/src/services/hub-controller.js';
import { createPpnCircle } from './ppn-circle-signing.js';
import artifact from '../../contracts/space-registry/artifacts/SpaceRegistry.json';
import '../../apps/social-hub/src/styles-tokens.css';
import '../../apps/social-hub/src/styles.css';
import '../../apps/social-hub/src/styles-space.css';
import '../../apps/social-hub/src/styles-workspace.css';

const root = createRoot(document.getElementById('root')!);
const query = new URLSearchParams(location.search);
const registry = query.get('registry');
const genesis = query.get('genesis');
const alice = '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY';

async function boot() {
  if (!registry || !/^0x[0-9a-f]{40}$/i.test(registry) || !genesis || !/^0x[0-9a-f]{64}$/i.test(genesis)) {
    throw new Error('Missing local PPN test configuration');
  }
  const provider = await getHostProvider(genesis as `0x${string}`);
  if (!provider) throw new Error('Host did not offer the PPN Asset Hub provider');
  const client = createClient(provider);
  const chain = client.getUnsafeApi();
  const adapter = new HostSdkAdapter();
  const contract = registry as `0x${string}`;
  const call = async <T,>(functionName: string, args: readonly unknown[]): Promise<Result<T, AppError>> => {
    try {
      const input = hexToBytes(encodeFunctionData({ abi: artifact.abi, functionName, args }));
      const dry = await chain.apis.ReviveApi.call(alice, contract, 0n, undefined, undefined, input, { at: 'finalized' });
      if (!dry.result.success || (dry.result.value.flags & 1) !== 0) {
        return appErr('CONTRACT_CALL_FAILED', `${functionName} reverted`);
      }
      const data = bytesToHex(dry.result.value.data);
      return ok(decodeFunctionResult({ abi: artifact.abi, functionName, data }) as T);
    } catch (cause) {
      return appErr('CONTRACT_CALL_FAILED', `${functionName} failed`, cause);
    }
  };

  adapter.chain.listCircles = async () => {
    const list = await call<readonly RawCircleTuple[]>('listCircles', [0n, 50n]);
    return list.ok ? ok(list.value.map(mapRawCircle)) : list;
  };
  adapter.chain.createCircle = async ({ name, topicTag, maxMembers, requirePoP }) => {
    if (requirePoP) return appErr('POP_REQUIRED', 'The PPN signing fixture uses a non-attested product account');
    const result = await createPpnCircle(client, contract, name, topicTag, maxMembers);
    if (!result.ok) return result;
    const list = await adapter.chain.listCircles();
    if (!list.ok) return list;
    const created = list.value.find((entry) => entry.name === name);
    return created ? ok(created) : appErr('CONTRACT_CALL_FAILED', 'Finalized circle is missing from the PPN directory');
  };
  // This isolated fixture has no public registry; only its PPN circle directory is wired.
  adapter.chain.listSpaceRecords = async () => ok([]);
  adapter.chain.joinCircle = async () => appErr('HOST_UNAVAILABLE', 'Joining is not wired in this PPN fixture');
  root.render(<App controller={new SocialHubController(adapter)} initialLocale="zh-CN" />);
}

void boot().catch((error) => root.render(<output role="alert">{String(error)}</output>));
