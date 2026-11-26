import React from 'react';
import type {
  ConflictResolutionStrategy,
  ManifestConflictState,
} from '../services/conflict-ops.js';

interface ManifestConflictModalProps {
  readonly conflict: ManifestConflictState;
  readonly busy: boolean;
  readonly errorText: string | null;
  readonly onResolve: (strategy: ConflictResolutionStrategy) => void;
  readonly onClose: () => void;
}

/**
 * V2.0 Phase 2B Multi-Device Conflict Resolution Modal (ADR-009 / VF-22 / VAT-08).
 * Shown when another device wrote a higher `manifestSeq` to remote storage, letting the user
 * merge both devices' content losslessly or explicitly overwrite remote with local state.
 */
export const ManifestConflictModal: React.FC<ManifestConflictModalProps> = ({
  conflict,
  busy,
  errorText,
  onResolve,
  onClose,
}) => {
  const localIds = new Set(conflict.localManifest.items.map((i) => i.id));
  const remoteIds = new Set(conflict.remoteManifest.items.map((i) => i.id));
  const remoteOnly = conflict.remoteManifest.items.filter((i) => !localIds.has(i.id));
  const localOnly = conflict.localManifest.items.filter((i) => !remoteIds.has(i.id));

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      data-testid="manifest-conflict-modal"
    >
      <div className="space-modal-card" style={{ maxWidth: 540 }}>
        <div className="space-modal-header">
          <h3>检测到多设备版本冲突 · {conflict.localManifest.dotName}</h3>
          <button type="button" className="btn-ghost-xs" onClick={onClose} disabled={busy}>
            ✕
          </button>
        </div>

        <div className="alert-warn" style={{ margin: '12px 0' }}>
          另一台设备已发布更新版本（远端 <strong>seq #{conflict.remoteSeq}</strong> &gt; 本机{' '}
          <strong>seq #{conflict.localSeq}</strong>）。为防止静默覆盖丢失内容，请选择合并策略：
        </div>

        <div className="sovereignty-metrics-row" style={{ marginBottom: 12 }}>
          <div className="storage-stat-box">
            <span className="stat-label">本机目录版本 / 条目数</span>
            <strong>
              seq #{conflict.localSeq} · {conflict.localManifest.items.length} 篇
            </strong>
            <span className="stat-sub">仅本机新增：{localOnly.length} 篇</span>
          </div>
          <div className="storage-stat-box">
            <span className="stat-label">远端目录版本 / 条目数</span>
            <strong>
              seq #{conflict.remoteSeq} · {conflict.remoteManifest.items.length} 篇
            </strong>
            <span className="stat-sub">仅远端新增：{remoteOnly.length} 篇</span>
          </div>
        </div>

        {remoteOnly.length > 0 && (
          <div className="alert-subtle" style={{ marginBottom: 12, display: 'block' }}>
            <strong>远端新增条目预览：</strong>
            <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
              {remoteOnly.slice(0, 4).map((item) => (
                <li key={item.id}>{item.title}</li>
              ))}
              {remoteOnly.length > 4 && <li>…其余 {remoteOnly.length - 4} 篇</li>}
            </ul>
          </div>
        )}

        {errorText && (
          <div className="alert-warn" style={{ marginBottom: 12 }}>
            {errorText}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="btn-ghost-sm" onClick={onClose} disabled={busy}>
            稍后处理
          </button>
          <button
            type="button"
            className="btn-secondary-sm"
            data-testid="conflict-force-btn"
            disabled={busy}
            onClick={() => onResolve('force-local')}
          >
            保留本机覆盖远端
          </button>
          <button
            type="button"
            className="btn-primary-sm"
            data-testid="conflict-merge-btn"
            disabled={busy}
            onClick={() => onResolve('merge')}
          >
            {busy ? '正在合并...' : '合并两台设备内容（推荐）'}
          </button>
        </div>
      </div>
    </div>
  );
};
