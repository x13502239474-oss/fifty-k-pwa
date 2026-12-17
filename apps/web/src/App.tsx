import { useEffect, useState } from 'react';
import type { AILevel } from '@fifty-k/engine';
import {
  BGM_CATALOG,
  SoundEngine,
  type BgmTrack,
} from './audio/SoundEngine.js';
import { HomeScreen } from './components/HomeScreen.js';
import { RulesModal } from './components/RulesModal.js';
import { SettingsModal } from './components/SettingsModal.js';
import { StatsView } from './components/StatsView.js';
import { OfflineGamePage } from './pages/OfflineGamePage.js';
import {
  OnlineGamePage,
  type OnlineEntryIntent,
} from './pages/OnlineGamePage.js';
import {
  loadProfile,
  loadSettings,
  saveProfile,
  saveSettings,
  type HandSortPreset,
  type TabletopTheme,
  type UserSettings,
} from './storage/localStore.js';

type RouteView =
  | { name: 'HOME' }
  | { name: 'OFFLINE' }
  | { name: 'ONLINE'; intent: OnlineEntryIntent }
  | { name: 'STATS' };

const THEME_CYCLE: TabletopTheme[] = [
  'starry',
  'emerald',
  'ocean',
  'sunset',
  'walnut',
];

const THEME_NAMES: Record<TabletopTheme, string> = {
  starry: '深空星河',
  emerald: '经典翡翠',
  ocean: '深海极光',
  sunset: '琥珀黄昏',
  walnut: '暗雅胡桃',
};

function detectInitialRoomCode(): string | null {
  const params = new URLSearchParams(window.location.search);
  const queryCode = params.get('room');
  if (queryCode && queryCode.trim().length >= 4) {
    return queryCode.trim().toUpperCase();
  }
  const pathMatch = window.location.pathname.match(/\/room\/([A-Za-z0-9]+)/);
  if (pathMatch) {
    return pathMatch[1].toUpperCase();
  }
  return null;
}

