import { zhCNCommon } from './common.js';
import { zhCNDiscover } from './discover.js';
import { zhCNSpace } from './space.js';
import { zhCNStorage } from './storage.js';
import { zhCNStudio } from './studio.js';
import { zhCNCircles } from './circles.js';
import { zhCNErrors } from './errors.js';

export const zhCN = {
  ...zhCNCommon,
  ...zhCNDiscover,
  ...zhCNSpace,
  ...zhCNStorage,
  ...zhCNStudio,
  ...zhCNCircles,
  ...zhCNErrors,
} as const;

export type TranslationKey = keyof typeof zhCN;
export type MessageCatalog = Readonly<Record<TranslationKey, string>>;
