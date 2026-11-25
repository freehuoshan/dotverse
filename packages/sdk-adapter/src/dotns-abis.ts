export const DOTNS_REGISTRY_ABI = [
  {
    type: 'function',
    name: 'owner',
    stateMutability: 'view',
    inputs: [{ name: 'node', type: 'bytes32' }],
    outputs: [{ name: '', type: 'address' }],
  },
  {
    type: 'function',
    name: 'resolver',
    stateMutability: 'view',
    inputs: [{ name: 'node', type: 'bytes32' }],
    outputs: [{ name: '', type: 'address' }],
  },
  {
    type: 'function',
    name: 'setResolver',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'node', type: 'bytes32' },
      { name: 'newResolver', type: 'address' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'setSubnodeOwner',
    stateMutability: 'nonpayable',
    inputs: [
      {
        name: 'record',
        type: 'tuple',
        components: [
          { name: 'parentNode', type: 'bytes32' },
          { name: 'subLabel', type: 'string' },
          { name: 'parentLabel', type: 'string' },
          { name: 'owner', type: 'address' },
          { name: 'persist', type: 'bool' },
        ],
      },
    ],
    outputs: [{ name: 'subnode', type: 'bytes32' }],
  },
] as const;

export const DOTNS_REGISTRY_LEGACY_SUBNODE_ABI = [
  {
    type: 'function',
    name: 'setSubnodeOwner',
    stateMutability: 'nonpayable',
    inputs: [
      {
        name: 'record',
        type: 'tuple',
        components: [
          { name: 'parentNode', type: 'bytes32' },
          { name: 'subLabel', type: 'string' },
          { name: 'parentLabel', type: 'string' },
          { name: 'owner', type: 'address' },
        ],
      },
    ],
    outputs: [{ name: 'subnode', type: 'bytes32' }],
  },
] as const;

export const DOTNS_CONTENT_RESOLVER_ABI = [
  {
    type: 'function',
    name: 'setContenthash',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'node', type: 'bytes32' },
      { name: 'hash', type: 'bytes' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'contenthash',
    stateMutability: 'view',
    inputs: [{ name: 'node', type: 'bytes32' }],
    outputs: [{ name: '', type: 'bytes' }],
  },
  {
    type: 'function',
    name: 'setText',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'node', type: 'bytes32' },
      { name: 'key', type: 'string' },
      { name: 'value', type: 'string' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'text',
    stateMutability: 'view',
    inputs: [
      { name: 'node', type: 'bytes32' },
      { name: 'key', type: 'string' },
    ],
    outputs: [{ name: '', type: 'string' }],
  },
] as const;

const REG_OLD_TUPLE = [
  { name: 'label', type: 'string' },
  { name: 'owner', type: 'address' },
  { name: 'secret', type: 'bytes32' },
  { name: 'reserved', type: 'bool' },
] as const;

const REG_V06_TUPLE = [
  ...REG_OLD_TUPLE,
  { name: 'maxPrice', type: 'uint256' },
  { name: 'pricingVersion', type: 'uint256' },
] as const;

export const DOTNS_CONTROLLER_OLD_ABI = [
  {
    type: 'function',
    name: 'makeCommitment',
    stateMutability: 'view',
    inputs: [{ name: 'registration', type: 'tuple', components: REG_OLD_TUPLE }],
    outputs: [{ name: '', type: 'bytes32' }],
  },
  {
    type: 'function',
    name: 'commit',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'commitment', type: 'bytes32' }],
    outputs: [],
  },
  {
    type: 'function',
    name: 'minCommitmentAge',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'register',
    stateMutability: 'payable',
    inputs: [{ name: 'registration', type: 'tuple', components: REG_OLD_TUPLE }],
    outputs: [],
  },
] as const;

export const DOTNS_CONTROLLER_V06_ABI = [
  {
    type: 'function',
    name: 'makeCommitment',
    stateMutability: 'pure',
    inputs: [{ name: 'registration', type: 'tuple', components: REG_V06_TUPLE }],
    outputs: [{ name: '', type: 'bytes32' }],
  },
  {
    type: 'function',
    name: 'commit',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'commitment', type: 'bytes32' }],
    outputs: [],
  },
  {
    type: 'function',
    name: 'minCommitmentAge',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'register',
    stateMutability: 'payable',
    inputs: [{ name: 'registration', type: 'tuple', components: REG_V06_TUPLE }],
    outputs: [],
  },
] as const;

export const POP_RULES_OLD_ABI = [
  {
    type: 'function',
    name: 'startingPrice',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint256' }],
  },
] as const;

export const POP_RULES_V06_ABI = [
  {
    type: 'function',
    name: 'pricingVersion',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'price',
    stateMutability: 'view',
    inputs: [{ name: 'name', type: 'string' }],
    outputs: [{ name: '', type: 'uint256' }],
  },
] as const;
