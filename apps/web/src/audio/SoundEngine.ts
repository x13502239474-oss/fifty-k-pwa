import type { ComboType } from '@fifty-k/engine';

type SfxKey =
  | 'tap'
  | 'play1'
  | 'play2'
  | 'play3'
  | 'combo'
  | 'fiftyk'
  | 'bomb'
  | 'bombBlast'
  | 'jokerBomb'
  | 'declareFanfare'
  | 'deal'
  | 'pass'
  | 'score';

type VoiceKey =
  | 'dani'
  | 'guanshang'
  | 'yasi'
  | 'buyao'
  | 'guo'
  | 'duizi'
  | 'liandui'
  | 'sandaiyi'
  | 'sandaier'
  | 'feiji'
  | 'wushik'
  | 'zhenwushik'
  | 'zhadan'
  | 'si2zhadan'
  | 'wangzha'
  | 'xuanzhan'
  | 'chai50k';

export type BgmTrackId =
  | 'city-sunshine'
  | 'shenzhen-night'
  | 'study-relax'
  | 'flutey-jazz'
  | 'night-venice'
  | 'funky-groove';

export type BgmTrack = 'playlist' | BgmTrackId;

export interface BgmTrackMeta {
  id: BgmTrackId;
  label: string;
  mood: string;
  path: string;
}

export const BGM_CATALOG: readonly BgmTrackMeta[] = [
  {
    id: 'city-sunshine',
    label: '都市晴空',
    mood: '轻快明亮',
    path: './audio/bgm/city-sunshine.mp3',
  },
  {
    id: 'shenzhen-night',
    label: '霓虹夜色',
    mood: '现代都市',
    path: './audio/bgm/shenzhen-night.mp3',
  },
  {
    id: 'study-relax',
    label: '午后咖啡',
    mood: '温暖 Lo-Fi',
    path: './audio/bgm/study-relax.mp3',
  },
  {
    id: 'flutey-jazz',
    label: '微风爵士',
    mood: '灵动轻爵',
    path: './audio/bgm/flutey-jazz.mp3',
  },
  {
    id: 'night-venice',
    label: '威尼斯晚风',
    mood: '浪漫旋律',
    path: './audio/bgm/night-venice.mp3',
  },
  {
    id: 'funky-groove',
    label: '动感放克',
    mood: '活力节拍',
    path: './audio/bgm/funky-groove.mp3',
  },
];

const SFX_PATHS: Record<SfxKey, string> = {
  tap: './audio/sfx/tap.mp3',
  play1: './audio/sfx/play1.mp3',
  play2: './audio/sfx/play2.mp3',
  play3: './audio/sfx/play3.mp3',
  combo: './audio/sfx/combo.mp3',
  fiftyk: './audio/sfx/fiftyk.mp3',
  bomb: './audio/sfx/bomb.mp3',
  bombBlast: './audio/sfx/bomb-blast.mp3',
  jokerBomb: './audio/sfx/joker-bomb.mp3',
  declareFanfare: './audio/sfx/declare-fanfare.mp3',
  deal: './audio/sfx/deal.mp3',
  pass: './audio/sfx/pass.mp3',
  score: './audio/sfx/score.mp3',
};

const VOICE_PATHS: Record<VoiceKey, string> = {
  dani: './audio/voice/dani.mp3',
  guanshang: './audio/voice/guanshang.mp3',
  yasi: './audio/voice/yasi.mp3',
  buyao: './audio/voice/buyao.mp3',
  guo: './audio/voice/guo.mp3',
  duizi: './audio/voice/duizi.mp3',
  liandui: './audio/voice/liandui.mp3',
  sandaiyi: './audio/voice/sandaiyi.mp3',
  sandaier: './audio/voice/sandaier.mp3',
  feiji: './audio/voice/feiji.mp3',
  wushik: './audio/voice/wushik.mp3',
  zhenwushik: './audio/voice/zhenwushik.mp3',
  zhadan: './audio/voice/zhadan.mp3',
  si2zhadan: './audio/voice/si2zhadan.mp3',
  wangzha: './audio/voice/wangzha.mp3',
  xuanzhan: './audio/voice/xuanzhan.mp3',
  chai50k: './audio/voice/chai50k.mp3',
};

