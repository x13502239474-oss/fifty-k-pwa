import type { AILevel, RoomConfig, RoomState } from '@fifty-k/engine';
import {
  Check,
  Copy,
  LogOut,
  MessageSquareShare,
  Play,
  Share2,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  buildInviteUrl,
  buildWeChatInviteText,
  copyToClipboard,
  nativeShareInvite,
} from '../services/shareHelper.js';
import { getAiLevelLabel } from '../services/comboLabel.js';

interface LobbyRoomProps {
  room: RoomState;
  selfPlayerId: string;
  onToast: (msg: string) => void;
  onToggleReady: (ready: boolean) => void;
  onUpdateConfig: (patch: Partial<RoomConfig>) => void;
  onStartGame: () => void;
  onLeave: () => void;
  onDissolve: () => void;
}

export function LobbyRoom({
  room,
  selfPlayerId,
  onToast,
  onToggleReady,
  onUpdateConfig,
  onStartGame,
  onLeave,
  onDissolve,
}: LobbyRoomProps) {
  const isHost = room.hostPlayerId === selfPlayerId;
  const selfSeat = room.seats.find(
    (s) => s.kind === 'HUMAN' && s.playerId === selfPlayerId,
  );
  const inviteUrl = buildInviteUrl(room.roomCode);

  const handleCopyLink = async () => {
    const ok = await copyToClipboard(inviteUrl);
    onToast(ok ? '已复制邀请链接' : '复制失败，请手动复制链接');
  };

  const handleCopyWeChat = async () => {
    const ok = await copyToClipboard(buildWeChatInviteText(room.roomCode));
    onToast(ok ? '已复制完整微信邀请信息' : '复制失败，请手动复制');
  };

  const handleNativeShare = async () => {
    const ok = await nativeShareInvite(room.roomCode);
    if (!ok) {
      await handleCopyWeChat();
    }
  };

  const hasNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <div className="scroll-screen">
      <div className="container-narrow" style={{ display: 'grid', gap: 14 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              私人联机房间
            </div>
            <h2 style={{ margin: '2px 0 0', fontFamily: 'var(--font-mono)', letterSpacing: 3 }}>
              {room.roomCode}
            </h2>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-ghost btn-sm" onClick={onLeave}>
              <LogOut size={15} />
              离开
            </button>
            {isHost && (
              <button className="btn btn-danger btn-sm" onClick={onDissolve}>
                <Trash2 size={15} />
                解散
              </button>
            )}
          </div>
        </div>

        {/* WeChat & Link Share Panel */}
        <div className="panel" style={{ borderColor: 'var(--border-amber)' }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>
            邀请好友加入
          </div>
          <div
            style={{
              fontSize: 12,
              color: 'var(--text-secondary)',
              background: 'var(--bg-canvas)',
              padding: '8px 10px',
              borderRadius: 'var(--radius-sm)',
              wordBreak: 'break-all',
              marginBottom: 10,
              fontFamily: 'var(--font-mono)',
            }}
          >
            {inviteUrl}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              className="btn btn-secondary btn-sm"
              style={{ flex: 1 }}
              onClick={handleCopyLink}
            >
              <Copy size={14} />
              复制邀请链接
            </button>
            <button
              className="btn btn-primary btn-sm"
              style={{ flex: 1 }}
              onClick={handleCopyWeChat}
            >
              <MessageSquareShare size={14} />
              复制微信邀请
            </button>
            {hasNativeShare && (
              <button
                className="btn btn-secondary btn-sm"
                onClick={handleNativeShare}
              >
                <Share2 size={14} />
                系统分享
              </button>
            )}
          </div>
        </div>

        {/* 4 Seats */}
        <div className="panel" style={{ display: 'grid', gap: 8 }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 2 }}>
            房间座位（4人）
          </div>
          {room.seats.map((s) => (
            <div
              key={s.seat}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 12px',
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-canvas)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div>
                <div style={{ fontSize: 14, fontWeight: 600 }}>
                  {s.kind === 'EMPTY' ? `空位 #${s.seat + 1}` : s.nickname}
                  {s.playerId === room.hostPlayerId ? '（房主）' : ''}
                  {s.playerId === selfPlayerId ? ' · 你' : ''}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                  {s.kind === 'AI'
                    ? `AI 补位 · ${getAiLevelLabel(room.config.aiLevel)}`
                    : s.kind === 'HUMAN'
                      ? s.connected
                        ? '真人在线'
                        : '暂时离线'
                      : '等待加入'}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {s.kind === 'HUMAN' &&
                  (s.connected ? (
                    <Wifi size={14} color="#44b587" />
                  ) : (
                    <WifiOff size={14} color="#d44d4d" />
                  ))}
                {s.kind !== 'EMPTY' && (
                  <span className={`pill ${s.ready ? 'pill-emerald' : ''}`}>
                    {s.ready ? (
                      <>
                        <Check size={12} /> 已准备
                      </>
                    ) : (
                      '未准备'
                    )}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Host Configuration */}
        <div className="panel" style={{ display: 'grid', gap: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 700 }}>
            对局配置{isHost ? '' : '（仅房主可修改）'}
          </div>

          <div style={{ display: 'grid', gap: 6 }}>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              对战模式
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {(
                [
                  ['4H', '四人真人'],
                  ['3H_1AI', '3真人 + 1AI'],
                  ['2H_2AI', '2真人 + 2AI'],
                ] as const
              ).map(([preset, label]) => (
                <button
                  key={preset}
                  disabled={!isHost}
                  className={`btn btn-sm ${
                    room.config.modePreset === preset
                      ? 'btn-primary'
                      : 'btn-secondary'
                  }`}
                  style={{ flex: 1 }}
                  onClick={() => onUpdateConfig({ modePreset: preset })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'grid', gap: 6 }}>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              AI 难度等级
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {([1, 2, 3, 4, 5] as AILevel[]).map((lvl) => (
                <button
                  key={lvl}
                  disabled={!isHost}
                  className={`btn btn-sm ${
                    room.config.aiLevel === lvl
                      ? 'btn-primary'
                      : 'btn-secondary'
                  }`}
                  onClick={() => onUpdateConfig({ aiLevel: lvl })}
                >
                  Lv.{lvl}
                </button>
              ))}
            </div>
          </div>

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: 13,
            }}
          >
            <span>空位开局时自动由 AI 补齐</span>
            <input
              type="checkbox"
              disabled={!isHost}
              checked={room.config.allowAiBackfill}
              onChange={(e) =>
                onUpdateConfig({ allowAiBackfill: e.target.checked })
              }
            />
          </label>
        </div>

        {/* Bottom Primary CTA */}
        {isHost ? (
          <button className="btn btn-primary" onClick={onStartGame}>
            <Play size={16} />
            开始对局
          </button>
        ) : (
          selfSeat && (
            <button
              className={`btn ${
                selfSeat.ready ? 'btn-secondary' : 'btn-primary'
              }`}
              onClick={() => onToggleReady(!selfSeat.ready)}
            >
              {selfSeat.ready ? '取消准备' : '准备就绪'}
            </button>
          )
        )}
      </div>
    </div>
  );
}
