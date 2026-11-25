import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SPACE_REGISTRY_ABI_METHODS,
  SpaceRegistryContractStateMachine,
} from '../src/index.js';

describe('@research/space-registry', () => {
  it('verifies Solidity contract files and cdm.json manifest match ISpaceRegistry', () => {
    const solSource = readFileSync(
      resolve(import.meta.dirname, '../contracts/SpaceRegistry.sol'),
      'utf8'
    );
    const cdmRaw = readFileSync(
      resolve(import.meta.dirname, '../cdm.json'),
      'utf8'
    );
    const cdm = JSON.parse(cdmRaw) as { target: string; contracts: Record<string, unknown> };

    expect(cdm.target).toBe('polkavm-pallet-revive');
    expect(cdm.contracts['SpaceRegistry']).toBeDefined();
    expect(solSource).toContain('contract SpaceRegistry is ISpaceRegistry');
    expect(SPACE_REGISTRY_ABI_METHODS).toHaveLength(10);
  });

  it('enforces subname uniqueness and owner-only pointer updates', () => {
    const contract = new SpaceRegistryContractStateMachine('0xAdmin');
    contract.setPersonhoodAttestation('0xAdmin', '0xAlice', true);

    const parentNode = '0x' + '11'.repeat(32);
    const reg1 = contract.registerSubname({
      parentNode,
      label: 'alice',
      owner: '0xAlice',
      initialManifestUri: 'https://arweave.net/m1',
      interestsBloom: '0x' + '00'.repeat(32),
    });
    expect(reg1.ok).toBe(true);
    if (!reg1.ok) return;

    // Duplicate registration rejected
    const dup = contract.registerSubname({
      parentNode,
      label: 'alice',
      owner: '0xBob',
      initialManifestUri: 'https://arweave.net/m2',
      interestsBloom: '0x' + '00'.repeat(32),
    });
    expect(dup.ok).toBe(false);

    // Non-owner cannot overwrite Alice's space pointer
    const hijack = contract.updateSpacePointer({
      caller: '0xBob',
      dotNode: reg1.value.dotNode,
      manifestUri: 'https://arweave.net/evil',
      interestsBloom: '0x' + '00'.repeat(32),
    });
    expect(hijack.ok).toBe(false);

    // Alice can update her own pointer
    const legitimate = contract.updateSpacePointer({
      caller: '0xAlice',
      dotNode: reg1.value.dotNode,
      manifestUri: 'https://arweave.net/m_updated',
      interestsBloom: '0x' + 'ff'.repeat(32),
    });
    expect(legitimate.ok).toBe(true);
    expect(contract.getSpaceRecord(reg1.value.dotNode)?.manifestUri).toBe(
      'https://arweave.net/m_updated'
    );
  });

  it('enforces Proof of Personhood (PoP) and maxMembers on circles', () => {
    const contract = new SpaceRegistryContractStateMachine('0xAdmin');
    contract.setPersonhoodAttestation('0xAdmin', '0xAlice', true);
    contract.setPersonhoodAttestation('0xAdmin', '0xBob', true);
    contract.setPersonhoodAttestation('0xAdmin', '0xBot', false);

    // Unverified bot cannot create a PoP-gated circle
    const botCreate = contract.createCircle({
      caller: '0xBot',
      name: 'Bot Circle',
      topicTag: 'spam',
      requirePoP: true,
      maxMembers: 2,
    });
    expect(botCreate.ok).toBe(false);
    if (!botCreate.ok) {
      expect(botCreate.error.code).toBe('POP_REQUIRED');
    }

    // Verified Alice creates a circle with maxMembers = 2
    const created = contract.createCircle({
      caller: '0xAlice',
      name: 'Kahneman Reading Group',
      topicTag: 'cognitive-science',
      requirePoP: true,
      maxMembers: 2,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    // Bot cannot join
    const botJoin = contract.joinCircle({
      caller: '0xBot',
      circleId: created.value.circleId,
    });
    expect(botJoin.ok).toBe(false);

    // Verified Bob joins (memberCount reaches 2)
    const bobJoin = contract.joinCircle({
      caller: '0xBob',
      circleId: created.value.circleId,
    });
    expect(bobJoin.ok).toBe(true);
    if (bobJoin.ok) {
      expect(bobJoin.value.memberCount).toBe(2);
    }

    // Verified Carol cannot join because maxMembers (2) is reached
    contract.setPersonhoodAttestation('0xAdmin', '0xCarol', true);
    const carolJoin = contract.joinCircle({
      caller: '0xCarol',
      circleId: created.value.circleId,
    });
    expect(carolJoin.ok).toBe(false);
  });
});
