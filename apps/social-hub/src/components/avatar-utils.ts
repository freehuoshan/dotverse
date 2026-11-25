import type { TranslateFn } from '../i18n/index.js';

const AVATAR_GRADIENTS = [
  'linear-gradient(135deg, #b5412c 0%, #8f2d1c 100%)',
  'linear-gradient(135deg, #296b4f 0%, #1e523c 100%)',
  'linear-gradient(135deg, #a66c2e 0%, #7d4f1d 100%)',
  'linear-gradient(135deg, #4b5563 0%, #2f3742 100%)',
  'linear-gradient(135deg, #7c4a58 0%, #59333e 100%)',
] as const;

export function getMonogram(label: string): string {
  const clean = label.trim().replace(/^[@#]/, '');
  if (!clean) return 'D';
  return clean.slice(0, 1).toUpperCase();
}

export function getAvatarGradient(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_GRADIENTS[hash % AVATAR_GRADIENTS.length] ?? AVATAR_GRADIENTS[0];
}

export function formatStorageBadge(uri: string, t?: TranslateFn): string {
  if (uri.includes('script.google.com') || uri.includes('googleusercontent.com')) return 'Google Drive';
  if (uri.includes('pinata') || uri.includes('/ipfs/')) return 'IPFS';
  if (uri.includes('r2.dev') || uri.includes('workers.dev')) return 'Cloudflare R2';
  if (uri.includes('arweave.net')) return 'Arweave';
  if (uri.startsWith('dotverse://')) return t ? t('storageBadge.trial') : '体验镜像';
  return t ? t('storageBadge.external') : '外部存储';
}
