import {
  DEFAULT_RULE_CONFIG,
  type AILevel,
  type ReplayRecord,
  type RuleConfig,
  type SeatIndex,
} from '@fifty-k/engine';
import {
  isValidBgmTrack,
  type BgmTrack,
} from '../audio/SoundEngine.js';

export type TabletopTheme =
  | 'starry'
  | 'emerald'
  | 'ocean'
  | 'sunset'
  | 'walnut';

export type HandSortPreset =
  | 'RANK_DESC'
  | 'RANK_ASC'
  | 'SUIT_DESC'
  | 'COMBO_GROUP';

export type LandscapeMode = 'auto' | 'landscape' | 'portrait';

export interface UserSettings {
  soundEnabled: boolean;
  voiceEnabled: boolean;
  bgmEnabled: boolean;
  bgmTrack: BgmTrack;
  bgmVolume: number;
  animationsEnabled: boolean;
  defaultSort: HandSortPreset;
  landscapeMode: LandscapeMode;
  aiLevel: AILevel;
  aiPaceMs: 700 | 1200 | 1600;
  theme: TabletopTheme;
  serverUrl: string;
  ruleConfig: RuleConfig;
}

export interface LocalProfile {
  playerId: string | null;
  playerToken: string | null;
  nickname: string;
}

export interface LocalMatchEntry {
  id: string;
  source: 'OFFLINE' | 'ONLINE';
  aiLevel: AILevel;
  viewerSeat: SeatIndex;
  modeActual: string;
  finishPlace: number;
  capturedPoints: number;
  scoreDelta: number;
  wasDeclaredSolo: boolean;
  wasDualJoker: boolean;
  timestamp: number;
  replay: ReplayRecord;
}

export interface LocalCareerStats {
  totalMatches: number;
  wins: number;
  winRate: number;
  firstPlaces: number;
  lastPlaces: number;
  avgCaptured: number;
  declareCount: number;
  declareWins: number;
  declareWinRate: number;
  dualJokerCount: number;
  dualJokerSilentCount: number;
  dualJokerSilentWins: number;
  byAiLevel: Record<number, { matches: number; wins: number; winRate: number }>;
}

const KEYS = {
  SETTINGS: 'fiftyk_settings_v3',
  PROFILE: 'fiftyk_profile_v1',
  MATCHES: 'fiftyk_offline_matches_v1',
};