export function isValidBgmTrack(value: unknown): value is BgmTrack {
  if (value === 'playlist') return true;
  return BGM_CATALOG.some((t) => t.id === value);
}

class SoundEngineImpl {
  private ctx: AudioContext | null = null;
  private sfxBuffers = new Map<SfxKey, AudioBuffer>();
  private voiceBuffers = new Map<VoiceKey, AudioBuffer>();
  private loadingBuffers = new Map<string, Promise<AudioBuffer | null>>();
  private sfxEnabled = true;
  private voiceEnabled = true;
  private sfxVolume = 0.88;
  private voiceVolume = 0.96;

  private bgmAudio: HTMLAudioElement | null = null;
  private bgmEnabled = true;
  private bgmTrack: BgmTrack = 'playlist';
  private bgmVolume = 0.3;
  private duckTimer: ReturnType<typeof setTimeout> | null = null;
  private currentPlaylistIndex = 0;
  private bgmListeners = new Set<() => void>();
  private unlocked = false;
  private lastSplitAlertAt = 0;
  private passVoiceToggle = 0;

  constructor() {
    if (typeof window !== 'undefined') {
      const unlockHandler = () => {
        this.unlock();
        window.removeEventListener('pointerdown', unlockHandler);
        window.removeEventListener('keydown', unlockHandler);
      };
      window.addEventListener('pointerdown', unlockHandler, { passive: true });
      window.addEventListener('keydown', unlockHandler, { passive: true });
    }
  }

  private getContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlock(): void {
    this.unlocked = true;
    this.getContext();
    this.preloadCoreSfx();
    this.syncBgmPlayback();
  }

  private preloadCoreSfx(): void {
    const keys: SfxKey[] = [
      'tap',
      'play1',
      'play2',
      'play3',
      'combo',
      'fiftyk',
      'bomb',
      'bombBlast',
      'jokerBomb',
      'declareFanfare',
      'deal',
      'pass',
      'score',
    ];
    for (const k of keys) {
      void this.loadAudioBuffer(`sfx:${k}`, SFX_PATHS[k], (buf) =>
        this.sfxBuffers.set(k, buf),
      );
    }
    const vKeys = Object.keys(VOICE_PATHS) as VoiceKey[];
    for (const vk of vKeys) {
      void this.loadAudioBuffer(`voice:${vk}`, VOICE_PATHS[vk], (buf) =>
        this.voiceBuffers.set(vk, buf),
      );
    }
  }

