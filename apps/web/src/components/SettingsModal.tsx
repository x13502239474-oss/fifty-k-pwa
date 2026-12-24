import type { AILevel } from '@fifty-k/engine';
import { SkipForward, X } from 'lucide-react';
import {
  BGM_CATALOG,
  SoundEngine,
  type BgmTrack,
} from '../audio/SoundEngine.js';
import { getAiLevelLabel } from '../services/comboLabel.js';
import type {
  HandSortPreset,
  LandscapeMode,
  TabletopTheme,
  UserSettings,
} from '../storage/localStore.js';

interface SettingsModalProps {
  settings: UserSettings;
  nickname: string;
  onUpdateSettings: (next: UserSettings) => void;
  onUpdateNickname: (nick: string) => void;
  onClose: () => void;
}

const THEMES: Array<{ key: TabletopTheme; label: string }> = [
  { key: 'starry', label: '深空星河' },
  { key: 'emerald', label: '经典翡翠' },
  { key: 'ocean', label: '深海极光' },
  { key: 'sunset', label: '琥珀黄昏' },
  { key: 'walnut', label: '暗雅胡桃' },
];

const SORT_PRESETS: Array<{ key: HandSortPreset; label: string }> = [
  { key: 'RANK_DESC', label: '大→小' },
  { key: 'RANK_ASC', label: '小→大' },
  { key: 'SUIT_DESC', label: '按花色' },
  { key: 'COMBO_GROUP', label: '牌型归拢' },
];

const LANDSCAPE_OPTIONS: Array<{ key: LandscapeMode; label: string }> = [
  { key: 'auto', label: '自动跟随' },
  { key: 'landscape', label: '横屏模式' },
  { key: 'portrait', label: '保持竖屏' },
];

