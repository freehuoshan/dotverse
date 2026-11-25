import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AppError } from '@research/shared-types';
import { App } from '../src/App.js';
import {
  SUPPORTED_LOCALES,
  localizeCleanupNote,
  localizeError,
  localizeProgress,
  resolveSupportedLocale,
  translateForLocale,
} from '../src/i18n/index.js';
import { LOCALE_CATALOGS } from '../src/i18n/registry.js';

describe('@research/social-hub extensible multi-language i18n & error localization', () => {
  it('maintains 100% key parity across all registered locales with non-empty strings', () => {
    const baseKeys = Object.keys(LOCALE_CATALOGS['zh-CN']).sort();
    expect(SUPPORTED_LOCALES.length).toBeGreaterThanOrEqual(2);
    for (const meta of SUPPORTED_LOCALES) {
      const catalog = LOCALE_CATALOGS[meta.code];
      expect(Object.keys(catalog).sort()).toEqual(baseKeys);
      for (const key of baseKeys) {
        expect((catalog as Record<string, string>)[key]?.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('resolves BCP-47 locale codes cleanly for browser auto-detection', () => {
    expect(resolveSupportedLocale('zh-CN')).toBe('zh-CN');
    expect(resolveSupportedLocale('zh-TW')).toBe('zh-CN');
    expect(resolveSupportedLocale('zh')).toBe('zh-CN');
    expect(resolveSupportedLocale('en-US')).toBe('en');
    expect(resolveSupportedLocale('en-GB')).toBe('en');
    expect(resolveSupportedLocale('en')).toBe('en');
    expect(resolveSupportedLocale('fr-FR')).toBeNull();
  });

  it('renders full React <App /> tree in both English and Chinese without leaked strings', () => {
    const enHtml = renderToString(<App initialLocale="en" />);
    expect(enHtml).toContain('Discover');
    expect(enHtml).toContain('My Space');
    expect(enHtml).toContain('Create');
    expect(enHtml).toContain('Circles');
    expect(enHtml).toContain('Discover Verified Humans &amp; Independent Studies');
    expect(enHtml).not.toContain('发现同频真人与独立书房');

    const zhHtml = renderToString(<App initialLocale="zh-CN" />);
    expect(zhHtml).toContain('发现同频真人与独立书房');
    expect(zhHtml).toContain('我的空间');
  });

  it('localizes package AppErrors, progress steps, and cleanup notes in English and Chinese', () => {
    const tEn = (key: Parameters<typeof translateForLocale>[1], params?: Parameters<typeof translateForLocale>[2]) =>
      translateForLocale('en', key, params);
    const tZh = (key: Parameters<typeof translateForLocale>[1], params?: Parameters<typeof translateForLocale>[2]) =>
      translateForLocale('zh-CN', key, params);

    const gdriveErr: AppError = {
      code: 'PAYLOAD_TOO_LARGE',
      message: '文件大小 24.5 MB 超过 Google Drive 脚本直传上限（15 MB）。请直接上传...',
    };
    expect(localizeError(gdriveErr, tEn)).toContain('24.5 MB');
    expect(localizeError(gdriveErr, tEn)).toContain('Cloudflare R2');
    expect(localizeError(gdriveErr, tZh)).toContain('24.5 MB');

    const r2PartErr: AppError = {
      code: 'STORAGE_UPLOAD_FAILED',
      message: 'R2 第 2/5 片上传失败 (HTTP 502)',
    };
    expect(localizeError(r2PartErr, tEn)).toBe('R2 part 2/5 upload failed (HTTP 502)');

    const dotErr: AppError = {
      code: 'INVALID_SCHEMA',
      message: '根据波卡 DotNS PopRules 合约规则，基础长度 <= 5 字符的短域名（如 "alice.dot"）属于治理保留域名，不可公开抢注。请使用 9 位及以上字母主干（如 "alicespace30.dot"）！',
    };
    expect(localizeError(dotErr, tEn)).toContain('alicespace30.dot');
    expect(localizeError(dotErr, tEn)).toContain('governance-reserved');

    const structuredErr: AppError = {
      code: 'POP_REQUIRED',
      message: 'raw',
      i18nKey: 'err.popRequired',
    };
    expect(localizeError(structuredErr, tEn)).toContain('Proof of Personhood');

    expect(localizeProgress('正在分片上传至 Cloudflare R2（第 3/4 片 · 75%）...', tEn)).toBe(
      'Uploading to Cloudflare R2 (part 3/4 · 75%)...'
    );
    expect(localizeError({ code: 'STORAGE_UPLOAD_FAILED', message: 'R2 S3 认证被拒 (HTTP 403)：请核对' }, tEn)).toContain('HTTP 403');
    expect(localizeError({ code: 'STORAGE_UPLOAD_FAILED', message: 'R2 桶 CORS 缺少 ExposeHeaders: ["ETag"]' }, tEn)).toContain('ExposeHeaders');
    expect(localizeError({ code: 'STORAGE_UPLOAD_FAILED', message: 'Pinata 认证失败 (HTTP 401)' }, tEn)).toContain('Pinata authentication failed');
    expect(localizeCleanupNote('Arweave 为永久不可变存储，仅已从目录索引移除', tEn)).toContain(
      'Arweave is permanent immutable storage'
    );
  });
});
