import React, { useEffect, useState } from 'react';
import {
  STATEMENT_MAX_BYTES,
  getUtf8ByteLength,
  type CircleChatStatementV1,
  type CircleRecordV1,
  type PresenceStateV1,
  type SpaceManifestV1,
} from '@research/shared-types';
import { isSameAccountAddress } from '@research/sdk-adapter';
import type { SocialHubController } from '../services/hub-controller.js';
import { useI18n } from '../i18n/index.js';
import { getAvatarGradient, getMonogram } from './avatar-utils.js';
import { useCircleDirectory } from './use-circle-directory.js';

interface CirclesPanelProps {
  readonly controller: SocialHubController;
  readonly activeManifest?: SpaceManifestV1 | null;
  readonly onSpaceUpdated?: (manifest: SpaceManifestV1) => void;
}

type CircleChatItem = { msg: CircleChatStatementV1; signer: string; isSeed?: boolean };

function createSeedMessages(): readonly CircleChatItem[] {
  return [{ msg: { v: 1, id: 'seed_1', text: '', ts: Date.now() - 600_000 }, signer: 'linus.dotversehub30.dot', isSeed: true }];
}

export const CirclesPanel: React.FC<CirclesPanelProps> = ({ controller, activeManifest, onSpaceUpdated }) => {
  const { t, formatError } = useI18n();
  const [joinedIds, setJoinedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [selectedCircleId, setSelectedCircleId] = useState('0xcircle_readers01');
  const { circles, status: directoryStatus, refresh: loadCircles } = useCircleDirectory(controller, setSelectedCircleId);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newCircleName, setNewCircleName] = useState(() => t('circles.defaultName'));
  const [newCircleTag, setNewCircleTag] = useState('cognitive-science');
  const [requirePoP, setRequirePoP] = useState(true);
  const [chatInput, setChatInput] = useState('');
  const [readingNowStatus, setReadingNowStatus] = useState('Thinking, Fast and Slow');
  const [presenceList, setPresenceList] = useState<readonly { key: string; state: PresenceStateV1; signer: string }[]>([
    { key: 'presence/linus', state: { v: 1, s: 'reading', r: 'The Sovereign Individual', ts: Date.now() }, signer: 'linus.dotversehub30.dot' },
  ]);
  const [messages, setMessages] = useState<readonly CircleChatItem[]>(createSeedMessages);
  const [isBusy, setIsBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const pSub = controller.adapter.statementStore.onChannelChange<PresenceStateV1>(
      'global-presence',
      (channelKey, val, signer) => {
        setPresenceList((prev) => [{ key: channelKey, state: val, signer }, ...prev.filter((p) => p.key !== channelKey)]);
      }
    );
    return () => pSub.unsubscribe();
  }, [controller]);

  useEffect(() => {
    setMessages(createSeedMessages());
    const sub = controller.adapter.statementStore.subscribe<CircleChatStatementV1>(
      `circle:${selectedCircleId}`,
      (payload, signer) => {
        setMessages((prev) => (prev.some((m) => m.msg.id === payload.id) ? prev : [...prev, { msg: payload, signer }]));
      }
    );
    return () => sub.unsubscribe();
  }, [controller, selectedCircleId]);

  const handleCreateCircle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    setIsBusy(true); setErrorMsg(null);
    try {
      const res = await controller.adapter.chain.createCircle({
        name: newCircleName, topicTag: newCircleTag, requirePoP, maxMembers: 50,
      });
      if (!res.ok) {
        setErrorMsg(t('circles.errCreate', { code: res.error.code, message: formatError(res.error) }));
        return;
      }
      await loadCircles();
      setSelectedCircleId(res.value.circleId);
      setJoinedIds((prev) => new Set([...prev, res.value.circleId]));
      setShowCreateForm(false);
      void controller.syncCircleMembership({ circleId: res.value.circleId, name: res.value.name, role: 'owner', joinedAt: Date.now() })
        .then((mRes) => { if (mRes.ok && mRes.value && onSpaceUpdated) onSpaceUpdated(mRes.value.manifest); });
      setStatusMsg(t('circles.created', { name: res.value.name }));
    } finally { setIsBusy(false); }
  };

  const handleJoinCircle = async (circleId: string) => {
    if (isBusy) return;
    setIsBusy(true); setErrorMsg(null);
    try {
      const res = await controller.adapter.chain.joinCircle(circleId);
      if (!res.ok) {
        setErrorMsg(t('circles.errJoin', { code: res.error.code, message: formatError(res.error) }));
        return;
      }
      await loadCircles();
      setSelectedCircleId(circleId);
      setJoinedIds((prev) => new Set([...prev, circleId]));
      void controller.syncCircleMembership({ circleId: res.value.circleId, name: res.value.name, role: 'member', joinedAt: Date.now() })
        .then((mRes) => { if (mRes.ok && mRes.value && onSpaceUpdated) onSpaceUpdated(mRes.value.manifest); });
      setStatusMsg(t('circles.joined', { name: res.value.name }));
    } finally { setIsBusy(false); }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy || !chatInput.trim() || payloadBytes > STATEMENT_MAX_BYTES) return;
    setIsBusy(true); setErrorMsg(null);
    try {
      const res = await controller.sendCircleMessage(selectedCircleId, chatInput);
      if (!res.ok) {
        setErrorMsg(t('circles.errSend', { code: res.error.code, message: formatError(res.error) }));
        return;
      }
      setChatInput('');
    } finally {
      setIsBusy(false);
    }
  };

  const handleBroadcastPresence = async () => {
    if (isBusy) return;
    setIsBusy(true);
    try {
      const res = await controller.publishReadingPresence(readingNowStatus);
      if (res.ok) setStatusMsg(t('circles.presenceUpdated', { book: readingNowStatus }));
      else setErrorMsg(formatError(res.error));
    } finally {
      setIsBusy(false);
    }
  };

  const activeCircle = circles.find((c) => c.circleId === selectedCircleId);
  const myAddr = controller.adapter.getCurrentAccount()?.address ?? '';
  const manifestCircleIds = new Set((activeManifest?.circles ?? []).map((c) => c.circleId));
  const isJoinedCircle = (c: CircleRecordV1) =>
    joinedIds.has(c.circleId) || manifestCircleIds.has(c.circleId) || (Boolean(myAddr) && isSameAccountAddress(c.creator, myAddr));
  const trimmedChat = chatInput.trim();
  const payloadBytes = trimmedChat
    ? getUtf8ByteLength({ k: 'stmt', s: myAddr.slice(0, 16), p: { v: 1, id: 'm_0000000000000_0', text: trimmedChat, ts: Date.now() } })
    : 0;

  return (
    <section className="view-section">
      <div className="presence-bar presence-ribbon">
        <div className="presence-edit">
          <span className="presence-label">{t('circles.presenceLabel')}</span>
          <input
            value={readingNowStatus}
            onChange={(e) => setReadingNowStatus(e.target.value)}
            placeholder={t('circles.presencePlaceholder')}
          />
          <button type="button" className="btn-ghost-sm" disabled={isBusy} onClick={() => void handleBroadcastPresence()}>
            {t('circles.updatePresence')}
          </button>
        </div>
        <div className="presence-peers">
          {presenceList.slice(0, 3).map((p) => (
            <span key={p.key} className="presence-pill">
              <span className="status-dot ok" />
              {p.signer.slice(0, 12)}: {p.state.r ? `《${p.state.r}》` : p.state.s}
            </span>
          ))}
        </div>
      </div>

      {statusMsg && <div className="alert-ok">{statusMsg}</div>}
      {errorMsg && <div className="alert-warn">{errorMsg}</div>}

      <div className="circles-shell">
        <aside className="circles-sidebar">
          <div className="sidebar-head">
            <h3>{t('circles.sidebarTitle', { count: circles.length })}</h3>
            <button type="button" className="btn-ghost-xs" onClick={() => setShowCreateForm((v) => !v)}>
              {showCreateForm ? t('action.cancel') : t('circles.newCircleBtn')}
            </button>
          </div>

          {directoryStatus === 'loading' && <p role="status">{t('circles.directoryLoading')}</p>}
          {directoryStatus === 'failed' && (
            <div className="alert-warn">
              <p role="alert">{t('circles.directoryFailed')}</p>
              <button type="button" className="btn-link" onClick={() => void loadCircles()}>{t('circles.directoryRetry')}</button>
            </div>
          )}
          {showCreateForm && (
            <form onSubmit={(e) => void handleCreateCircle(e)} className="create-circle-box">
              <input value={newCircleName} onChange={(e) => setNewCircleName(e.target.value)} placeholder={t('circles.namePlaceholder')} required />
              <input value={newCircleTag} onChange={(e) => setNewCircleTag(e.target.value)} placeholder={t('circles.tagPlaceholder')} required />
              <label className="toggle-inline">
                <input type="checkbox" checked={requirePoP} onChange={(e) => setRequirePoP(e.target.checked)} />
                <span>{t('circles.requirePopLabel')}</span>
              </label>
              <button type="submit" className="btn-primary-sm full" disabled={isBusy}>{t('circles.createSubmit')}</button>
            </form>
          )}

          <ul className="circle-list">
            {circles.map((c) => (
              <li
                key={c.circleId}
                className={c.circleId === selectedCircleId ? 'circle-item active' : 'circle-item'}
                onClick={() => setSelectedCircleId(c.circleId)}
              >
                <div className="circle-item-left">
                  <div className="avatar-badge sm" style={{ background: getAvatarGradient(c.name) }} aria-hidden="true">
                    {getMonogram(c.name)}
                  </div>
                  <div className="circle-item-body">
                    <strong className="clip-one-line">{c.name}</strong>
                    <div className="circle-meta">
                      <span>#{c.topicTag}</span>
                      <span>· {c.memberCount}/{c.maxMembers}</span>
                      {c.requirePoP && <span className="badge-verified">PoP</span>}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className={isJoinedCircle(c) ? 'btn-ghost-xs active' : 'btn-ghost-xs'}
                  disabled={isBusy || isJoinedCircle(c)}
                  onClick={(e) => { e.stopPropagation(); void handleJoinCircle(c.circleId); }}
                >
                  {isJoinedCircle(c) ? '✓' : t('circles.joinBtn')}
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <div className="chat-pane">
          <div className="chat-pane-head">
            <div className="chat-head-lockup">
              <div
                className="avatar-badge sm"
                style={{ background: getAvatarGradient(activeCircle?.name ?? 'Circle') }}
                aria-hidden="true"
              >
                {getMonogram(activeCircle?.name ?? 'C')}
              </div>
              <div>
                <h3>{activeCircle?.name ?? t('circles.defaultChannel')}</h3>
                <span className="muted-text">
                  {activeCircle
                    ? t('circles.membersMeta', { tag: activeCircle.topicTag, count: activeCircle.memberCount })
                    : t('circles.defaultSubtitle')}
                </span>
              </div>
            </div>
            <span className="badge-subtle">Statement Store</span>
          </div>

          <div className="chat-messages">
            {messages.map((item) => (
              <div key={item.msg.id} className="chat-row">
                <div
                  className="avatar-badge xs"
                  style={{ background: getAvatarGradient(item.signer) }}
                  aria-hidden="true"
                >
                  {getMonogram(item.signer)}
                </div>
                <div className="chat-bubble">
                  <div className="chat-meta">
                    <strong>{item.signer.slice(0, 18)}</strong>
                    <span>{new Date(item.msg.ts).toLocaleTimeString()}</span>
                  </div>
                  <div className="chat-text">
                    {item.isSeed ? t('circles.seedWelcome') : item.msg.text}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={(e) => void handleSendChat(e)} className="chat-input-row">
            <input value={chatInput} onChange={(e) => setChatInput(e.target.value)} placeholder={t('circles.chatPlaceholder')} />
            <span className={payloadBytes > 420 ? 'byte-count warn' : 'byte-count'}>{payloadBytes}B/{STATEMENT_MAX_BYTES}B</span>
            <button type="submit" className="btn-primary-sm" disabled={isBusy || !trimmedChat || payloadBytes > STATEMENT_MAX_BYTES}>
              {t('circles.sendBtn')}
            </button>
          </form>
        </div>
      </div>
    </section>
  );
};
