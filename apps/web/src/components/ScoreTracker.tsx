import type { PlayerObservation, SeatIndex } from '@fifty-k/engine';
import { X } from 'lucide-react';
import type { SeatMetaDisplay } from './GameTable.js';
import { PlayerAvatar } from './PlayerAvatar.js';

interface ScoreTrackerProps {
  obs: PlayerObservation;
  seatMetas: [SeatMetaDisplay, SeatMetaDisplay, SeatMetaDisplay, SeatMetaDisplay];
  onClose: () => void;
}

const SUITS = [
  { key: 'SPADE', symbol: '♠', label: '黑桃', color: '#e5e7eb' },
  { key: 'HEART', symbol: '♥', label: '红桃', color: '#ef4444' },
  { key: 'CLUB', symbol: '♣', label: '梅花', color: '#e5e7eb' },
  { key: 'DIAMOND', symbol: '♦', label: '方块', color: '#ef4444' },
] as const;

const SCORE_RANKS = ['5', '10', 'K'] as const;

export function ScoreTracker({ obs, seatMetas, onClose }: ScoreTrackerProps) {
  const entryById = new Map(
    obs.playedScoreCards.map((e) => [e.card.id, e]),
  );

  const prefixMap = {
    SPADE: 'S',
    HEART: 'H',
    CLUB: 'C',
    DIAMOND: 'D',
  } as const;

  const totalAppearedPoints = obs.playedScoreCards.reduce(
    (acc, e) => acc + e.card.points,
    0,
  );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ maxWidth: 520 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 10,
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: 17 }}>计分牌与真五十K花色追踪</h3>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
              已现分牌 {totalAppearedPoints} / 100 分 · 未现 {100 - totalAppearedPoints} 分
            </div>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        {/* 4 Suits × 5/10/K Matrix */}
        <div style={{ display: 'grid', gap: 8, marginBottom: 14 }}>
          {SUITS.map((suit) => {
            const pfx = prefixMap[suit.key];
            const ids = SCORE_RANKS.map((r) => `${pfx}${r}`);
            const allUnseen = ids.every((id) => !entryById.has(id));
            return (
              <div
                key={suit.key}
                className="panel"
                style={{
                  padding: '8px 10px',
                  background: 'var(--bg-canvas)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 88 }}>
                  <span style={{ fontSize: 18, color: suit.color }}>{suit.symbol}</span>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 700 }}>{suit.label}</div>
                    <div
                      style={{
                        fontSize: 10,
                        color: allUnseen
                          ? 'var(--accent-amber-bright)'
                          : 'var(--text-muted)',
                      }}
                    >
                      {allUnseen ? '真50K完整' : '真50K已拆'}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 6, flex: 1, justifyContent: 'flex-end' }}>
                  {SCORE_RANKS.map((rank) => {
                    const id = `${pfx}${rank}`;
                    const entry = entryById.get(id);
                    const stateLabel = !entry
                      ? '未出'
                      : entry.capturedBy !== null
                        ? `${seatMetas[entry.capturedBy].nickname.slice(0, 3)}收`
                        : '在桌';
                    return (
                      <div
                        key={id}
                        style={{
                          minWidth: 62,
                          padding: '4px 6px',
                          borderRadius: 6,
                          border: entry
                            ? '1px solid var(--border-amber)'
                            : '1px solid var(--border-subtle)',
                          background: entry
                            ? 'rgba(226, 180, 98, 0.14)'
                            : 'rgba(255,255,255,0.03)',
                          textAlign: 'center',
                        }}
                      >
                        <div
                          style={{
                            fontSize: 13,
                            fontWeight: 800,
                            color: entry ? suit.color : 'var(--text-secondary)',
                          }}
                        >
                          {suit.symbol}
                          {rank}
                        </div>
                        <div
                          style={{
                            fontSize: 10,
                            color: entry
                              ? 'var(--accent-amber-bright)'
                              : 'var(--text-muted)',
                          }}
                        >
                          {stateLabel}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Per-seat captured point cards */}
        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>
          各家已收得分牌明细
        </div>
        <div style={{ display: 'grid', gap: 6 }}>
          {([0, 1, 2, 3] as SeatIndex[]).map((seat) => {
            const wonCards = obs.playedScoreCards.filter(
              (e) => e.capturedBy === seat,
            );
            return (
              <div
                key={seat}
                className="panel"
                style={{
                  padding: '8px 10px',
                  background: 'var(--bg-canvas)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  <PlayerAvatar seat={seat} isAi={seatMetas[seat].isAi} size={22} />
                  <span style={{ fontSize: 12, fontWeight: 600 }}>
                    {seatMetas[seat].nickname}
                  </span>
                  <span className="pill pill-amber" style={{ padding: '1px 6px', fontSize: 11 }}>
                    {obs.players[seat].capturedPoints} 分
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', justifyContent: 'flex-end', fontSize: 12 }}>
                  {wonCards.length === 0 ? (
                    <span style={{ color: 'var(--text-muted)' }}>暂未收分</span>
                  ) : (
                    wonCards.map((w) => {
                      const sym =
                        w.card.suit === 'SPADE'
                          ? '♠'
                          : w.card.suit === 'HEART'
                            ? '♥'
                            : w.card.suit === 'CLUB'
                              ? '♣'
                              : '♦';
                      const red =
                        w.card.suit === 'HEART' || w.card.suit === 'DIAMOND';
                      return (
                        <span
                          key={w.card.id}
                          style={{
                            padding: '1px 5px',
                            borderRadius: 4,
                            background: 'var(--bg-surface-elevated)',
                            color: red ? '#f87171' : '#f3f4f6',
                            fontWeight: 700,
                          }}
                        >
                          {sym}
                          {w.card.rank}
                        </span>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
