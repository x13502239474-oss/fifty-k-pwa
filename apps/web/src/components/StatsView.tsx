import { useState } from 'react';
import type { ReplayRecord } from '@fifty-k/engine';
import { ArrowLeft, PlayCircle } from 'lucide-react';
import { getAiLevelLabel, getPlaceLabel } from '../services/comboLabel.js';
import {
  computeLocalStats,
  loadLocalMatches,
} from '../storage/localStore.js';
import { ReplayViewer } from './ReplayViewer.js';

interface StatsViewProps {
  onBack: () => void;
}

export function StatsView({ onBack }: StatsViewProps) {
  const matches = loadLocalMatches();
  const stats = computeLocalStats(matches);
  const [selectedReplay, setSelectedReplay] = useState<{
    replay: ReplayRecord;
    viewerSeat: number;
  } | null>(null);

  return (
    <div className="scroll-screen">
      <div className="container-narrow" style={{ display: 'grid', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button className="btn btn-ghost btn-sm" onClick={onBack}>
            <ArrowLeft size={16} />
            返回
          </button>
          <h2 style={{ margin: 0, fontSize: 18 }}>战绩统计与对局回放</h2>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
            gap: 10,
          }}
        >
          <div className="panel">
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              总对局 / 胜率
            </div>
            <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>
              {stats.totalMatches} 局 · {Math.round(stats.winRate * 100)}%
            </div>
          </div>
          <div className="panel">
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              上游 / 末游次数
            </div>
            <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>
              {stats.firstPlaces} / {stats.lastPlaces}
            </div>
          </div>
          <div className="panel">
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              场均抓分
            </div>
            <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>
              {stats.avgCaptured.toFixed(1)} 分
            </div>
          </div>
          <div className="panel">
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              主动宣战（胜率）
            </div>
            <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>
              {stats.declareCount} 次（{Math.round(stats.declareWinRate * 100)}%）
            </div>
          </div>
          <div className="panel">
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              双王同持 / 静默成功
            </div>
            <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>
              {stats.dualJokerCount} / {stats.dualJokerSilentWins}
            </div>
          </div>
        </div>

        <div className="panel" style={{ display: 'grid', gap: 8 }}>
          <div style={{ fontSize: 14, fontWeight: 700 }}>
            按 AI 难度战绩
          </div>
          {([1, 2, 3, 4, 5] as const).map((lvl) => {
            const row = stats.byAiLevel[lvl];
            return (
              <div
                key={lvl}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: 13,
                  color: row ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                <span>{getAiLevelLabel(lvl)}</span>
                <span>
                  {row
                    ? `${row.matches} 局 · 胜 ${row.wins} (${Math.round(
                        row.winRate * 100,
                      )}%)`
                    : '暂无对局'}
                </span>
              </div>
            );
          })}
        </div>

        <div className="panel" style={{ display: 'grid', gap: 8 }}>
          <div style={{ fontSize: 14, fontWeight: 700 }}>
            历史对局记录（点击复盘）
          </div>
          {matches.length === 0 ? (
            <div style={{ fontSize: 13, color: 'var(--text-muted)', padding: '12px 0' }}>
              尚无本地完成对局，先开一局单机对战吧。
            </div>
          ) : (
            matches.map((m) => (
              <button
                key={m.id}
                className="panel"
                style={{
                  textAlign: 'left',
                  padding: '10px 12px',
                  background: 'var(--bg-canvas)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
                onClick={() =>
                  setSelectedReplay({
                    replay: m.replay,
                    viewerSeat: m.viewerSeat,
                  })
                }
              >
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>
                    {getPlaceLabel(m.finishPlace)} ·{' '}
                    {m.modeActual === 'DECLARED_1V3'
                      ? '宣战1打3'
                      : m.modeActual === 'SILENT_DUAL_JOKER_1V3'
                        ? '双王静默'
                        : '正常2打2'}
                    {' · '}
                    {getAiLevelLabel(m.aiLevel)}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    {new Date(m.timestamp).toLocaleString('zh-CN')} · 抓{' '}
                    {m.capturedPoints} 分
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <strong
                    style={{
                      color:
                        m.scoreDelta > 0
                          ? 'var(--accent-emerald)'
                          : m.scoreDelta < 0
                            ? '#f79797'
                            : 'var(--text-secondary)',
                    }}
                  >
                    {m.scoreDelta > 0 ? `+${m.scoreDelta}` : m.scoreDelta}
                  </strong>
                  <PlayCircle size={18} color="var(--accent-amber)" />
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      {selectedReplay && (
        <ReplayViewer
          replay={selectedReplay.replay}
          nicknames={(['你', '林深 (右家)', '苏明 (对家)', '陈默 (左家)'].map(
            (name, idx) =>
              idx === selectedReplay.viewerSeat ? '你' : name,
          ) as [string, string, string, string])}
          onClose={() => setSelectedReplay(null)}
        />
      )}
    </div>
  );
}