export function SettingsModal({
  settings,
  nickname,
  onUpdateSettings,
  onUpdateNickname,
  onClose,
}: SettingsModalProps) {
  return (
    <div className="modal-backdrop">
      <div className="modal-card">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 14,
          }}
        >
          <h3 style={{ margin: 0 }}>游戏、主题与音效设置</h3>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div style={{ display: 'grid', gap: 14, fontSize: 13 }}>
          <div>
            <div style={{ marginBottom: 6, color: 'var(--text-secondary)' }}>
              玩家昵称
            </div>
            <input
              className="input-field"
              value={nickname}
              maxLength={16}
              onChange={(e) => onUpdateNickname(e.target.value)}
            />
          </div>

          <div>
            <div style={{ marginBottom: 6, color: 'var(--text-secondary)' }}>
              牌桌背景主题
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {THEMES.map((t) => (
                <button
                  key={t.key}
                  className={`btn btn-sm ${
                    settings.theme === t.key ? 'btn-primary' : 'btn-secondary'
                  }`}
                  onClick={() =>
                    onUpdateSettings({ ...settings, theme: t.key })
                  }
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div style={{ marginBottom: 6, color: 'var(--text-secondary)' }}>
              默认单机 AI 难度
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {([1, 2, 3, 4, 5] as AILevel[]).map((lvl) => (
                <button
                  key={lvl}
                  className={`btn btn-sm ${
                    settings.aiLevel === lvl ? 'btn-primary' : 'btn-secondary'
                  }`}
                  onClick={() =>
                    onUpdateSettings({ ...settings, aiLevel: lvl })
                  }
                >
                  {getAiLevelLabel(lvl)}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div style={{ marginBottom: 6, color: 'var(--text-secondary)' }}>
              AI 出牌节奏
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              {(
                [
                  [700, '较快 (0.7s)'],
                  [1200, '标准 (1.2s)'],
                  [1600, '舒缓 (1.6s)'],
                ] as const
              ).map(([ms, label]) => (
                <button
                  key={ms}
                  className={`btn btn-sm ${
                    settings.aiPaceMs === ms ? 'btn-primary' : 'btn-secondary'
                  }`}
                  style={{ flex: 1 }}
                  onClick={() =>
                    onUpdateSettings({ ...settings, aiPaceMs: ms })
                  }
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div
            style={{
              borderTop: '1px solid var(--border-subtle)',
              paddingTop: 12,
              display: 'grid',
              gap: 10,
            }}
          >
            <label
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span>真实扑克牌音效</span>
              <input
                type="checkbox"
                checked={settings.soundEnabled}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    soundEnabled: e.target.checked,
                  })
                }
              />
            </label>

            <label
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span>中文出牌语音播报（大你 / 管上 / 王炸）</span>
              <input
                type="checkbox"
                checked={settings.voiceEnabled}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    voiceEnabled: e.target.checked,
                  })
                }
              />
            </label>

            <label
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span>牌桌背景音乐（BGM）</span>
              <input
                type="checkbox"
                checked={settings.bgmEnabled}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    bgmEnabled: e.target.checked,
                  })
                }
              />
            </label>

            {settings.bgmEnabled && (
              <>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    className={`btn btn-sm ${
                      settings.bgmTrack === 'playlist'
                        ? 'btn-primary'
                        : 'btn-secondary'
                    }`}
                    style={{ flex: '1 1 65%' }}
                    onClick={() =>
                      onUpdateSettings({ ...settings, bgmTrack: 'playlist' })
                    }
                  >
                    全部轮播（6 首曲目自动切换）
                  </button>
                  <button
                    className="btn btn-secondary btn-sm"
                    style={{ flex: '1 1 28%' }}
                    onClick={() => {
                      const nextId = SoundEngine.nextTrack();
                      onUpdateSettings({
                        ...settings,
                        bgmEnabled: true,
                        bgmTrack:
                          settings.bgmTrack === 'playlist' ? 'playlist' : nextId,
                      });
                    }}
                  >
                    <SkipForward size={14} />
                    切下一首
                  </button>
                  {BGM_CATALOG.map((track) => (
                    <button
                      key={track.id}
                      className={`btn btn-sm ${
                        settings.bgmTrack === track.id
                          ? 'btn-primary'
                          : 'btn-secondary'
                      }`}
                      style={{ flex: '1 1 46%' }}
                      onClick={() =>
                        onUpdateSettings({ ...settings, bgmTrack: track.id })
                      }
                    >
                      {track.label} · {track.mood}
                    </button>
                  ))}
                </div>
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    fontSize: 12,
                    color: 'var(--text-secondary)',
                  }}
                >
                  <span>音乐音量</span>
                  <input
                    type="range"
                    min={0}
                    max={0.8}
                    step={0.05}
                    value={settings.bgmVolume}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        bgmVolume: Number(e.target.value),
                      })
                    }
                    style={{ flex: 1 }}
                  />
                </label>
              </>
            )}

            <label
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span>牌型提示横幅与动画</span>
              <input
                type="checkbox"
                checked={settings.animationsEnabled}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    animationsEnabled: e.target.checked,
                  })
                }
              />
            </label>
          </div>

          <div>
            <div style={{ marginBottom: 6, color: 'var(--text-secondary)' }}>
              默认理牌顺序（对局内可随时手动插牌调整）
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {SORT_PRESETS.map((p) => (
                <button
                  key={p.key}
                  className={`btn btn-sm ${
                    settings.defaultSort === p.key
                      ? 'btn-primary'
                      : 'btn-secondary'
                  }`}
                  onClick={() =>
                    onUpdateSettings({ ...settings, defaultSort: p.key })
                  }
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div style={{ marginBottom: 6, color: 'var(--text-secondary)' }}>
              手机屏幕方向（支持旋转锁定时强制横屏）
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {LANDSCAPE_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  className={`btn btn-sm ${
                    settings.landscapeMode === opt.key
                      ? 'btn-primary'
                      : 'btn-secondary'
                  }`}
                  onClick={() =>
                    onUpdateSettings({ ...settings, landscapeMode: opt.key })
                  }
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12 }}>
            <div style={{ marginBottom: 6, color: 'var(--text-secondary)' }}>
              在线联机后端服务器 URL（部署在 GitHub Pages 时填写自定义后端）
            </div>
            <input
              className="input-field"
              placeholder="例如 https://your-50k-server.onrender.com（留空则连接同源后端）"
              value={settings.serverUrl}
              onChange={(e) =>
                onUpdateSettings({ ...settings, serverUrl: e.target.value })
              }
            />
          </div>

          <div
            style={{
              borderTop: '1px solid var(--border-subtle)',
              paddingTop: 12,
              display: 'grid',
              gap: 8,
            }}
          >
            <div style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>
              单机可配置细则（RuleConfig）
            </div>
            <label
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span>允许用 2 作为三带一 / 连三的单张翅膀</span>
              <input
                type="checkbox"
                checked={settings.ruleConfig.allowTwoInKicker}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    ruleConfig: {
                      ...settings.ruleConfig,
                      allowTwoInKicker: e.target.checked,
                    },
                  })
                }
              />
            </label>
            <label
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span>三游出完立即终局（默认开启）</span>
              <input
                type="checkbox"
                checked={settings.ruleConfig.endImmediatelyOnThirdFinish}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    ruleConfig: {
                      ...settings.ruleConfig,
                      endImmediatelyOnThirdFinish: e.target.checked,
                    },
                  })
                }
              />
            </label>
            <label
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span>三张最后一手可不带牌单走（默认开启）</span>
              <input
                type="checkbox"
                checked={settings.ruleConfig.allowBareTripleOnLastPlay}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    ruleConfig: {
                      ...settings.ruleConfig,
                      allowBareTripleOnLastPlay: e.target.checked,
                    },
                  })
                }
              />
            </label>
            <label
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span>Q大不打牌（无K/A/2/大小王且无炸弹可和牌重发）</span>
              <input
                type="checkbox"
                checked={settings.ruleConfig.allowQueenHighRedeal}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    ruleConfig: {
                      ...settings.ruleConfig,
                      allowQueenHighRedeal: e.target.checked,
                    },
                  })
                }
              />
            </label>
            <label
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span>允许四带二（普通牌型，无炸弹效果）</span>
              <input
                type="checkbox"
                checked={settings.ruleConfig.allowFourPlusTwo}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    ruleConfig: {
                      ...settings.ruleConfig,
                      allowFourPlusTwo: e.target.checked,
                    },
                  })
                }
              />
            </label>
            <label
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span>四个3先走三个3，剩一张3视为炸弹</span>
              <input
                type="checkbox"
                checked={settings.ruleConfig.allowSplitFourThreesBomb}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    ruleConfig: {
                      ...settings.ruleConfig,
                      allowSplitFourThreesBomb: e.target.checked,
                    },
                  })
                }
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}
