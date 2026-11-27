import type { StorageDriverType } from '@research/shared-types';
export { GDRIVE_APPS_SCRIPT_TEMPLATE } from './gdrive-script-template.js';

export const DRIVER_PRESETS: Record<
  StorageDriverType,
  { readonly label: string; readonly gateway: string; readonly upload: string; readonly hint: string }
> = {
  r2: {
    label: 'Cloudflare R2（推荐全能：长文 / 图床 / 大视频分片上传 · 10GB免费 0流量费）',
    gateway: 'https://pub-my-space.r2.dev/',
    upload: 'https://my-r2-uploader.workers.dev/',
    hint: '【准备发视频请首选 R2】支持 20MB 自动分片上传 GB 级大视频 + 原生流式进度条拖动，永久免流量费。部署下方 Worker 模板后填入 *.r2.dev/ 公开域名与 *.workers.dev/ 上传地址即可。',
  },
  gdrive: {
    label: 'Google Drive（免绑卡轻量首选：15GB免费 · 长文/图/≤15MB短视频）',
    gateway: 'https://script.google.com/macros/s/YOUR_DEPLOY_ID/exec',
    upload: 'https://script.google.com/macros/s/YOUR_DEPLOY_ID/exec',
    hint: '适合日常长文、短帖、配图与 ≤15MB 短视频（普通 Google 账号零绑卡即用）。如需发 >15MB 大视频，建议直接拖进 Google Drive 设为公开后贴链接，或后续一键整库搬家到 Cloudflare R2。',
  },
  ipfs: {
    label: 'Pinata IPFS（去中心化内容寻址：适合长文与静态图床）',
    gateway: 'https://gateway.pinata.cloud/ipfs/',
    upload: 'https://api.pinata.cloud/pinning/pinJSONToIPFS',
    hint: '填入 Pinata JWT 即可浏览器直传 IPFS（图片自动走 pinFileToIPFS）；大视频仍建议选择 Cloudflare R2 以获最佳流式播放体验。',
  },
  arweave: {
    label: 'Arweave / Irys（一次付费永久归档，需自建 *.workers.dev 代理）',
    gateway: 'https://arweave.net/',
    upload: 'https://my-arweave-uploader.workers.dev/',
    hint: '读取 arweave.net 原生支持；写入请填写自建 *.workers.dev 代理端点（直接填官方 uploader.irys.xyz 需 ANS-104 签名）。',
  },
  'ps-node': {
    label: '高级自托管节点 ps-node（自有 Linux 服务器 · 挑战登录 · 分片断点续传）',
    gateway: 'https://space.example.com/',
    upload: '',
    hint: '进阶选项：连接你自己在 Linux 主机部署的个人空间节点 (ps-node OpenAPI 3.1)。登录会话令牌仅驻留内存、绝不落盘，内容随时可一键迁回 R2 / IPFS。',
  },
};

export const R2_S3_ENDPOINT_PLACEHOLDER = 'https://<account-id>.r2.cloudflarestorage.com/<bucket-name>';

export const R2_S3_CORS_TEMPLATE = `[
  {
    "AllowedOrigins": ["*"],
    "AllowedMethods": ["GET", "PUT", "POST", "DELETE", "HEAD"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 86400
  }
]`;

export const R2_WORKER_TEMPLATE = `// Cloudflare R2 全能上传/分片大视频/自动清理 Worker（绑定 R2 Bucket：BUCKET，可选 Secret：UPLOAD_TOKEN）
export default {
  async fetch(request, env) {
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'PUT, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (env.UPLOAD_TOKEN && request.headers.get('Authorization') !== \`Bearer \${env.UPLOAD_TOKEN}\`) {
      return new Response('Unauthorized', { status: 401, headers: cors });
    }
    const url = new URL(request.url);
    const key = decodeURIComponent(url.pathname.replace(/^\\/+/, ''));
    if (!key) return new Response('Missing object key', { status: 400, headers: cors });

    // R2 原生分片上传（突破 Worker 100MB 限制，支持 GB 级大视频流式直传）
    const mp = url.searchParams.get('mp');
    if (mp === 'create' && request.method === 'POST') {
      const { contentType } = await request.json().catch(() => ({}));
      const upload = await env.BUCKET.createMultipartUpload(key, {
        httpMetadata: { contentType: contentType || 'application/octet-stream' },
      });
      return Response.json({ ok: true, uploadId: upload.uploadId, key }, { headers: cors });
    }
    if (mp === 'part' && request.method === 'PUT') {
      const uploadId = url.searchParams.get('uploadId') || '';
      const partNumber = Number(url.searchParams.get('partNumber') || '0');
      const upload = env.BUCKET.resumeMultipartUpload(key, uploadId);
      const part = await upload.uploadPart(partNumber, request.body);
      return Response.json({ ok: true, partNumber, etag: part.etag }, { headers: cors });
    }
    if (mp === 'complete' && request.method === 'POST') {
      const uploadId = url.searchParams.get('uploadId') || '';
      const { parts } = await request.json();
      const upload = env.BUCKET.resumeMultipartUpload(key, uploadId);
      await upload.complete(parts);
      return Response.json({ ok: true, key }, { headers: cors });
    }
    if (mp === 'abort' && request.method === 'DELETE') {
      const uploadId = url.searchParams.get('uploadId') || '';
      await env.BUCKET.resumeMultipartUpload(key, uploadId).abort();
      return Response.json({ ok: true, aborted: uploadId }, { headers: cors });
    }

    if (request.method === 'DELETE') {
      await env.BUCKET.delete(key);
      return Response.json({ ok: true, deleted: key }, { headers: cors });
    }
    if (request.method === 'PUT') {
      await env.BUCKET.put(key, request.body, {
        httpMetadata: { contentType: request.headers.get('Content-Type') || 'application/octet-stream' },
      });
      return Response.json({ ok: true, key }, { headers: cors });
    }
    return new Response('Method Not Allowed', { status: 405, headers: cors });
  },
};`;
