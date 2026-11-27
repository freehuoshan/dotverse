import { defineConfig } from '@parity/polkadot-app-deploy';

export default defineConfig({
  domain: 'dotversehub30.dot',
  displayName: 'DotVerse Social Hub',
  description: 'Local-First decentralized knowledge spaces and PoP-verified human circles.',
  icon: { path: './icon.png', format: 'png' },
  executables: [
    { kind: 'app', path: './dist', appVersion: [2, 1, 0] },
  ],
});
