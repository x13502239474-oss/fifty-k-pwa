import { useEffect, useState } from 'react';
import type { AILevel } from '@fifty-k/engine';
import {
  BarChart3,
  BookOpen,
  Music,
  Palette,
  Play,
  PlusSquare,
  Settings,
  SkipForward,
  Users,
  VolumeX,
} from 'lucide-react';
import { SoundEngine, type BgmTrack } from '../audio/SoundEngine.js';
import { getAiLevelLabel } from '../services/comboLabel.js';
import type { TabletopTheme } from '../storage/localStore.js';

interface HomeScreenProps {
  aiLevel: AILevel;
  nickname: string;
  theme: TabletopTheme;
  bgmEnabled: boolean;
  bgmTrack: BgmTrack;
  onChangeAiLevel: (lvl: AILevel) => void;
  onCycleTheme: () => void;
  onToggleBgm: () => void;
  onNextBgm: () => void;
  onStartOffline: () => void;
  onCreateOnlineRoom: (preset: '4H' | '2H_2AI' | '3H_1AI') => void;
  onJoinOnlineRoom: (code: string) => void;
  onOpenStats: () => void;
  onOpenRules: () => void;
  onOpenSettings: () => void;
}

const THEME_LABELS: Record<TabletopTheme, string> = {
  starry: '星空',
  emerald: '翡翠',
  ocean: '深海',
  sunset: '黄昏',
  walnut: '胡桃',
};

