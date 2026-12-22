import { MusicTrackId } from '../shared/worldTypes';

export interface AudioTrackMeta {
  id: MusicTrackId;
  url: string;
  title: string;
  subtitle: string;
  note?: string;
}

export const FOREST_MUSIC_TRACKS: Record<MusicTrackId, AudioTrackMeta> = {
  instrumental: {
    id: 'instrumental',
    url: '/assets/aistudio/folk_acoustic-forest-song-124580_812b0fc3.mp3',
    title: 'Woodland Acoustic Theme',
    subtitle: 'Instrumental folk guitar with soft wordless humming',
  },
  vocal: {
    id: 'vocal',
    url: '/assets/audio/forest-vocal-song.mp3',
    title: 'Forest Vocal Song (Lyrics)',
    subtitle: 'Full lyrical vocal track (not yet uploaded)',
    note: 'Add a lyrical vocal MP3 at public/assets/audio/forest-vocal-song.mp3 to enable this track.',
  },
};

export const FOREST_AMBIENCE_URL =
  '/assets/aistudio/AMBForst_Forest_and_stream_1__ID_2713__BigSoundBank.com_9ce5ba87.mp3';

export interface AudioStatusSnapshot {
  unlocked: boolean;
  isPlayingMusic: boolean;
  isPlayingAmbience: boolean;
  activeTrack: MusicTrackId | null;
  vocalAvailable: boolean;
  blockedByAutoplay: boolean;
  musicEnabled: boolean;
  musicVolume: number;
  ambientVolume: number;
  selectedTrack: MusicTrackId;
}

type StatusListener = (status: AudioStatusSnapshot) => void;

class ForestAudioManager {
  private musicEl: HTMLAudioElement | null = null;
  private vocalEl: HTMLAudioElement | null = null;
  private ambientEl: HTMLAudioElement | null = null;

  private musicEnabled = true;
  private musicVolume = 0.45;
  private ambientVolume = 0.55;
  private selectedTrack: MusicTrackId = 'instrumental';

  private unlocked = false;
  private blockedByAutoplay = false;
  private vocalAvailable = false;
  private activeTrack: MusicTrackId | null = null;
  private gestureBound = false;
  private probeStarted = false;

  private listeners = new Set<StatusListener>();
  private fadeRafId: number | null = null;

  private currentMusicGain = 0;
  private currentVocalGain = 0;
  private currentAmbientGain = 0;

  private targetMusicGain = 0;
  private targetVocalGain = 0;
  private targetAmbientGain = 0;

