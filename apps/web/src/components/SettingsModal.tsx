import type { AILevel } from '@fifty-k/engine';
import { X } from 'lucide-react';
import { getAiLevelLabel } from '../services/comboLabel.js';
import type { UserSettings } from '../storage/localStore.js';

interface SettingsModalProps {
  settings: UserSettings;
  nickname: string;
  onUpdateSettings: (next: UserSettings) => void;
  onUpdateNickname: (nick: string) => void;
  onClose: () => void;
}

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
          <h3 style={{ margin: 0 }}>游戏与连接设置</h3>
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

          <label
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <span>音效开关（牌桌操作与炸弹音效）</span>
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

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <span>默认手牌排序</span>
            <div style={{ display: 'flex', gap: 6 }}>
              {(['RANK', 'SUIT'] as const).map((mode) => (
                <button
                  key={mode}
                  className={`btn btn-sm ${
                    settings.defaultSort === mode
                      ? 'btn-primary'
                      : 'btn-secondary'
                  }`}
                  onClick={() =>
                    onUpdateSettings({ ...settings, defaultSort: mode })
                  }
                >
                  {mode === 'RANK' ? '按点数' : '按花色'}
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

          <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12, display: 'grid', gap: 8 }}>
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
          </div>
        </div>
      </div>
    </div>
  );
}