export function loadSettings(): UserSettings {
  try {
    const rawV3 = localStorage.getItem(KEYS.SETTINGS);
    const rawLegacy =
      localStorage.getItem('fiftyk_settings_v2') ??
      localStorage.getItem('fiftyk_settings_v1');
    const raw = rawV3 ?? rawLegacy;
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<
        Omit<UserSettings, 'defaultSort'>
      > & {
        defaultSort?: string;
      };
      const sortVal: HandSortPreset =
        parsed.defaultSort === 'SUIT' || parsed.defaultSort === 'SUIT_DESC'
          ? 'SUIT_DESC'
          : parsed.defaultSort === 'RANK_ASC'
            ? 'RANK_ASC'
            : parsed.defaultSort === 'COMBO_GROUP'
              ? 'COMBO_GROUP'
              : 'RANK_DESC';
      const bgmTrack: BgmTrack = isValidBgmTrack(parsed.bgmTrack)
        ? parsed.bgmTrack
        : 'playlist';
      const mergedRuleConfig = {
        ...DEFAULT_RULE_CONFIG,
        ...(parsed.ruleConfig ?? {}),
        ...(!rawV3
          ? {
              allowBareTripleOnLastPlay: true,
              allowQueenHighRedeal: true,
            }
          : {}),
      };
      return {
        soundEnabled: parsed.soundEnabled ?? true,
        voiceEnabled: parsed.voiceEnabled ?? true,
        bgmEnabled: parsed.bgmEnabled ?? true,
        bgmTrack,
        bgmVolume: parsed.bgmVolume ?? 0.3,
        animationsEnabled: parsed.animationsEnabled ?? true,
        defaultSort: sortVal,
        landscapeMode:
          parsed.landscapeMode === 'landscape' ||
          parsed.landscapeMode === 'portrait'
            ? parsed.landscapeMode
            : 'auto',
        aiLevel: parsed.aiLevel ?? 3,
        aiPaceMs: parsed.aiPaceMs ?? 1200,
        theme: parsed.theme ?? 'starry',
        serverUrl: parsed.serverUrl ?? '',
        ruleConfig: mergedRuleConfig,
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    soundEnabled: true,
    voiceEnabled: true,
    bgmEnabled: true,
    bgmTrack: 'playlist',
    bgmVolume: 0.3,
    animationsEnabled: true,
    defaultSort: 'RANK_DESC',
    landscapeMode: 'auto',
    aiLevel: 3,
    aiPaceMs: 1200,
    theme: 'starry',
    serverUrl: '',
    ruleConfig: { ...DEFAULT_RULE_CONFIG },
  };
}

export function saveSettings(settings: UserSettings): void {
  try {
    localStorage.setItem(KEYS.SETTINGS, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export function loadProfile(): LocalProfile {
  try {
    const raw = localStorage.getItem(KEYS.PROFILE);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalProfile>;
      return {
        playerId: parsed.playerId ?? null,
        playerToken: parsed.playerToken ?? null,
        nickname: parsed.nickname ?? '牌友',
      };
    }
  } catch {
    // ignore
  }
  return { playerId: null, playerToken: null, nickname: '牌友' };
}

export function saveProfile(profile: LocalProfile): void {
  try {
    localStorage.setItem(KEYS.PROFILE, JSON.stringify(profile));
  } catch {
    // ignore
  }
}

export function loadLocalMatches(): LocalMatchEntry[] {
  try {
    const raw = localStorage.getItem(KEYS.MATCHES);
    if (!raw) return [];
    return JSON.parse(raw) as LocalMatchEntry[];
  } catch {
    return [];
  }
}

export function appendLocalMatch(entry: LocalMatchEntry): LocalMatchEntry[] {
  const list = [entry, ...loadLocalMatches()].slice(0, 50);
  try {
    localStorage.setItem(KEYS.MATCHES, JSON.stringify(list));
  } catch {
    // ignore quota issues
  }
  return list;
}

export function computeLocalStats(matches: readonly LocalMatchEntry[]): LocalCareerStats {
  const totalMatches = matches.length;
  let wins = 0;
  let firstPlaces = 0;
  let lastPlaces = 0;
  let totalCap = 0;
  let declareCount = 0;
  let declareWins = 0;
  let dualJokerCount = 0;
  let dualJokerSilentCount = 0;
  let dualJokerSilentWins = 0;
  const byAiLevel: LocalCareerStats['byAiLevel'] = {};

  for (const m of matches) {
    if (m.scoreDelta > 0) wins++;
    if (m.finishPlace === 1) firstPlaces++;
    if (m.finishPlace === 4) lastPlaces++;
    totalCap += m.capturedPoints;
    if (m.wasDeclaredSolo) {
      declareCount++;
      if (m.scoreDelta > 0) declareWins++;
    }
    if (m.wasDualJoker) {
      dualJokerCount++;
      if (m.modeActual === 'SILENT_DUAL_JOKER_1V3') {
        dualJokerSilentCount++;
        if (m.scoreDelta > 0) dualJokerSilentWins++;
      }
    }
    if (!byAiLevel[m.aiLevel]) {
      byAiLevel[m.aiLevel] = { matches: 0, wins: 0, winRate: 0 };
    }
    byAiLevel[m.aiLevel].matches++;
    if (m.scoreDelta > 0) byAiLevel[m.aiLevel].wins++;
  }

  for (const k of Object.keys(byAiLevel)) {
    const e = byAiLevel[Number(k)];
    e.winRate = e.matches > 0 ? e.wins / e.matches : 0;
  }

  return {
    totalMatches,
    wins,
    winRate: totalMatches > 0 ? wins / totalMatches : 0,
    firstPlaces,
    lastPlaces,
    avgCaptured: totalMatches > 0 ? totalCap / totalMatches : 0,
    declareCount,
    declareWins,
    declareWinRate: declareCount > 0 ? declareWins / declareCount : 0,
    dualJokerCount,
    dualJokerSilentCount,
    dualJokerSilentWins,
    byAiLevel,
  };
}
