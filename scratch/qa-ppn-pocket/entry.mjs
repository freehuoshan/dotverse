import { startPocketWorker } from './worker.mjs';

void startPocketWorker().catch((error) => console.error('DotVerse Pocket worker:', error));
