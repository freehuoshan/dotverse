import type { MessageCatalog } from '../zh-CN/index.js';
import { enCommon } from './common.js';
import { enDiscover } from './discover.js';
import { enSpace } from './space.js';
import { enStorage } from './storage.js';
import { enStudio } from './studio.js';
import { enCircles } from './circles.js';
import { enErrors } from './errors.js';

export const en: MessageCatalog = {
  ...enCommon,
  ...enDiscover,
  ...enSpace,
  ...enStorage,
  ...enStudio,
  ...enCircles,
  ...enErrors,
};