export function App() {
  const [settings, setSettings] = useState<UserSettings>(() => {
    const raw = loadSettings();
    const forceMute =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('mute') === '1';
    const s = forceMute
      ? {
          ...raw,
          soundEnabled: false,
          voiceEnabled: false,
          bgmEnabled: false,
        }
      : raw;
    SoundEngine.setEnabled(s.soundEnabled);
    SoundEngine.setVoiceEnabled(s.voiceEnabled);
    SoundEngine.setBgmConfig({
      enabled: s.bgmEnabled,
      track: s.bgmTrack,
      volume: s.bgmVolume,
    });
    return s;
  });
  const [nickname, setNickname] = useState(
    () => loadProfile().nickname || '牌友',
  );
  const [view, setView] = useState<RouteView>(() => {
    const code = detectInitialRoomCode();
    return code
      ? { name: 'ONLINE', intent: { mode: 'JOIN', roomCode: code } }
      : { name: 'HOME' };
  });

  const [showRules, setShowRules] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 390,
    h: typeof window !== 'undefined' ? window.innerHeight : 844,
  }));

  useEffect(() => {
    const syncViewport = () =>
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', syncViewport);
    window.addEventListener('orientationchange', syncViewport);
    return () => {
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('orientationchange', syncViewport);
    };
  }, []);

  const inMatch = view.name === 'OFFLINE' || view.name === 'ONLINE';
  const isPhysicalLandscape = viewport.w > viewport.h;
  const isMobileLike = Math.min(viewport.w, viewport.h) <= 560;
  const isForcedLandscape =
    inMatch && settings.landscapeMode === 'landscape' && !isPhysicalLandscape;
  const isMobileLandscape =
    inMatch &&
    (isForcedLandscape ||
      (isPhysicalLandscape &&
        isMobileLike &&
        settings.landscapeMode !== 'portrait'));

  const triggerToast = (msg: string) => {
    setToast(msg);
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  // Prevent accidental browser-back exit while in an active match
  useEffect(() => {
    const inMatch = view.name === 'OFFLINE' || view.name === 'ONLINE';
    if (!inMatch) return;
    window.history.pushState({ matchGuard: true }, '');
    const onPopState = () => {
      const leave = window.confirm('确定要退出当前对局并返回大厅吗？');
      if (leave) {
        setView({ name: 'HOME' });
      } else {
        window.history.pushState({ matchGuard: true }, '');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [view.name]);

  const updateSettings = (next: UserSettings) => {
    setSettings(next);
    saveSettings(next);
    SoundEngine.setEnabled(next.soundEnabled);
    SoundEngine.setVoiceEnabled(next.voiceEnabled);
    SoundEngine.setBgmConfig({
      enabled: next.bgmEnabled,
      track: next.bgmTrack,
      volume: next.bgmVolume,
    });
  };

  const updateNickname = (nick: string) => {
    setNickname(nick);
    const p = loadProfile();
    saveProfile({ ...p, nickname: nick });
  };

  const handleCycleTheme = () => {
    const idx = THEME_CYCLE.indexOf(settings.theme);
    const nextTheme = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length];
    updateSettings({ ...settings, theme: nextTheme });
    triggerToast(`已切换主题：${THEME_NAMES[nextTheme]}`);
  };

  const handleChangeSortPreset = (preset: HandSortPreset) => {
    updateSettings({ ...settings, defaultSort: preset });
  };

  const handleChangeBgm = (patch: {
    bgmEnabled?: boolean;
    bgmTrack?: BgmTrack;
    bgmVolume?: number;
  }) => {
    const next: UserSettings = {
      ...settings,
      bgmEnabled: patch.bgmEnabled ?? settings.bgmEnabled,
      bgmTrack: patch.bgmTrack ?? settings.bgmTrack,
      bgmVolume: patch.bgmVolume ?? settings.bgmVolume,
    };
    setSettings(next);
    saveSettings(next);
    SoundEngine.setBgmConfig(
      {
        enabled: next.bgmEnabled,
        track: next.bgmTrack,
        volume: next.bgmVolume,
      },
      true,
    );
    if (patch.bgmTrack && patch.bgmTrack !== 'playlist') {
      const meta = BGM_CATALOG.find((t) => t.id === patch.bgmTrack);
      if (meta) triggerToast(`已切换音乐：${meta.label}`);
    } else if (patch.bgmTrack === 'playlist') {
      triggerToast('已开启 6 首曲目自动轮播');
    }
  };

  const handleNextBgmTrack = () => {
    const nextId = SoundEngine.nextTrack();
    const meta = BGM_CATALOG.find((t) => t.id === nextId);
    const nextSettings: UserSettings = {
      ...settings,
      bgmEnabled: true,
      bgmTrack: settings.bgmTrack === 'playlist' ? 'playlist' : nextId,
    };
    setSettings(nextSettings);
    saveSettings(nextSettings);
    if (meta) triggerToast(`切换曲目：${meta.label}（${meta.mood}）`);
  };

  const exitToHome = () => {
    try {
      screen.orientation?.unlock?.();
    } catch {
      // ignore orientation unlock failure
    }
    if (window.location.search.includes('room=')) {
      const cleanUrl = window.location.pathname.replace(/\/room\/.*$/, '/');
      window.history.replaceState(null, '', cleanUrl);
    }
    setView({ name: 'HOME' });
  };

  const handleToggleLandscape = () => {
    if (isMobileLandscape || settings.landscapeMode === 'landscape') {
      try {
        screen.orientation?.unlock?.();
      } catch {
        // ignore
      }
      updateSettings({
        ...settings,
        landscapeMode: isPhysicalLandscape ? 'portrait' : 'auto',
      });
      triggerToast('已切换回竖屏 / 自动方向');
      return;
    }

    updateSettings({ ...settings, landscapeMode: 'landscape' });
    try {
      const ori = screen.orientation as
        | { lock?: (o: string) => Promise<void> }
        | undefined;
      ori?.lock?.('landscape')?.catch(() => {});
    } catch {
      // fallback CSS forced landscape remains active
    }
    triggerToast('已切换横屏模式（牌面已放大）');
  };

  return (
    <div
      className={`app-shell ${isForcedLandscape ? 'app-landscape-forced' : ''} ${isMobileLandscape ? 'app-mobile-landscape' : ''}`}
      data-theme={settings.theme}
      style={{ background: 'var(--bg-felt)' }}
    >
      <div className="theme-layer" />

      {view.name === 'HOME' && (
        <HomeScreen
          aiLevel={settings.aiLevel}
          nickname={nickname}
          theme={settings.theme}
          bgmEnabled={settings.bgmEnabled}
          bgmTrack={settings.bgmTrack}
          onChangeAiLevel={(lvl: AILevel) =>
            updateSettings({ ...settings, aiLevel: lvl })
          }
          onCycleTheme={handleCycleTheme}
          onToggleBgm={() => {
            const next = !settings.bgmEnabled;
            handleChangeBgm({ bgmEnabled: next });
            triggerToast(next ? '已开启牌桌背景音乐' : '已静音背景音乐');
          }}
          onNextBgm={handleNextBgmTrack}
          onStartOffline={() => setView({ name: 'OFFLINE' })}
          onCreateOnlineRoom={(preset) =>
            setView({ name: 'ONLINE', intent: { mode: 'CREATE', preset } })
          }
          onJoinOnlineRoom={(roomCode) =>
            setView({ name: 'ONLINE', intent: { mode: 'JOIN', roomCode } })
          }
          onOpenStats={() => setView({ name: 'STATS' })}
          onOpenRules={() => setShowRules(true)}
          onOpenSettings={() => setShowSettings(true)}
        />
      )}

      {view.name === 'OFFLINE' && (
        <OfflineGamePage
          settings={settings}
          nickname={nickname}
          isMobileLandscape={isMobileLandscape}
          isForcedLandscape={isForcedLandscape}
          onToggleLandscape={handleToggleLandscape}
          onChangeSortPreset={handleChangeSortPreset}
          onCycleTheme={handleCycleTheme}
          onChangeBgm={handleChangeBgm}
          onOpenRules={() => setShowRules(true)}
          onOpenSettings={() => setShowSettings(true)}
          onExit={exitToHome}
          onToast={triggerToast}
        />
      )}

      {view.name === 'ONLINE' && (
        <OnlineGamePage
          intent={view.intent}
          settings={settings}
          isMobileLandscape={isMobileLandscape}
          isForcedLandscape={isForcedLandscape}
          onToggleLandscape={handleToggleLandscape}
          onChangeSortPreset={handleChangeSortPreset}
          onCycleTheme={handleCycleTheme}
          onChangeBgm={handleChangeBgm}
          onOpenRules={() => setShowRules(true)}
          onOpenSettings={() => setShowSettings(true)}
          onExit={exitToHome}
          onToast={triggerToast}
        />
      )}

      {view.name === 'STATS' && <StatsView onBack={exitToHome} />}

      {showRules && <RulesModal onClose={() => setShowRules(false)} />}

      {showSettings && (
        <SettingsModal
          settings={settings}
          nickname={nickname}
          onUpdateSettings={updateSettings}
          onUpdateNickname={updateNickname}
          onClose={() => setShowSettings(false)}
        />
      )}

      {toast && <div className="toast-banner">{toast}</div>}
    </div>
  );
}
