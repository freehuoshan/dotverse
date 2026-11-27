import React, { useState } from 'react';
import type { MigrationPlanV1 } from '@research/storage-drivers';

interface MigrationPreflightModalProps {
  readonly plan: MigrationPlanV1;
  readonly targetLabel: string;
  readonly busy: boolean;
  readonly onConfirm: (options: {
    readonly skipOversizedMedia: boolean;
    readonly skipUnreachableItems: boolean;
  }) => void;
  readonly onClose: () => void;
}

/**
 * V2.0 Phase 2C Pre-Flight Migration Modal (STORAGE_MATRIX_AND_MIGRATION.md §3.1 / VF-04 / VF-08).
 * Displays exact item/media counts, preserved external links, encrypted envelopes, and any
 * target-limit or unreachable-source blockers BEFORE uploading a single byte.
 */
export const MigrationPreflightModal: React.FC<MigrationPreflightModalProps> = ({
  plan,
  targetLabel,
  busy,
  onConfirm,
  onClose,
}) => {
  const [skipOversizedMedia, setSkipOversizedMedia] = useState(false);
  const [skipUnreachableItems, setSkipUnreachableItems] = useState(false);

  const hasHardNoMedia = plan.blockers.some((b) => b.code === 'TARGET_NO_MEDIA');
  const hasOversized = plan.oversizedMediaUris.length > 0;
  const hasUnreachable = plan.unreachableItemIds.length > 0;
  const canProceed =
    !hasHardNoMedia &&
    (!hasOversized || skipOversizedMedia) &&
    (!hasUnreachable || skipUnreachableItems);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" data-testid="migration-preflight-modal">
      <div className="space-modal-card" style={{ maxWidth: 540 }}>
        <div className="space-modal-header">
          <h3>存储迁移预检 · {targetLabel}</h3>
          <button type="button" className="btn-ghost-xs" onClick={onClose} disabled={busy}>✕</button>
        </div>

        <div className="sovereignty-metrics-row" style={{ margin: '12px 0' }}>
          <div className="storage-stat-box">
            <span className="stat-label">待搬运条目 / 已就绪跳过</span>
            <strong>{plan.toMigrateJsonCount} / {plan.alreadyOnTargetCount}</strong>
          </div>
          <div className="storage-stat-box">
            <span className="stat-label">待搬运媒体 / 保留外链 / 密文</span>
            <strong>
              {plan.toMigrateMediaUris.length} / {plan.externalLinksPreservedCount} / {plan.encryptedEnvelopesCount}
            </strong>
          </div>
        </div>

        {plan.notices && plan.notices.length > 0 && (
          <div className="alert-ok" data-testid="migration-preflight-notices" style={{ marginBottom: 12 }}>
            {plan.notices.map((n, idx) => (
              <div key={`notice_${idx}`}>{n}</div>
            ))}
          </div>
        )}

        {plan.blockers.length > 0 && (
          <div className="alert-warn" style={{ marginBottom: 12 }}>
            <strong>检测到 {plan.blockers.length} 项迁移前置注意事项：</strong>
            <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
              {plan.blockers.map((b, idx) => (
                <li key={`${b.code}_${idx}`}>{b.message}</li>
              ))}
            </ul>
          </div>
        )}

        {hasOversized && (
          <label className="toggle-inline" style={{ marginBottom: 8 }}>
            <input
              type="checkbox"
              checked={skipOversizedMedia}
              onChange={(e) => setSkipOversizedMedia(e.target.checked)}
            />
            <span>跳过超限大视频（保留原存储链接继续可读，仅迁移其余内容）</span>
          </label>
        )}

        {hasUnreachable && (
          <label className="toggle-inline" style={{ marginBottom: 8 }}>
            <input
              type="checkbox"
              checked={skipUnreachableItems}
              onChange={(e) => setSkipUnreachableItems(e.target.checked)}
            />
            <span>跳过无法从旧存储读取的失联条目（保留原记录，先迁出其余可恢复内容）</span>
          </label>
        )}

        <p className="muted-text" style={{ marginBottom: 14 }}>
          迁移完成前绝不修改旧存储；迁移后请点击顶部同步栏更新链上轻指针（旧桶文件将保留作安全备份）。
        </p>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" className="btn-ghost-sm" onClick={onClose} disabled={busy}>取消</button>
          <button
            type="button"
            className="btn-primary-sm"
            data-testid="confirm-migration-btn"
            disabled={busy || !canProceed}
            onClick={() => onConfirm({ skipOversizedMedia, skipUnreachableItems })}
          >
            {busy ? '正在迁移...' : '确认开始迁移'}
          </button>
        </div>
      </div>
    </div>
  );
};
