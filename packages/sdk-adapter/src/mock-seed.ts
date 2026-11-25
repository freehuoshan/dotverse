import type { CircleRecordV1, SpaceRecordV1 } from '@research/shared-types';
import {
  SHARED_TEMPLATE_CID,
  computeInterestsBloom,
  computeNamehash,
  encodeDotnsContenthash,
} from './dotns-utils.js';

export function populateMockEcosystemSeed(
  contenthashMap: Map<string, string>,
  spaceRecords: Map<string, SpaceRecordV1>,
  circles: Map<string, CircleRecordV1>
): void {
  const sharedCh = encodeDotnsContenthash(SHARED_TEMPLATE_CID);
  const peers = [
    {
      dotName: 'linus.yourapp.dot',
      owner: '5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty',
      uri: 'https://arweave.net/manifest_linus_v1',
      tags: ['systems', 'polkadot', 'local-first', 'philosophy'],
      pop: true,
    },
    {
      dotName: 'sara.dot',
      owner: '5FLSigC9HGRKVhB9FiEo4Y3koPsNmBmLJbpXg2mp1hXcS59Y',
      uri: 'https://pub-demo.r2.dev/sara/space-manifest.json',
      tags: ['cognitive-science', 'books', 'philosophy', 'ai-agents'],
      pop: true,
    },
  ];

  for (const p of peers) {
    const nodeRes = computeNamehash(p.dotName);
    if (nodeRes.ok) {
      if (sharedCh.ok) {
        contenthashMap.set(nodeRes.value, sharedCh.value);
      }
      spaceRecords.set(nodeRes.value, {
        owner: p.owner,
        dotNode: nodeRes.value,
        dotName: p.dotName,
        manifestUri: p.uri,
        interestsBloom: computeInterestsBloom(p.tags),
        popVerified: p.pop,
        updatedAt: Date.now() - 3600_000,
      });
    }
  }

  circles.set('0xcircle_readers01', {
    circleId: '0xcircle_readers01',
    creator: '5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty',
    name: 'Sovereign Readers & Local-First Thinkers',
    topicTag: 'philosophy',
    requirePoP: true,
    maxMembers: 50,
    memberCount: 12,
    createdAt: Date.now() - 86400_000,
  });
}
