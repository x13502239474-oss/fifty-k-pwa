import { useEffect, useMemo, useState } from 'react';
import type { Card, PlayEvent, ReplayRecord, SeatIndex } from '@fifty-k/engine';
import { ChevronLeft, ChevronRight, Pause, Play, X } from 'lucide-react';
import { formatComboName, getPlaceLabel } from '../services/comboLabel.js';
import { PlayingCard } from './PlayingCard.js';

interface ReplayViewerProps {
  replay: ReplayRecord;
  nicknames?: [string, string, string, string];
  onClose: () => void;
}

export function ReplayViewer({
  replay,
  nicknames = ['座位 1', '座位 2', '座位 3', '座位 4'],
  onClose,
}: ReplayViewerProps) {
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);

  const maxStep = replay.events.length;

  useEffect(() => {
    if (!playing) return;
    if (step >= maxStep) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(() => {
      setStep((s) => Math.min(maxStep, s + 1));
    }, 900);
    return () => clearTimeout(timer);
  }, [playing, step, maxStep]);

  const snapshot = useMemo(() => {
    const hands = replay.initialHands.map((h) => [...h]) as [
      Card[],
      Card[],
      Card[],
      Card[],
    ];
    const points = [0, 0, 0, 0];
    let lastEvent: PlayEvent | null = null;
    let tablePoints = 0;

    for (let i = 0; i < step; i++) {
      const ev = replay.events[i];
      lastEvent = ev;
      if (ev.type === 'PLAY') {
        const ids = new Set(ev.combo.cards.map((c) => c.id));
        hands[ev.seat] = hands[ev.seat].filter((c) => !ids.has(c.id));
        for (const c of ev.combo.cards) tablePoints += c.points;
      } else if (ev.type === 'TRICK_END') {
        points[ev.winner] += ev.pointsWon;
        tablePoints = 0;
      }
    }

    return { hands, points, lastEvent, tablePoints };
  }, [replay, step]);

  const describeEvent = (ev: PlayEvent | null): string => {
    if (!ev) return '发牌完成（上帝视角：已展示四家初始手牌与真实阵营）';
    switch (ev.type) {
      case 'ROUND_START':
        return `发牌起始：${nicknames[ev.dealStarter]}，黑桃3首出：${nicknames[ev.firstLeader]}`;
      case 'DECLARE':
        return `${nicknames[ev.seat]} ${ev.declared ? '主动宣战一打三！' : '选择不宣'}`;
      case 'PLAY':
        return `${nicknames[ev.seat]} 出牌：${formatComboName(ev.combo)}（余 ${ev.remainingCount} 张）`;
      case 'PASS':
        return `${nicknames[ev.seat]} 不要`;
      case 'TRICK_END':
        return `${nicknames[ev.winner]} 收分 +${ev.pointsWon}${ev.windPassed ? '（顺位接风）' : ''} → 下轮领出：${nicknames[ev.nextLeader]}`;
      case 'PLAYER_FINISH':
        return `${nicknames[ev.seat]} 出完手牌，获得${getPlaceLabel(ev.place)}`;
      case 'SURRENDER':
        return `${nicknames[ev.seat]} 选择认输，本局提前结束`;
      case 'ROUND_END':
        return `本局结束 · 净胜分 ${ev.settlement.finalNetDiffA}`;
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-card" style={{ maxWidth: 720 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 12,
          }}
        >
          <div>
            <div style={{ fontSize: 12, color: 'var(--accent-amber)' }}>
              对局复盘（全明牌回放）
            </div>
            <h3 style={{ margin: '2px 0 0' }}>
              第 {replay.roundNumber} 局 ·{' '}
              {replay.trueTeamInfo.mode === 'DECLARED_1V3'
                ? '主动宣战 1打3'
                : replay.trueTeamInfo.mode === 'SILENT_DUAL_JOKER_1V3'
                  ? '双王静默 1打3'
                  : '正常 2打2'}
            </h3>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div
          className="panel"
          style={{
            background: 'var(--bg-canvas)',
            marginBottom: 12,
            fontSize: 13,
          }}
        >
          <div style={{ fontWeight: 600, marginBottom: 4 }}>
            步骤 {step} / {maxStep} · 桌面分 {snapshot.tablePoints}
          </div>
          <div style={{ color: 'var(--accent-amber-bright)' }}>
            {describeEvent(snapshot.lastEvent)}
          </div>
          {snapshot.lastEvent?.type === 'PLAY' && (
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 8 }}>
              {snapshot.lastEvent.combo.cards.map((c) => (
                <PlayingCard key={c.id} card={c} size="small" />
              ))}
            </div>
          )}
        </div>

        <div style={{ display: 'grid', gap: 8, marginBottom: 14 }}>
          {([0, 1, 2, 3] as SeatIndex[]).map((s) => {
            const isA = replay.trueTeamInfo.teamA.includes(s);
            return (
              <div key={s} className="panel" style={{ padding: 10 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 12,
                    marginBottom: 6,
                  }}
                >
                  <span>
                    <strong>{nicknames[s]}</strong> ·{' '}
                    <span className={isA ? 'pill pill-amber' : 'pill'} style={{ padding: '1px 6px', fontSize: 10 }}>
                      {isA ? 'A方' : 'B方'}
                    </span>
                    {replay.trueTeamInfo.bigJokerHolder === s ? ' [大王]' : ''}
                    {replay.trueTeamInfo.smallJokerHolder === s ? ' [小王]' : ''}
                  </span>
                  <span>
                    {snapshot.points[s]} 分 · 余 {snapshot.hands[s].length} 张
                  </span>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3 }}>
                  {snapshot.hands[s].map((c) => (
                    <PlayingCard key={c.id} card={c} size="mini" />
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            className="btn btn-secondary btn-sm"
            disabled={step <= 0}
            onClick={() => {
              setPlaying(false);
              setStep((s) => Math.max(0, s - 1));
            }}
          >
            <ChevronLeft size={16} />
          </button>
          <button
            className="btn btn-primary btn-sm"
            onClick={() => setPlaying((p) => !p)}
          >
            {playing ? <Pause size={16} /> : <Play size={16} />}
            {playing ? '暂停' : '自动播放'}
          </button>
          <button
            className="btn btn-secondary btn-sm"
            disabled={step >= maxStep}
            onClick={() => {
              setPlaying(false);
              setStep((s) => Math.min(maxStep, s + 1));
            }}
          >
            <ChevronRight size={16} />
          </button>
          <input
            type="range"
            min={0}
            max={maxStep}
            value={step}
            onChange={(e) => {
              setPlaying(false);
              setStep(Number(e.target.value));
            }}
            style={{ flex: 1 }}
          />
        </div>
      </div>
    </div>
  );
}
