import { formatCardLabel, type PlayEvent, type PlayerObservation } from '@fifty-k/engine';
import { X } from 'lucide-react';
import { formatComboName, getPlaceLabel } from '../services/comboLabel.js';
import type { SeatMetaDisplay } from './GameTable.js';
import { PlayerAvatar } from './PlayerAvatar.js';

interface RoundHistoryDrawerProps {
  obs: PlayerObservation;
  seatMetas: [SeatMetaDisplay, SeatMetaDisplay, SeatMetaDisplay, SeatMetaDisplay];
  onClose: () => void;
}

interface TrickGroup {
  trickNumber: number;
  events: PlayEvent[];
}

export function RoundHistoryDrawer({
  obs,
  seatMetas,
  onClose,
}: RoundHistoryDrawerProps) {
  const groups: TrickGroup[] = [];
  let cur: TrickGroup = { trickNumber: 1, events: [] };

  for (const ev of obs.eventLog) {
    if (ev.type === 'ROUND_START' || ev.type === 'ROUND_END') continue;
    cur.events.push(ev);
    if (ev.type === 'TRICK_END') {
      groups.push(cur);
      cur = { trickNumber: cur.trickNumber + 1, events: [] };
    }
  }
  if (cur.events.length > 0) {
    groups.push(cur);
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ maxWidth: 540 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 12,
          }}
        >
          <h3 style={{ margin: 0, fontSize: 17 }}>本局逐轮出牌记录</h3>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        {groups.length === 0 ? (
          <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>
            尚未产生出牌记录。
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 10 }}>
            {[...groups].reverse().map((grp) => (
              <div
                key={grp.trickNumber}
                className="panel"
                style={{ background: 'var(--bg-canvas)', padding: '10px 12px' }}
              >
                <div
                  style={{
                    fontSize: 12,
                    fontWeight: 700,
                    color: 'var(--accent-amber)',
                    marginBottom: 6,
                  }}
                >
                  第 {grp.trickNumber} 轮
                </div>
                <div style={{ display: 'grid', gap: 6 }}>
                  {grp.events.map((ev) => {
                    if (ev.type === 'DECLARE') {
                      return (
                        <div
                          key={ev.seq}
                          style={{ fontSize: 12, color: 'var(--text-secondary)' }}
                        >
                          {seatMetas[ev.seat].nickname}：
                          {ev.declared ? '主动宣战 1打3' : '不宣'}
                        </div>
                      );
                    }
                    if (ev.type === 'PLAY') {
                      return (
                        <div
                          key={ev.seq}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            fontSize: 12,
                          }}
                        >
                          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <PlayerAvatar
                              seat={ev.seat}
                              isAi={seatMetas[ev.seat].isAi}
                              size={18}
                            />
                            <strong>{seatMetas[ev.seat].nickname}</strong>
                          </span>
                          <span style={{ textAlign: 'right' }}>
                            <span style={{ color: 'var(--accent-amber-bright)', marginRight: 6 }}>
                              {formatComboName(ev.combo)}
                            </span>
                            {ev.combo.cards.map((c) => formatCardLabel(c)).join(' ')}
                          </span>
                        </div>
                      );
                    }
                    if (ev.type === 'PASS') {
                      return (
                        <div
                          key={ev.seq}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            fontSize: 12,
                            color: 'var(--text-muted)',
                          }}
                        >
                          <span>{seatMetas[ev.seat].nickname}</span>
                          <span>不要</span>
                        </div>
                      );
                    }
                    if (ev.type === 'PLAYER_FINISH') {
                      return (
                        <div
                          key={ev.seq}
                          style={{ fontSize: 12, color: 'var(--accent-emerald)', fontWeight: 600 }}
                        >
                          ★ {seatMetas[ev.seat].nickname} 出完牌（{getPlaceLabel(ev.place)}）
                        </div>
                      );
                    }
                    if (ev.type === 'SURRENDER') {
                      return (
                        <div
                          key={ev.seq}
                          style={{ fontSize: 12, color: '#f79797', fontWeight: 600 }}
                        >
                          ⚑ {seatMetas[ev.seat].nickname} 选择认输，本局提前结束
                        </div>
                      );
                    }
                    if (ev.type === 'TRICK_END') {
                      return (
                        <div
                          key={ev.seq}
                          style={{
                            fontSize: 12,
                            borderTop: '1px dashed var(--border-subtle)',
                            paddingTop: 5,
                            color: 'var(--accent-amber)',
                            fontWeight: 600,
                          }}
                        >
                          本轮收分：{seatMetas[ev.winner].nickname} +{ev.pointsWon} 分
                          {ev.windPassed
                            ? `（顺位接风 → ${seatMetas[ev.nextLeader].nickname}）`
                            : ''}
                        </div>
                      );
                    }
                    return null;
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