  private async loadAudioBuffer(
    cacheId: string,
    url: string,
    onDecoded: (buf: AudioBuffer) => void,
  ): Promise<AudioBuffer | null> {
    const inflight = this.loadingBuffers.get(cacheId);
    if (inflight) return inflight;

    const p = (async () => {
      try {
        const ctx = this.getContext();
        if (!ctx) return null;
        const res = await fetch(url);
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arr);
        onDecoded(decoded);
        return decoded;
      } catch {
        return null;
      } finally {
        this.loadingBuffers.delete(cacheId);
      }
    })();
    this.loadingBuffers.set(cacheId, p);
    return p;
  }

  setEnabled(enabled: boolean): void {
    this.sfxEnabled = enabled;
  }

  setVoiceEnabled(enabled: boolean): void {
    this.voiceEnabled = enabled;
  }

  private duckBgm(durationMs = 1350, factor = 0.35): void {
    if (!this.bgmAudio || !this.bgmEnabled) return;
    if (this.duckTimer) {
      clearTimeout(this.duckTimer);
      this.duckTimer = null;
    }
    this.bgmAudio.volume = Math.max(0, Math.min(1, this.bgmVolume * factor));
    this.duckTimer = setTimeout(() => {
      this.duckTimer = null;
      if (this.bgmAudio && this.bgmEnabled) {
        this.bgmAudio.volume = this.bgmVolume;
      }
    }, durationMs);
  }

  setBgmConfig(
    config: {
      enabled: boolean;
      track: BgmTrack;
      volume?: number;
    },
    fromUserAction = false,
  ): void {
    const safeTrack: BgmTrack = isValidBgmTrack(config.track)
      ? config.track
      : 'playlist';
    const trackChanged = safeTrack !== this.bgmTrack;
    this.bgmEnabled = config.enabled;
    this.bgmTrack = safeTrack;
    if (safeTrack !== 'playlist') {
      const idx = BGM_CATALOG.findIndex((t) => t.id === safeTrack);
      if (idx >= 0) this.currentPlaylistIndex = idx;
    }
    if (config.volume !== undefined) {
      this.bgmVolume = Math.max(0, Math.min(1, config.volume));
    }
    if (fromUserAction) {
      this.unlocked = true;
      this.getContext();
    }
    if (trackChanged && this.bgmAudio) {
      this.bgmAudio.pause();
      this.bgmAudio = null;
    }
    this.syncBgmPlayback();
    this.notifyBgmListeners();
  }

  subscribeBgmChange(cb: () => void): () => void {
    this.bgmListeners.add(cb);
    return () => {
      this.bgmListeners.delete(cb);
    };
  }

  private notifyBgmListeners(): void {
    for (const cb of this.bgmListeners) {
      try {
        cb();
      } catch {
        // ignore listener error
      }
    }
  }

  getActiveTrackMeta(): BgmTrackMeta {
    if (this.bgmTrack === 'playlist') {
      return BGM_CATALOG[this.currentPlaylistIndex % BGM_CATALOG.length];
    }
    return (
      BGM_CATALOG.find((t) => t.id === this.bgmTrack) ?? BGM_CATALOG[0]
    );
  }

  nextTrack(): BgmTrackId {
    this.unlocked = true;
    this.getContext();
    this.currentPlaylistIndex =
      (this.currentPlaylistIndex + 1) % BGM_CATALOG.length;
    const nextMeta = BGM_CATALOG[this.currentPlaylistIndex];
    if (this.bgmTrack !== 'playlist') {
      this.bgmTrack = nextMeta.id;
    }
    if (this.bgmAudio) {
      this.bgmAudio.pause();
      this.bgmAudio = null;
    }
    this.bgmEnabled = true;
    this.syncBgmPlayback();
    this.notifyBgmListeners();
    return nextMeta.id;
  }

  private syncBgmPlayback(): void {
    if (typeof window === 'undefined') return;
    if (!this.bgmEnabled) {
      if (this.bgmAudio) {
        this.bgmAudio.pause();
      }
      return;
    }
    if (!this.unlocked) return;

    const activeMeta = this.getActiveTrackMeta();
    const isPlaylist = this.bgmTrack === 'playlist';

    if (!this.bgmAudio) {
      const audio = new Audio(activeMeta.path);
      audio.loop = !isPlaylist;
      audio.volume = this.bgmVolume;
      audio.addEventListener('ended', () => {
        if (this.bgmTrack === 'playlist' && this.bgmEnabled) {
          this.currentPlaylistIndex =
            (this.currentPlaylistIndex + 1) % BGM_CATALOG.length;
          if (this.bgmAudio) {
            this.bgmAudio.pause();
            this.bgmAudio = null;
          }
          this.syncBgmPlayback();
          this.notifyBgmListeners();
        }
      });
      this.bgmAudio = audio;
    } else {
      this.bgmAudio.loop = !isPlaylist;
      this.bgmAudio.volume = this.bgmVolume;
    }

    if (this.bgmAudio.paused) {
      void this.bgmAudio.play().catch(() => {});
    }
  }

  private playFallbackElement(path: string, volume: number): void {
    try {
      const el = new Audio(path);
      el.volume = Math.max(0, Math.min(1, volume));
      void el.play().catch(() => {});
    } catch {
      // ignore fallback errors
    }
  }

  private playSfx(
    key: SfxKey,
    volumeMult = 1.0,
    rateMin = 0.96,
    rateMax = 1.04,
  ): void {
    if (!this.sfxEnabled || typeof window === 'undefined') return;
    const path = SFX_PATHS[key];
    const targetVol = Math.min(1, this.sfxVolume * volumeMult);
    const ctx = this.getContext();
    if (!ctx) {
      this.playFallbackElement(path, targetVol);
      return;
    }

    const buffer = this.sfxBuffers.get(key);
    if (!buffer) {
      void this.loadAudioBuffer(`sfx:${key}`, path, (buf) =>
        this.sfxBuffers.set(key, buf),
      ).then((loaded) => {
        if (loaded) {
          this.playBuffer(ctx, loaded, targetVol, rateMin, rateMax, path);
        } else {
          this.playFallbackElement(path, targetVol);
        }
      });
      return;
    }
    this.playBuffer(ctx, buffer, targetVol, rateMin, rateMax, path);
  }

  private playVoice(key: VoiceKey, volumeMult = 1.0): void {
    if (!this.voiceEnabled || typeof window === 'undefined') return;
    const path = VOICE_PATHS[key];
    const targetVol = Math.min(1, this.voiceVolume * volumeMult);
    const ctx = this.getContext();
    if (!ctx) {
      this.playFallbackElement(path, targetVol);
      return;
    }

    const buffer = this.voiceBuffers.get(key);
    if (!buffer) {
      void this.loadAudioBuffer(`voice:${key}`, path, (buf) =>
        this.voiceBuffers.set(key, buf),
      ).then((loaded) => {
        if (loaded) {
          this.playBuffer(ctx, loaded, targetVol, 0.98, 1.02, path);
        } else {
          this.playFallbackElement(path, targetVol);
        }
      });
      return;
    }
    this.playBuffer(ctx, buffer, targetVol, 0.98, 1.02, path);
  }

  private playBuffer(
    ctx: AudioContext,
    buffer: AudioBuffer,
    volume: number,
    rateMin: number,
    rateMax: number,
    fallbackPath: string,
  ): void {
    const startSource = () => {
      try {
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.playbackRate.value =
          rateMin + Math.random() * (rateMax - rateMin);
        const gain = ctx.createGain();
        gain.gain.value = Math.min(1, volume);
        source.connect(gain);
        gain.connect(ctx.destination);
        source.start();
      } catch {
        this.playFallbackElement(fallbackPath, volume);
      }
    };

    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(startSource)
        .catch(() => this.playFallbackElement(fallbackPath, volume));
      return;
    }
    startSource();
  }

  playTap(): void {
    this.playSfx('tap', 0.45, 0.95, 1.06);
  }

  playDeal(): void {
    this.playSfx('deal', 0.85, 0.98, 1.02);
  }

  playCard(cardCount = 1): void {
    if (cardCount >= 2) {
      this.playSfx('combo', 0.92, 0.96, 1.04);
    } else {
      const variants: SfxKey[] = ['play1', 'play2', 'play3'];
      const pick = variants[Math.floor(Math.random() * variants.length)];
      this.playSfx(pick, 0.92, 0.95, 1.05);
    }
  }

  playOvertakeVoice(isBigCard: boolean): void {
    const r = Math.random();
    if (isBigCard) {
      this.playVoice(r < 0.45 ? 'yasi' : r < 0.75 ? 'guanshang' : 'dani', 1.0);
      return;
    }
    this.playVoice(r < 0.45 ? 'guanshang' : r < 0.85 ? 'dani' : 'yasi', 1.0);
  }

  playComboVoice(
    comboType: ComboType,
    isOvertake: boolean,
    mainRank: number,
  ): void {
    switch (comboType) {
      case 'JOKER_BOMB':
        this.playVoice('wangzha', 1.05);
        return;
      case 'BOMB_2222':
        this.playVoice('si2zhadan', 1.0);
        return;
      case 'BOMB_4':
        this.playVoice('zhadan', 1.0);
        return;
      case 'REAL_50K':
        this.playVoice('zhenwushik', 1.0);
        return;
      case 'FAKE_50K':
        this.playVoice('wushik', 1.0);
        return;
      case 'AIRPLANE_SINGLES':
      case 'AIRPLANE_TWO_SINGLES':
      case 'AIRPLANE_PAIRS':
        this.playVoice('feiji', 0.95);
        return;
      case 'CONSECUTIVE_PAIRS':
        this.playVoice('liandui', 0.95);
        return;
      case 'TRIPLE_PLUS_TWO_SINGLES':
      case 'TRIPLE_PLUS_PAIR':
        this.playVoice(
          isOvertake && Math.random() < 0.45 ? 'guanshang' : 'sandaier',
          0.92,
        );
        return;
      case 'TRIPLE':
        if (isOvertake) {
          this.playOvertakeVoice(mainRank >= 13);
        }
        return;
      case 'FOUR_PLUS_TWO':
        if (isOvertake) {
          this.playOvertakeVoice(mainRank >= 12);
        }
        return;
      case 'TRIPLE_PLUS_SINGLE':
        this.playVoice(
          isOvertake && Math.random() < 0.45 ? 'dani' : 'sandaiyi',
          0.92,
        );
        return;
      case 'PAIR':
        if (isOvertake) {
          this.playOvertakeVoice(mainRank >= 13);
        } else {
          this.playVoice('duizi', 0.88);
        }
        return;
      case 'SINGLE':
        if (isOvertake) {
          this.playOvertakeVoice(mainRank >= 15);
        }
        return;
    }
  }

  playPass(): void {
    this.playSfx('pass', 0.65, 0.95, 1.05);
    this.passVoiceToggle = (this.passVoiceToggle + 1) % 2;
    this.playVoice(this.passVoiceToggle === 0 ? 'buyao' : 'guo', 0.88);
  }

  play50K(isReal = false): void {
    this.duckBgm(1100, 0.4);
    this.playSfx('fiftyk', 1.0, 0.98, 1.03);
    this.playVoice(isReal ? 'zhenwushik' : 'wushik', 1.0);
  }

  playBomb(isFourTwos = false): void {
    this.duckBgm(1400, 0.32);
    this.playSfx('bombBlast', 1.0, 0.96, 1.02);
    setTimeout(() => {
      this.playVoice(isFourTwos ? 'si2zhadan' : 'zhadan', 1.02);
    }, 90);
  }

  playJokerBomb(): void {
    this.duckBgm(2100, 0.22);
    this.playSfx('jokerBomb', 1.0, 0.98, 1.0);
    setTimeout(() => {
      this.playVoice('wangzha', 1.05);
    }, 120);
  }

  playDeclare(): void {
    this.duckBgm(1500, 0.35);
    this.playSfx('declareFanfare', 1.0, 0.98, 1.02);
    setTimeout(() => {
      this.playVoice('xuanzhan', 1.02);
    }, 110);
  }

  playSplit50KAlert(delayMs = 0): void {
    const now = Date.now();
    if (now - this.lastSplitAlertAt < 1800) return;
    this.lastSplitAlertAt = now;
    setTimeout(() => {
      this.playSfx('tap', 0.55, 1.05, 1.1);
      this.playVoice('chai50k', 0.92);
    }, delayMs);
  }

  playScore(): void {
    this.playSfx('score', 0.8, 0.98, 1.04);
  }

  playVictory(win: boolean): void {
    this.playSfx(win ? 'score' : 'pass', 0.95, 1.0, 1.0);
  }
}

export const SoundEngine = new SoundEngineImpl();
