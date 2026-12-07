import { defineConfig } from '@parity/polkadot-app-deploy';

export default defineConfig({
  domain: 'dotversehub30.dot',
  displayName: 'DotVerse Social Hub',
  description: 'Local-First decentralized knowledge spaces and PoP-verified human circles.',
  icon: { path: './icon.png', format: 'png' },
  executables: [
    { kind: 'app', path: './dist', appVersion: [2, 1, 11] },
    {
      kind: 'worker', path: './dist-worker', appVersion: [0, 1, 0], entrypoint: 'worker.js',
      includes: { pocket: true, chat: false }, pocket: {
        cards: [{ id: 'dotverse-space-card', title: 'DotVerse Knowledge Card', preview: 'preview.json' }],
      },
    },
  ],
});