  public subscribe(listener: StatusListener): () => void {
    this.listeners.add(listener);
    listener(this.getStatus());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit() {
    const snap = this.getStatus();
    for (const cb of this.listeners) {
      cb(snap);
    }
  }

  public getStatus(): AudioStatusSnapshot {
    return {
      unlocked: this.unlocked,
      isPlayingMusic:
        this.activeTrack === 'instrumental'
          ? Boolean(this.musicEl && !this.musicEl.paused && this.currentMusicGain > 0.01)
          : this.activeTrack === 'vocal'
            ? Boolean(this.vocalEl && !this.vocalEl.paused && this.currentVocalGain > 0.01)
            : false,
      isPlayingAmbience: Boolean(this.ambientEl && !this.ambientEl.paused && this.currentAmbientGain > 0.01),
      activeTrack: this.activeTrack,
      vocalAvailable: this.vocalAvailable,
      blockedByAutoplay: this.blockedByAutoplay,
      musicEnabled: this.musicEnabled,
      musicVolume: this.musicVolume,
      ambientVolume: this.ambientVolume,
      selectedTrack: this.selectedTrack,
    };
  }

  public init() {
    if (typeof window === 'undefined') return;
    if (!this.musicEl) {
      this.musicEl = new Audio(FOREST_MUSIC_TRACKS.instrumental.url);
      this.musicEl.loop = true;
      this.musicEl.preload = 'auto';
      this.musicEl.volume = 0;
    }
    if (!this.ambientEl) {
      this.ambientEl = new Audio(FOREST_AMBIENCE_URL);
      this.ambientEl.loop = true;
      this.ambientEl.preload = 'auto';
      this.ambientEl.volume = 0;
    }
    if (!this.gestureBound) {
      this.gestureBound = true;
      const onFirstGesture = () => {
        this.unlock();
        window.removeEventListener('pointerdown', onFirstGesture);
        window.removeEventListener('keydown', onFirstGesture);
        window.removeEventListener('touchstart', onFirstGesture);
      };
      window.addEventListener('pointerdown', onFirstGesture, { passive: true });
      window.addEventListener('keydown', onFirstGesture, { passive: true });
      window.addEventListener('touchstart', onFirstGesture, { passive: true });
    }
    if (!this.probeStarted) {
      this.probeStarted = true;
      this.probeVocalTrack();
    }
  }

  private async probeVocalTrack() {
    try {
      const res = await fetch(FOREST_MUSIC_TRACKS.vocal.url, { method: 'HEAD' });
      const contentType = res.headers.get('content-type') || '';
      const isRealAudio = res.ok && contentType.startsWith('audio/');
      this.vocalAvailable = isRealAudio;
      if (isRealAudio && !this.vocalEl) {
        this.vocalEl = new Audio(FOREST_MUSIC_TRACKS.vocal.url);
        this.vocalEl.loop = true;
        this.vocalEl.preload = 'metadata';
        this.vocalEl.volume = 0;
      }
      this.syncPlaybackTargets();
      this.emit();
    } catch {
      this.vocalAvailable = false;
      this.emit();
    }
  }

  public unlock() {
    this.init();
    this.unlocked = true;
    this.blockedByAutoplay = false;
    this.syncPlaybackTargets();
    this.emit();
  }

  public applySettings(opts: {
    musicEnabled: boolean;
    musicVolume: number;
    musicTrack: MusicTrackId;
    ambientVolume: number;
  }) {
    this.init();
    this.musicEnabled = opts.musicEnabled;
    this.musicVolume = Math.max(0, Math.min(1, opts.musicVolume));
    this.ambientVolume = Math.max(0, Math.min(1, opts.ambientVolume));
    this.selectedTrack = opts.musicTrack;
    this.syncPlaybackTargets();
    this.emit();
  }

  private syncPlaybackTargets() {
    if (!this.unlocked) {
      this.targetMusicGain = 0;
      this.targetVocalGain = 0;
      this.targetAmbientGain = 0;
      return;
    }

    // Never play both music tracks simultaneously
    const wantVocal = this.musicEnabled && this.selectedTrack === 'vocal' && this.vocalAvailable;
    const wantInstrumental = this.musicEnabled && this.selectedTrack === 'instrumental';

    if (wantInstrumental) {
      this.activeTrack = 'instrumental';
      this.targetMusicGain = this.musicVolume;
      this.targetVocalGain = 0;
      this.safePlay(this.musicEl);
    } else if (wantVocal) {
      this.activeTrack = 'vocal';
      this.targetMusicGain = 0;
      this.targetVocalGain = this.musicVolume;
      this.safePlay(this.vocalEl);
    } else {
      this.activeTrack = null;
      this.targetMusicGain = 0;
      this.targetVocalGain = 0;
    }

    // Real birdsong & woodland stream ambience loop (independent channel)
    this.targetAmbientGain = this.ambientVolume;
    if (this.ambientVolume > 0.005) {
      this.safePlay(this.ambientEl);
    }

    this.startFadeLoop();
  }

  private safePlay(el: HTMLAudioElement | null) {
    if (!el) return;
    if (el.paused) {
      el.play()
        .then(() => {
          if (this.blockedByAutoplay) {
            this.blockedByAutoplay = false;
            this.emit();
          }
        })
        .catch(() => {
          this.blockedByAutoplay = true;
          this.emit();
        });
    }
  }

  private startFadeLoop() {
    if (this.fadeRafId !== null) return;
    let last = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const rate = 1 - Math.exp(-3.2 * dt);

      const step = (current: number, target: number) => {
        const next = current + (target - current) * rate;
        return Math.abs(target - next) < 0.003 ? target : next;
      };

      this.currentMusicGain = step(this.currentMusicGain, this.targetMusicGain);
      this.currentVocalGain = step(this.currentVocalGain, this.targetVocalGain);
      this.currentAmbientGain = step(this.currentAmbientGain, this.targetAmbientGain);

      if (this.musicEl) {
        this.musicEl.volume = Math.max(0, Math.min(1, this.currentMusicGain));
        if (this.currentMusicGain === 0 && this.targetMusicGain === 0 && !this.musicEl.paused) {
          this.musicEl.pause();
        }
      }
      if (this.vocalEl) {
        this.vocalEl.volume = Math.max(0, Math.min(1, this.currentVocalGain));
        if (this.currentVocalGain === 0 && this.targetVocalGain === 0 && !this.vocalEl.paused) {
          this.vocalEl.pause();
        }
      }
      if (this.ambientEl) {
        this.ambientEl.volume = Math.max(0, Math.min(1, this.currentAmbientGain));
        if (this.currentAmbientGain === 0 && this.targetAmbientGain === 0 && !this.ambientEl.paused) {
          this.ambientEl.pause();
        }
      }

      const done =
        this.currentMusicGain === this.targetMusicGain &&
        this.currentVocalGain === this.targetVocalGain &&
        this.currentAmbientGain === this.targetAmbientGain;

      if (!done) {
        this.fadeRafId = window.requestAnimationFrame(tick);
      } else {
        this.fadeRafId = null;
        this.emit();
      }
    };

    this.fadeRafId = window.requestAnimationFrame(tick);
  }
}

export const forestAudio = new ForestAudioManager();
