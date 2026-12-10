import { useEffect, useState } from 'react';
import type { AILevel } from '@fifty-k/engine';
import { SoundEngine } from './audio/SoundEngine.js';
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
  type UserSettings,
} from './storage/localStore.js';

type RouteView =
  | { name: 'HOME' }
  | { name: 'OFFLINE' }
  | { name: 'ONLINE'; intent: OnlineEntryIntent }
  | { name: 'STATS' };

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
    const s = loadSettings();
    SoundEngine.setEnabled(s.soundEnabled);
    return s;
  });
  const [nickname, setNickname] = useState(() => loadProfile().nickname || '牌友');
  const [view, setView] = useState<RouteView>(() => {
    const code = detectInitialRoomCode();
    return code
      ? { name: 'ONLINE', intent: { mode: 'JOIN', roomCode: code } }
      : { name: 'HOME' };
  });

  const [showRules, setShowRules] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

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
  };

  const updateNickname = (nick: string) => {
    setNickname(nick);
    const p = loadProfile();
    saveProfile({ ...p, nickname: nick });
  };

  const exitToHome = () => {
    if (window.location.search.includes('room=')) {
      const cleanUrl = window.location.pathname.replace(/\/room\/.*$/, '/');
      window.history.replaceState(null, '', cleanUrl);
    }
    setView({ name: 'HOME' });
  };

  return (
    <div className="app-shell">
      {view.name === 'HOME' && (
        <HomeScreen
          aiLevel={settings.aiLevel}
          nickname={nickname}
          onChangeAiLevel={(lvl: AILevel) =>
            updateSettings({ ...settings, aiLevel: lvl })
          }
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
