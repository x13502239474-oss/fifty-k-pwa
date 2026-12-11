type SfxKey =
  | 'tap'
  | 'play1'
  | 'play2'
  | 'play3'
  | 'combo'
  | 'fiftyk'
  | 'bomb'
  | 'deal'
  | 'pass'
  | 'score';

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
  deal: './audio/sfx/deal.mp3',
  pass: './audio/sfx/pass.mp3',
  score: './audio/sfx/score.mp3',
};

export function isValidBgmTrack(value: unknown): value is BgmTrack {
  if (value === 'playlist') return true;
  return BGM_CATALOG.some((t) => t.id === value);
}

class SoundEngineImpl {
  private ctx: AudioContext | null = null;
  private sfxBuffers = new Map<SfxKey, AudioBuffer>();
  private loadingBuffers = new Map<SfxKey, Promise<AudioBuffer | null>>();
  private sfxEnabled = true;
  private sfxVolume = 0.85;

  private bgmAudio: HTMLAudioElement | null = null;
  private bgmEnabled = true;
  private bgmTrack: BgmTrack = 'playlist';
  private bgmVolume = 0.3;
  private currentPlaylistIndex = 0;
  private bgmListeners = new Set<() => void>();
  private unlocked = false;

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
      'deal',
      'pass',
      'score',
    ];
    for (const k of keys) {
      void this.loadSfxBuffer(k);
    }
  }

  private async loadSfxBuffer(key: SfxKey): Promise<AudioBuffer | null> {
    const cached = this.sfxBuffers.get(key);
    if (cached) return cached;
    const inflight = this.loadingBuffers.get(key);
    if (inflight) return inflight;

    const p = (async () => {
      try {
        const ctx = this.getContext();
        if (!ctx) return null;
        const res = await fetch(SFX_PATHS[key]);
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arr);
        this.sfxBuffers.set(key, decoded);
        return decoded;
      } catch {
        return null;
      } finally {
        this.loadingBuffers.delete(key);
      }
    })();
    this.loadingBuffers.set(key, p);
    return p;
  }

  setEnabled(enabled: boolean): void {
    this.sfxEnabled = enabled;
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

  private playSfx(
    key: SfxKey,
    volumeMult = 1.0,
    rateMin = 0.96,
    rateMax = 1.04,
  ): void {
    if (!this.sfxEnabled || typeof window === 'undefined') return;
    const ctx = this.getContext();
    if (!ctx) return;

    const buffer = this.sfxBuffers.get(key);
    if (!buffer) {
      void this.loadSfxBuffer(key).then((loaded) => {
        if (loaded) this.playBuffer(ctx, loaded, volumeMult, rateMin, rateMax);
      });
      return;
    }
    this.playBuffer(ctx, buffer, volumeMult, rateMin, rateMax);
  }

  private playBuffer(
    ctx: AudioContext,
    buffer: AudioBuffer,
    volumeMult: number,
    rateMin: number,
    rateMax: number,
  ): void {
    try {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value =
        rateMin + Math.random() * (rateMax - rateMin);
      const gain = ctx.createGain();
      gain.gain.value = Math.min(1, this.sfxVolume * volumeMult);
      source.connect(gain);
      gain.connect(ctx.destination);
      source.start();
    } catch {
      // ignore playback issues
    }
  }

  playTap(): void {
    this.playSfx('tap', 0.45, 0.95, 1.06);
  }

  playDeal(): void {
    this.playSfx('deal', 0.85, 0.98, 1.02);
  }

  playCard(cardCount = 1): void {
    if (cardCount >= 2) {
      this.playSfx('combo', 0.9, 0.95, 1.04);
    } else {
      const variants: SfxKey[] = ['play1', 'play2', 'play3'];
      const pick = variants[Math.floor(Math.random() * variants.length)];
      this.playSfx(pick, 0.9, 0.94, 1.06);
    }
  }

  playPass(): void {
    this.playSfx('pass', 0.65, 0.95, 1.05);
  }

  play50K(): void {
    this.playSfx('fiftyk', 1.0, 0.98, 1.03);
  }

  playBomb(): void {
    this.playSfx('bomb', 1.0, 0.95, 1.03);
  }

  playJokerBomb(): void {
    this.playSfx('bomb', 1.0, 0.92, 0.98);
    setTimeout(() => this.playSfx('fiftyk', 0.85, 1.02, 1.06), 110);
  }

  playDeclare(): void {
    this.playSfx('score', 0.95, 0.98, 1.02);
  }

  playScore(): void {
    this.playSfx('score', 0.8, 0.98, 1.04);
  }

  playVictory(win: boolean): void {
    this.playSfx(win ? 'score' : 'pass', 0.95, 1.0, 1.0);
  }
}

export const SoundEngine = new SoundEngineImpl();
