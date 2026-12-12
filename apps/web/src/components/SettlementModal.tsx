import type { PlayerObservation, SeatIndex } from '@fifty-k/engine';
import { Eye, PlayCircle, RotateCw, Home } from 'lucide-react';
import { getPlaceLabel } from '../services/comboLabel.js';
import type { SeatMetaDisplay } from './GameTable.js';
import { PlayingCard } from './PlayingCard.js';

interface SettlementModalProps {
  obs: PlayerObservation;
  seatMetas: [SeatMetaDisplay, SeatMetaDisplay, SeatMetaDisplay, SeatMetaDisplay];
  canStartNextRound: boolean;
  onNextRound: () => void;
  onOpenReplay: () => void;
  onExit: () => void;
}

export function SettlementModal({
  obs,
  seatMetas,
  canStartNextRound,
  onNextRound,
  onOpenReplay,
  onExit,
}: SettlementModalProps) {
  const s = obs.settlement;
  const teams = obs.revealedTeams;
  if (!s || !teams) return null;

  const selfDelta = s.seatScoreDeltas[obs.viewerSeat];
  const modeLabel =
    s.mode === 'DECLARED_1V3'
      ? '主动宣战 · 一打三（净胜分×2）'
      : s.mode === 'SILENT_DUAL_JOKER_1V3'
        ? '双王静默 · 真实一打三（不翻倍）'
        : '正常二打二';

  const teamALabel =
    s.mode === 'NORMAL_2V2' ? '双王阵营' : '单人阵营';
  const teamBLabel =
    s.mode === 'NORMAL_2V2' ? '无王阵营' : '三人阵营';

  return (
    <div className="modal-backdrop">
      <div className="modal-card">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 12,
          }}
        >
          <div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              第 {obs.roundNumber} 局结算 · 真相揭晓
            </div>
            <h2
              style={{
                margin: '4px 0 0',
                fontSize: 22,
                color:
                  selfDelta > 0
                    ? 'var(--accent-emerald)'
                    : selfDelta < 0
                      ? '#f79797'
                      : 'var(--text-primary)',
              }}
            >
              {selfDelta > 0
                ? `本局胜 +${selfDelta} 分`
                : selfDelta < 0
                  ? `本局负 ${selfDelta} 分`
                  : '本局打平 0 分'}
            </h2>
          </div>
          <span className="pill pill-amber">{modeLabel}</span>
        </div>

        {s.surrenderedSeat !== null && s.surrenderedSeat !== undefined && (
          <div
            className="pill pill-crimson"
            style={{
              width: '100%',
              justifyContent: 'center',
              marginBottom: 10,
              padding: '6px 10px',
              fontSize: 12,
            }}
          >
            ⚑ {seatMetas[s.surrenderedSeat].nickname} 选择认输 · 剩余分牌归胜方并上供 20 分结算
          </div>
        )}

        <div
          className="panel"
          style={{
            marginBottom: 14,
            background: 'var(--bg-canvas)',
            display: 'grid',
            gap: 8,
            fontSize: 13,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>
              <Eye size={13} style={{ verticalAlign: -2, marginRight: 4 }} />
              {teamALabel}（{s.teamA.map((idx) => seatMetas[idx].nickname).join('、')}）
            </span>
            <strong>
              抓 {s.teamARaw} → 上供后 {s.teamAAfterTribute}
            </strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>
              {teamBLabel}（{s.teamB.map((idx) => seatMetas[idx].nickname).join('、')}）
            </span>
            <strong>
              抓 {s.teamBRaw} → 上供后 {s.teamBAfterTribute}
            </strong>
          </div>
          <div
            style={{
              borderTop: '1px solid var(--border-subtle)',
              paddingTop: 8,
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: 12,
              color: 'var(--text-secondary)',
            }}
          >
            <span>
              {s.surrenderedSeat !== null && s.surrenderedSeat !== undefined
                ? '认输提前终局 · 上供：'
                : `末游余分作废：${s.discardedPoints} 分 · 上供：`}
              {s.tributePoints === 0
                ? '打平 0 分'
                : s.tributeWinner === 'TEAM_A'
                  ? `${teamALabel} +20`
                  : `${teamBLabel} +20`}
            </span>
            <span>倍率 ×{s.multiplier}</span>
          </div>
        </div>

        <div style={{ display: 'grid', gap: 8, marginBottom: 16 }}>
          {s.finishOrder.map((seat, idx) => {
            const seatIdx = seat as SeatIndex;
            const delta = s.seatScoreDeltas[seatIdx];
            const isTeamA = s.teamA.includes(seatIdx);
            const isBJ = teams.bigJokerHolder === seatIdx;
            const isSJ = teams.smallJokerHolder === seatIdx;
            const remCards = obs.finalRemainingHands?.[seatIdx] ?? [];
            const remPts = remCards.reduce((acc, c) => acc + c.points, 0);

            return (
              <div
                key={seatIdx}
                className="panel"
                style={{
                  padding: '10px 12px',
                  display: 'grid',
                  gap: 8,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span
                      className={`pill ${
                        idx === 0 ? 'pill-amber' : idx === 3 ? 'pill-crimson' : ''
                      }`}
                    >
                      {getPlaceLabel(idx + 1)}
                    </span>
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 600 }}>
                        {seatMetas[seatIdx].nickname}
                        {seatIdx === obs.viewerSeat ? '（你）' : ''}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                        {isTeamA ? teamALabel : teamBLabel}
                        {isBJ ? ' · 持大王' : ''}
                        {isSJ ? ' · 持小王' : ''}
                        {s.declaredSeat === seatIdx ? ' · 主动宣战' : ''}
                      </div>
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div
                      style={{
                        fontWeight: 700,
                        color:
                          delta > 0
                            ? 'var(--accent-emerald)'
                            : delta < 0
                              ? '#f79797'
                              : 'var(--text-secondary)',
                      }}
                    >
                      {delta > 0 ? `+${delta}` : delta}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      抓 {s.capturedBySeat[seatIdx]} 分
                    </div>
                  </div>
                </div>

                {remCards.length > 0 && (
                  <div
                    style={{
                      borderTop: '1px dashed var(--border-subtle)',
                      paddingTop: 6,
                      display: 'grid',
                      gap: 5,
                    }}
                  >
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                      {idx === 3 ? '末游剩余手牌' : '未出剩余手牌'}（{remCards.length} 张
                      {remPts > 0 ? ` · 含 ${remPts} 分未出` : ''}）
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3 }}>
                      {remCards.map((c) => (
                        <PlayingCard key={c.id} card={c} size="mini" />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            className="btn btn-secondary"
            style={{ flex: 1 }}
            onClick={onOpenReplay}
          >
            <PlayCircle size={16} />
            复盘回放
          </button>
          <button
            className="btn btn-ghost"
            style={{ flex: 1 }}
            onClick={onExit}
          >
            <Home size={16} />
            返回大厅
          </button>
          {canStartNextRound && (
            <button
              className="btn btn-primary"
              style={{ flex: '1 1 100%' }}
              onClick={onNextRound}
            >
              <RotateCw size={16} />
              继续下一局（上游 {seatMetas[s.finishOrder[0]].nickname} 发牌）
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
