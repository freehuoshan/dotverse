export {
  DOTNS_CONTENT_RESOLVER_ABI,
  DOTNS_CONTROLLER_OLD_ABI,
  DOTNS_CONTROLLER_V06_ABI,
  DOTNS_REGISTRY_ABI,
  DOTNS_REGISTRY_LEGACY_SUBNODE_ABI,
  POP_RULES_OLD_ABI,
  POP_RULES_V06_ABI,
} from './dotns-abis.js';

export const SPACE_RECORD_TUPLE = [
  { name: 'owner', type: 'address' },
  { name: 'dotNode', type: 'bytes32' },
  { name: 'dotName', type: 'string' },
  { name: 'manifestUri', type: 'string' },
  { name: 'interestsBloom', type: 'bytes32' },
  { name: 'popVerified', type: 'bool' },
  { name: 'updatedAt', type: 'uint64' },
] as const;

export const CIRCLE_RECORD_TUPLE = [
  { name: 'circleId', type: 'bytes32' },
  { name: 'creator', type: 'address' },
  { name: 'name', type: 'string' },
  { name: 'topicTag', type: 'string' },
  { name: 'requirePoP', type: 'bool' },
  { name: 'maxMembers', type: 'uint32' },
  { name: 'memberCount', type: 'uint32' },
  { name: 'createdAt', type: 'uint64' },
] as const;

export const SPACE_REGISTRY_ABI = [
  {
    type: 'function',
    name: 'setPersonhoodAttestation',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'account', type: 'address' },
      { name: 'verified', type: 'bool' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'popAttested',
    stateMutability: 'view',
    inputs: [{ name: '', type: 'address' }],
    outputs: [{ name: '', type: 'bool' }],
  },
  {
    type: 'function',
    name: 'registerSubname',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'parentNode', type: 'bytes32' },
      { name: 'label', type: 'string' },
      { name: 'owner', type: 'address' },
      { name: 'initialManifestUri', type: 'string' },
      { name: 'interestsBloom', type: 'bytes32' },
    ],
    outputs: [{ name: 'subNode', type: 'bytes32' }],
  },
  {
    type: 'function',
    name: 'updateSpacePointer',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'dotNode', type: 'bytes32' },
      { name: 'manifestUri', type: 'string' },
      { name: 'interestsBloom', type: 'bytes32' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'updateSpaceWithName',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'dotNode', type: 'bytes32' },
      { name: 'dotName', type: 'string' },
      { name: 'manifestUri', type: 'string' },
      { name: 'interestsBloom', type: 'bytes32' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'getSpaceRecord',
    stateMutability: 'view',
    inputs: [{ name: 'dotNode', type: 'bytes32' }],
    outputs: [{ name: '', type: 'tuple', components: SPACE_RECORD_TUPLE }],
  },
  {
    type: 'function',
    name: 'listSpaces',
    stateMutability: 'view',
    inputs: [
      { name: 'offset', type: 'uint256' },
      { name: 'limit', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'tuple[]', components: SPACE_RECORD_TUPLE }],
  },
  {
    type: 'function',
    name: 'createCircle',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'name', type: 'string' },
      { name: 'topicTag', type: 'string' },
      { name: 'requirePoP', type: 'bool' },
      { name: 'maxMembers', type: 'uint32' },
    ],
    outputs: [{ name: 'circleId', type: 'bytes32' }],
  },
  {
    type: 'function',
    name: 'joinCircle',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'circleId', type: 'bytes32' }],
    outputs: [],
  },
  {
    type: 'function',
    name: 'circleMembers',
    stateMutability: 'view',
    inputs: [
      { name: 'circleId', type: 'bytes32' },
      { name: 'member', type: 'address' },
    ],
    outputs: [{ name: '', type: 'bool' }],
  },
  {
    type: 'function',
    name: 'listCircles',
    stateMutability: 'view',
    inputs: [
      { name: 'offset', type: 'uint256' },
      { name: 'limit', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'tuple[]', components: CIRCLE_RECORD_TUPLE }],
  },
  {
    type: 'function',
    name: 'putContentBlob',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'uriHash', type: 'bytes32' },
      { name: 'jsonPayload', type: 'string' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'getContentBlob',
    stateMutability: 'view',
    inputs: [{ name: 'uriHash', type: 'bytes32' }],
    outputs: [{ name: '', type: 'string' }],
  },
] as const;