export function HomeScreen({
  aiLevel,
  nickname,
  theme,
  bgmEnabled,
  bgmTrack,
  onChangeAiLevel,
  onCycleTheme,
  onToggleBgm,
  onNextBgm,
  onStartOffline,
  onCreateOnlineRoom,
  onJoinOnlineRoom,
  onOpenStats,
  onOpenRules,
  onOpenSettings,
}: HomeScreenProps) {
  const [joinCode, setJoinCode] = useState('');
  const [activeTrackMeta, setActiveTrackMeta] = useState(() =>
    SoundEngine.getActiveTrackMeta(),
  );

  useEffect(() => {
    setActiveTrackMeta(SoundEngine.getActiveTrackMeta());
    return SoundEngine.subscribeBgmChange(() => {
      setActiveTrackMeta(SoundEngine.getActiveTrackMeta());
    });
  }, [bgmEnabled, bgmTrack]);

  return (
    <div className="scroll-screen" style={{ position: 'relative', zIndex: 2 }}>
      <div
        className="container-narrow"
        style={{
          display: 'grid',
          gap: 16,
          paddingTop: 12,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: 12,
                background: 'var(--bg-surface-elevated)',
                border: '1px solid var(--border-amber)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 800,
                fontSize: 15,
                color: 'var(--accent-amber-bright)',
                letterSpacing: 0.5,
              }}
            >
              50K
            </div>
            <div>
              <h1 style={{ margin: 0, fontSize: 22, letterSpacing: 1 }}>
                五十K
              </h1>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                隐藏身份 · 心理博弈 · {nickname}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <button
              className="btn btn-ghost btn-sm"
              onClick={onToggleBgm}
              title={bgmEnabled ? '静音背景音乐' : '开启背景音乐'}
            >
              {bgmEnabled ? <Music size={16} /> : <VolumeX size={16} />}
            </button>
            <button
              className="btn btn-ghost btn-sm"
              onClick={onNextBgm}
              title={`切换下一首背景音乐（当前：${activeTrackMeta.label}）`}
            >
              <SkipForward size={15} />
              <span style={{ fontSize: 11 }}>{activeTrackMeta.label}</span>
            </button>
            <button
              className="btn btn-ghost btn-sm"
              onClick={onCycleTheme}
              title="切换桌面主题"
            >
              <Palette size={16} />
              <span style={{ fontSize: 11 }}>{THEME_LABELS[theme]}</span>
            </button>
            <button
              className="btn btn-ghost btn-sm"
              onClick={onOpenRules}
              title="游戏规则"
            >
              <BookOpen size={16} />
            </button>
            <button
              className="btn btn-ghost btn-sm"
              onClick={onOpenSettings}
              title="设置"
            >
              <Settings size={16} />
            </button>
          </div>
        </div>

        {/* Primary Single-Player Card */}
        <section
          className="panel"
          style={{
            borderColor: 'var(--border-amber)',
            background:
              'linear-gradient(180deg, rgba(35,43,55,0.88), rgba(18,24,36,0.92))',
            backdropFilter: 'blur(10px)',
            display: 'grid',
            gap: 14,
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <div>
              <div style={{ fontSize: 16, fontWeight: 700 }}>
                单机对战（1 真人 + 3 AI）
              </div>
              <div
                style={{
                  fontSize: 12,
                  color: 'var(--text-secondary)',
                  marginTop: 2,
                }}
              >
                离线可玩 · 完整双王静默与主动宣战博弈
              </div>
            </div>
            <span className="pill pill-amber">离线可用</span>
          </div>

          <div>
            <div
              style={{
                fontSize: 12,
                color: 'var(--text-secondary)',
                marginBottom: 8,
              }}
            >
              选择 AI 对手难度：{getAiLevelLabel(aiLevel)}
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {([1, 2, 3, 4, 5] as AILevel[]).map((lvl) => (
                <button
                  key={lvl}
                  className={`btn btn-sm ${
                    aiLevel === lvl ? 'btn-primary' : 'btn-secondary'
                  }`}
                  style={{ flex: 1, minWidth: 58 }}
                  onClick={() => onChangeAiLevel(lvl)}
                >
                  Lv.{lvl}
                </button>
              ))}
            </div>
          </div>

          <button className="btn btn-primary" onClick={onStartOffline}>
            <Play size={17} />
            开始游戏
          </button>
        </section>

        {/* Online & Mixed Multiplayer Section */}
        <section
          className="panel"
          style={{ display: 'grid', gap: 12, backdropFilter: 'blur(8px)' }}
        >
          <div style={{ fontSize: 15, fontWeight: 700 }}>
            联机房间（支持微信链接邀请）
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              className="btn btn-secondary"
              style={{ flex: 1, minWidth: 140 }}
              onClick={() => onCreateOnlineRoom('4H')}
            >
              <PlusSquare size={16} />
              四人在线建房
            </button>
            <button
              className="btn btn-secondary"
              style={{
                flex: 1,
                minWidth: 140,
                whiteSpace: 'nowrap',
                fontSize: 13,
              }}
              onClick={() => onCreateOnlineRoom('2H_2AI')}
            >
              <Users size={16} />
              混合 · 2人+2AI
            </button>
            <button
              className="btn btn-secondary"
              style={{ flex: '1 1 100%', whiteSpace: 'nowrap', fontSize: 13 }}
              onClick={() => onCreateOnlineRoom('3H_1AI')}
            >
              <Users size={16} />
              混合对战（3人+1AI）
            </button>
          </div>

          <div
            style={{
              display: 'flex',
              gap: 8,
              borderTop: '1px solid var(--border-subtle)',
              paddingTop: 12,
            }}
          >
            <input
              className="input-field"
              placeholder="输入 6 位房间号"
              maxLength={8}
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              style={{
                fontFamily: joinCode ? 'var(--font-mono)' : 'inherit',
                letterSpacing: joinCode ? 2 : 0,
              }}
            />
            <button
              className="btn btn-primary"
              style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
              disabled={joinCode.trim().length < 4}
              onClick={() => onJoinOnlineRoom(joinCode.trim().toUpperCase())}
            >
              加入房间
            </button>
          </div>
        </section>

        <div style={{ display: 'flex', gap: 10 }}>
          <button
            className="btn btn-secondary"
            style={{ flex: 1 }}
            onClick={onOpenStats}
          >
            <BarChart3 size={16} />
            战绩与回放
          </button>
          <button
            className="btn btn-secondary"
            style={{ flex: 1 }}
            onClick={onOpenRules}
          >
            <BookOpen size={16} />
            完整规则
          </button>
        </div>
      </div>
    </div>
  );
}
