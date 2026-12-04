import { msg as defaultMsg, type Translate } from '@ad/shared/messages';
import type {
  EngineError,
  EngineEvent,
  NetworkMonitor,
  PageEvents,
  PlayerEngine,
  PlayerMedia,
} from './engine';
import { chapterAt, normalizeChapters, type PlayerChapter } from './chapters';
import type { ShortcutAction } from './keyboard';
import { activeMarker, type MarkerKind, type PlayerMarkers } from './markers';
import { ProgressReporter, type ProgressSink } from './progress';
import {
  buildQualityMenu,
  detectLowData,
  effectiveCap,
  type NetworkHints,
  type QualitySelection,
} from './quality';
import { computeStartPosition, type ResumeInput } from './resume';
import { formatClock } from './format';
import { SessionError, type PlaybackSession } from './token';
import {
  DEFAULT_PREFERENCES,
  PLAYBACK_RATES,
  type CaptionTrack,
  type MetricsSink,
  type PlaybackTelemetry,
  type PlayerErrorKind,
  type PlayerPreferences,
  type PlayerState,
  type PlayerToast,
  type UpNextItem,
} from './types';

/** What the controller needs from the token layer. TokenManager satisfies it. */
export interface TokenSource {
  readonly token: string | null;
  readonly masterUrl: string | null;
  refresh(): Promise<PlaybackSession>;
  subscribe?(listener: (session: { token: string }) => void): () => void;
}

export interface PlayerControllerOptions {
  media: PlayerMedia;
  engine: PlayerEngine;
  tokens: TokenSource;
  videoId: string;
  profileId: string;
  sink: ProgressSink;
  preferences?: Partial<PlayerPreferences>;
  captions?: CaptionTrack[];
  /** Interface language of the viewer. Picks the default caption track after the profile's caption language. */
  uiLanguage?: string;
  /** Translates player strings. Defaults to the English catalog so the player works without the web app. */
  t?: Translate;
  resume?: Omit<ResumeInput, 'rewind' | 'minSaved'>;
  upNext?: UpNextItem | null;
  /** Skip windows in seconds (M43). They arrive with the page, never as a separate request. */
  markers?: PlayerMarkers;
  chapters?: PlayerChapter[];
  network?: NetworkMonitor;
  page?: PageEvents;
  hints?: NetworkHints;
  dataSaverMaxHeight?: number;
  /** Length of the autoplay countdown. Whole seconds from 5 to 10, anything else is corrected. */
  countdownSeconds?: number;
  /** Asked once when the Next tile shows, never with Data saver on. The host warms the next page with it. */
  prefetchNext?: (item: UpNextItem) => void;
  /** Autoplays in a row with no input. The host keeps it for the session so it survives page changes. */
  autoplayStreak?: { get(): number; set(value: number): void };
  /** AirPlay (R16): builds the native HLS engine used while casting. Without it nothing is offered. */
  createNativeEngine?: () => PlayerEngine;
  /** Opens the device list. Returns false when the browser has none. */
  showAirplayPicker?: () => boolean;
  progressIntervalMs?: number;
  autoplay?: boolean;
  metrics?: MetricsSink;
  telemetry?: PlaybackTelemetry;
  deviceClass?: string;
  onPreferencesChange?: (preferences: PlayerPreferences) => void;
  onNext?: (item: UpNextItem) => void;
  onUnauthorized?: () => void;
  onForbidden?: () => void;
}

const SPINNER_AFTER_MS = 500;
const SLOW_AFTER_MS = 8_000;
const STALL_RECOVERY_MS = 20_000;
const DATA_SAVER_WINDOW_MS = 60_000;
const AUTH_RETRY_WINDOW_MS = 15_000;
/** The Up next strip shows in the last 8 seconds (M52-S04). */
const UP_NEXT_STRIP_SECONDS = 8;
/** Slow readings in a row before the Data saver tip shows (M52-S05). */
const SLOW_READINGS_IN_A_ROW = 3;
/** Tips go away on their own, errors stay until closed (M52-S05). */
const TIP_MS = 8_000;
const COUNTDOWN_MIN = 5;
const COUNTDOWN_MAX = 10;
const STILL_WATCHING_AFTER = 3;

/** Whole seconds from 5 to 10, so a bad site setting cannot make the countdown too short or too long. */
export function clampCountdown(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return COUNTDOWN_MIN;
  return Math.min(COUNTDOWN_MAX, Math.max(COUNTDOWN_MIN, Math.round(value)));
}
const END_GUARD_SECONDS = 0.5;
const SEEK_TIMEOUT_MS = 6_000;
const SEGMENT_SECONDS = 6;

type Listener = () => void;

/**
 * Framework free state machine for one playback session. It owns no DOM: the media element,
 * the streaming engine, the clock sources and the sinks are injected, so every rule in
 * M08 and M11 can be tested with fakes.
 */
export class PlayerController {
  private state: PlayerState;
  private listeners = new Set<Listener>();
  private cleanups: Array<() => void> = [];
  private readonly reporter: ProgressReporter;
  private readonly prefs: PlayerPreferences;
  private readonly tracks: CaptionTrack[];
  private readonly msg: Translate;
  private readonly dataSaverMaxHeight: number;
  private readonly network: NetworkMonitor | undefined;

  private heights: number[] = [];
  private selected: QualitySelection = 'auto';
  private currentHeight: number | null = null;
  private bitrates: number[] = [];

  private loaded = false;
  private firstFrame = false;
  private disposed = false;
  private wasPlaying = false;
  private startedAt = 0;
  private startupMs: number | null = null;
  private errors: string[] = [];

  private spinnerTimer: ReturnType<typeof setTimeout> | null = null;
  private firstFrameTimer: ReturnType<typeof setTimeout> | null = null;
  private slowTimer: ReturnType<typeof setTimeout> | null = null;
  private recoverTimer: ReturnType<typeof setTimeout> | null = null;
  private stallStartedAt: number | null = null;
  private stallAt = 0;
  private rebufferCount = 0;
  private rebufferMs = 0;

  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private toastSeq = 0;
  private countdownTimer: ReturnType<typeof setInterval> | null = null;
  private tileDismissed = false;
  private hintTimer: ReturnType<typeof setTimeout> | null = null;
  private metricsTimer: ReturnType<typeof setInterval> | null = null;

  private refreshing = false;
  private lastRefreshAt = -Infinity;
  private mediaErrors = 0;
  private pendingStop: PlayerErrorKind | null = null;
  private seekTimer: ReturnType<typeof setTimeout> | null = null;

  /** The engine in use now. It changes once, when AirPlay needs native HLS. */
  private engine: PlayerEngine;
  private engineOff: () => void = () => undefined;

  constructor(private readonly o: PlayerControllerOptions) {
    this.engine = o.engine;
    this.msg = o.t ?? defaultMsg;
    this.prefs = { ...DEFAULT_PREFERENCES, ...o.preferences };
    this.tracks = (o.captions ?? []).filter((t) => t.status === 'approved');
    this.dataSaverMaxHeight = o.dataSaverMaxHeight ?? 360;
    this.network = o.network;
    this.reporter = new ProgressReporter({
      sink: o.sink,
      videoId: o.videoId,
      profileId: o.profileId,
      ...(o.progressIntervalMs !== undefined ? { intervalMs: o.progressIntervalMs } : {}),
      isOnline: () => this.network?.isOnline() ?? true,
      onUnauthorized: () => {
        this.setError('session-expired');
        o.onUnauthorized?.();
      },
      onForbidden: () => o.onForbidden?.(),
    });
    const active = this.prefs.captionsOn ? (this.pickTrack()?.id ?? null) : null;
    this.state = {
      phase: 'loading',
      playing: false,
      buffering: false,
      slowNotice: false,
      error: null,
      currentTime: 0,
      duration: Number.NaN,
      bufferedEnd: 0,
      volume: this.prefs.volume,
      muted: this.prefs.muted,
      rate: this.prefs.rate,
      captions: { available: this.tracks.length > 0, tracks: this.tracks, active },
      quality: this.qualityState(),
      toast: null,
      upNext: { tile: false, countdown: null, cancelled: false, stillWatching: false },
      hasAudio: true,
      marker: null,
      chapter: null,
      backOnline: false,
      autoplayNext: this.prefs.autoplayNext,
      hint: null,
      wireless: false,
      retries: 0,
      announce: '',
    };
  }

  // ---- store api ----

  getState = (): PlayerState => this.state;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(patch: Partial<PlayerState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of [...this.listeners]) l();
  }

  // ---- lifecycle ----

  start(): void {
    const { media } = this.o;
    const engine = this.engine;
    this.startedAt = Date.now();
    media.volume = this.prefs.volume;
    media.muted = this.prefs.muted;
    media.playbackRate = this.prefs.rate;
    media.preservesPitch = true;

    for (const ev of [
      'play',
      'playing',
      'pause',
      'ended',
      'waiting',
      'seeked',
      'timeupdate',
      'durationchange',
      'loadedmetadata',
      'canplay',
      'loadeddata',
      'volumechange',
      'progress',
      'error',
    ]) {
      const handler = (e: Event) => this.onMedia(e.type);
      media.addEventListener(ev, handler);
      this.cleanups.push(() => media.removeEventListener(ev, handler));
    }
    this.engineOff = engine.on((e) => this.onEngine(e));
    this.cleanups.push(() => this.engineOff());
    if (this.network)
      this.cleanups.push(this.network.subscribe((online) => this.onNetwork(online)));
    if (this.o.page) {
      this.cleanups.push(
        this.o.page.onVisibility((hidden) => {
          if (hidden) {
            this.tell((t) => t.onHide());
            this.syncProgress();
            void this.reporter.flush('hidden');
          }
        }),
      );
      this.cleanups.push(
        this.o.page.onPageHide(() => {
          this.syncProgress();
          this.reporter.beacon();
        }),
      );
    }
    this.cleanups.push(
      this.o.tokens.subscribe?.((s) => this.engine.setToken(s.token)) ?? (() => undefined),
    );
    if (this.o.metrics) {
      this.metricsTimer = setInterval(() => {
        if (this.state.playing) this.reportMetrics(false);
      }, 60_000);
    }

    const resume = computeStartPosition(this.o.resume ?? {});
    if (resume.resumedFrom !== null) {
      this.toast(
        {
          kind: 'resume',
          message: this.msg('player.resumed', { time: formatClock(resume.resumedFrom) }),
          action: 'start-over',
        },
        8_000,
      );
    }
    this.initialStart = resume.start;
    this.startPending = resume.start > 0;
    if (this.o.markers || this.o.chapters) {
      const patch = this.extrasAt(resume.start, Number.NaN);
      if (Object.keys(patch).length > 0) this.set(patch);
    }

    if (this.network && !this.network.isOnline()) {
      this.setError('offline');
      return;
    }
    this.load();
  }

  private initialStart = 0;

  private load(): void {
    this.loaded = true;
    const { tokens } = this.o;
    const engine = this.engine;
    const lowData = detectLowData(this.o.hints) || this.prefs.dataSaver;
    engine.setToken(tokens.token);
    engine.load({
      src: tokens.masterUrl ?? '',
      startPosition: this.initialStart,
      lowData,
      cap: this.cap(),
    });
    this.firstFrameTimer = setTimeout(() => {
      if (!this.firstFrame && !this.state.error)
        this.set({ buffering: true, announce: this.msg('player.loading') });
    }, SPINNER_AFTER_MS);
    if (this.o.autoplay ?? true) this.play();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.syncProgress();
    this.reporter.beacon();
    this.reporter.dispose();
    this.reportMetrics(true);
    this.clearStall();
    this.clearSeekWatch();
    this.clearCountdown();
    for (const t of [this.firstFrameTimer, this.toastTimer, this.hintTimer]) if (t) clearTimeout(t);
    if (this.metricsTimer) clearInterval(this.metricsTimer);
    for (const c of this.cleanups.splice(0)) c();
    this.engine.destroy();
    this.listeners.clear();
  }

  // ---- commands ----

  play(): void {
    this.set({ backOnline: false });
    void this.o.media.play().catch(() => undefined);
  }

  pause(): void {
    this.o.media.pause();
  }

  toggle(): void {
    if (this.o.media.paused || this.o.media.ended) {
      if (this.o.media.ended) this.replay();
      else this.play();
    } else {
      this.pause();
    }
  }

  seekTo(seconds: number): void {
    const { media } = this.o;
    const d = media.duration;
    const max = Number.isFinite(d) ? d : Infinity;
    const t = Math.min(Math.max(0, seconds), max);
    this.startPending = false;
    media.currentTime = t;
    this.watchSeek(t, 0);
    this.reporter.update(t, d);
    this.set({ currentTime: t });
  }

  /**
   * M08-S03 Error: a seek that never completes is retried once, then falls back to the nearest segment start.
   * The position stays where the viewer asked for it while the engine works.
   */
  private watchSeek(target: number, attempt: 0 | 1): void {
    if (this.seekTimer) clearTimeout(this.seekTimer);
    this.seekTimer = setTimeout(() => {
      this.seekTimer = null;
      if (this.disposed) return;
      const { media } = this.o;
      const engine = this.engine;
      if (attempt === 0) {
        media.currentTime = target;
        engine.recover();
        this.watchSeek(target, 1);
        return;
      }
      const start =
        engine.segmentStart?.(target) ?? Math.floor(target / SEGMENT_SECONDS) * SEGMENT_SECONDS;
      media.currentTime = start;
      this.reporter.update(start, media.duration);
      this.set({ currentTime: start });
      this.notify(this.msg('player.seekFallback'));
    }, SEEK_TIMEOUT_MS);
  }

  private clearSeekWatch(): void {
    if (this.seekTimer) clearTimeout(this.seekTimer);
    this.seekTimer = null;
  }

  seekBy(delta: number): void {
    this.seekTo(this.o.media.currentTime + delta);
  }

  setVolume(value: number): void {
    const v = Math.round(Math.min(1, Math.max(0, value)) * 100) / 100;
    this.o.media.volume = v;
    if (v > 0 && this.o.media.muted) this.o.media.muted = false;
    this.prefs.volume = v;
    this.prefs.muted = this.o.media.muted;
    this.set({ volume: v, muted: this.o.media.muted });
    this.persist();
  }

  adjustVolume(delta: number): void {
    this.setVolume(this.o.media.volume + delta);
  }

  toggleMute(): void {
    const muted = !this.o.media.muted;
    this.o.media.muted = muted;
    this.prefs.muted = muted;
    this.set({ muted });
    this.persist();
  }

  setRate(rate: number): void {
    const nearest = PLAYBACK_RATES.reduce((best, r) =>
      Math.abs(r - rate) < Math.abs(best - rate) ? r : best,
    );
    this.o.media.playbackRate = nearest;
    this.o.media.preservesPitch = true;
    this.prefs.rate = nearest;
    this.set({ rate: nearest });
    this.persist();
  }

  stepRate(direction: -1 | 1): void {
    const i = PLAYBACK_RATES.findIndex((r) => r === this.state.rate);
    const from = i === -1 ? PLAYBACK_RATES.indexOf(1) : i;
    const next = PLAYBACK_RATES[Math.min(PLAYBACK_RATES.length - 1, Math.max(0, from + direction))];
    if (next !== undefined) this.setRate(next);
  }

  selectQuality(selection: QualitySelection): void {
    const cap = this.cap();
    if (typeof selection === 'number' && cap !== null && selection > cap) return;
    this.selected = selection;
    this.engine.setQuality(selection, cap);
    this.set({ quality: this.qualityState() });
  }

  setDataSaver(on: boolean): void {
    this.prefs.dataSaver = on;
    const cap = this.cap();
    if (typeof this.selected === 'number' && cap !== null && this.selected > cap)
      this.selected = 'auto';
    this.engine.setQuality(this.selected, cap);
    this.set({ quality: this.qualityState() });
    this.persist();
  }

  /** The Settings switch (R15). Saved with the other preferences and applied to this video's end at once. */
  setAutoplayNext(on: boolean): void {
    this.prefs.autoplayNext = on;
    this.set({ autoplayNext: on });
    this.persist();
  }

  toggleCaptions(): void {
    if (this.tracks.length === 0) return;
    this.selectCaption(this.state.captions.active ? null : (this.pickTrack()?.id ?? null));
  }

  selectCaption(id: string | null): void {
    const track = id ? this.tracks.find((t) => t.id === id) : undefined;
    if (id && !track) return;
    this.prefs.captionsOn = track !== undefined;
    if (track) this.prefs.captionLanguage = track.language;
    this.set({
      captions: { ...this.state.captions, active: track?.id ?? null },
      announce: track
        ? this.msg('player.captionsOn', { label: track.label })
        : this.msg('player.captionsOff'),
    });
    this.persist();
  }

  captionFailed(id: string): void {
    const english = this.tracks.find((t) => t.language === 'en');
    const failed = this.tracks.find((t) => t.id === id);
    const fellBack = Boolean(failed && failed.language !== 'en' && english);
    if (failed && english && fellBack) {
      this.set({ captions: { ...this.state.captions, active: english.id } });
    }
    this.toast(
      {
        kind: 'error',
        message: fellBack
          ? this.msg('player.captions.fallback')
          : this.msg('player.captionsFailed'),
      },
      null,
    );
  }

  startOver(): void {
    this.dismissToast();
    this.seekTo(0);
    this.syncProgress();
    void this.reporter.flush('manual');
  }

  retry(): void {
    const kind = this.state.error;
    if (!kind || kind === 'unsupported-browser') return;
    const { media } = this.o;
    const engine = this.engine;
    this.set({
      retries: this.state.retries + 1,
      error: null,
      backOnline: false,
      phase: this.firstFrame ? 'ready' : 'loading',
      announce: '',
    });
    if (!this.loaded) {
      this.load();
      return;
    }
    if (kind === 'cannot-play' || kind === 'session-expired') engine.reload(media.currentTime);
    else engine.recover();
    this.armStallRecovery();
    if (this.wasPlaying) this.play();
  }

  /** Show a short message in the toast slot, for example when full screen is refused. */
  notify(message: string, kind: PlayerToast['kind'] = 'info', sticky = false): void {
    this.toast({ kind, message }, sticky || kind === 'error' ? null : TIP_MS);
  }

  dismissToast(): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.set({ toast: null });
  }

  cancelCountdown(): void {
    if (this.state.upNext.countdown === null && !this.state.upNext.tile) return;
    this.clearCountdown();
    this.tileDismissed = true;
    this.set({
      upNext: { ...this.state.upNext, tile: false, countdown: null, cancelled: true },
      announce: this.msg('player.autoplayCancelled'),
    });
  }

  dismissUpNextTile(): void {
    this.cancelCountdown();
  }

  playNext(): void {
    const next = this.o.upNext;
    if (!next) return;
    this.clearCountdown();
    this.o.onNext?.(next);
  }

  replay(): void {
    this.clearCountdown();
    this.tileDismissed = false;
    this.o.media.currentTime = 0;
    this.set({
      phase: 'ready',
      currentTime: 0,
      upNext: { tile: false, countdown: null, cancelled: false, stillWatching: false },
    });
    this.play();
  }

  dispatch(action: ShortcutAction): void {
    switch (action.type) {
      case 'toggle-play':
        this.toggle();
        break;
      case 'seek-by':
        this.seekBy(action.seconds);
        break;
      case 'seek-start':
        this.seekTo(0);
        break;
      case 'seek-end':
        if (Number.isFinite(this.o.media.duration)) this.seekTo(this.o.media.duration - 1);
        break;
      case 'seek-fraction':
        if (Number.isFinite(this.o.media.duration))
          this.seekTo(this.o.media.duration * action.fraction);
        break;
      case 'volume-by':
        this.adjustVolume(action.delta);
        break;
      case 'toggle-mute':
        this.toggleMute();
        break;
      case 'toggle-captions':
        this.toggleCaptions();
        break;
      case 'speed-step':
        this.stepRate(action.direction);
        break;
      case 'skip':
        this.skip();
        break;
      case 'next':
        this.playNext();
        break;
      case 'toggle-fullscreen':
      case 'help':
        // Handled by the view: they need the DOM.
        break;
    }
  }

  /** Wire TokenManager.onFailure here (M08-S21 AC3, M08-S23 AC2). */
  handleSessionFailure(error: SessionError): void {
    if (error.kind === 'gone') this.pendingStop = 'removed';
    else if (error.kind === 'auth') this.pendingStop = 'session-expired';
    this.checkPendingStop();
  }

  // ---- media events ----

  private onMedia(type: string): void {
    const { media } = this.o;
    switch (type) {
      case 'play':
      case 'playing': {
        if (type === 'playing') this.onFirstFrame();
        this.clearStall();
        if (type === 'playing' && this.state.retries !== 0) this.set({ retries: 0 });
        this.reporter.setPlaying(!media.paused);
        this.set({
          playing: !media.paused,
          ...(this.state.error ? {} : { buffering: false, slowNotice: false }),
        });
        this.sync();
        break;
      }
      case 'canplay':
      case 'loadeddata':
        this.onFirstFrame();
        break;
      case 'pause':
        this.tell((t) => t.onPause());
        this.reporter.setPlaying(false);
        this.set({ playing: false });
        if (!media.ended) {
          this.syncProgress();
          void this.reporter.flush('pause');
        }
        break;
      case 'seeked':
        this.clearSeekWatch();
        this.syncProgress();
        void this.reporter.flush('seek');
        this.sync();
        break;
      case 'waiting':
        this.onWaiting();
        break;
      case 'timeupdate':
      case 'progress':
        this.onTime();
        break;
      case 'durationchange':
      case 'loadedmetadata':
      case 'volumechange':
        this.sync();
        break;
      case 'ended':
        this.onEnded();
        break;
      case 'error':
        this.onMediaError();
        break;
    }
  }

  private sync(): void {
    const { media } = this.o;
    this.reporter.update(media.currentTime, media.duration);
    this.set({
      currentTime: media.currentTime,
      duration: media.duration,
      bufferedEnd: this.bufferedEnd(),
      volume: media.volume,
      muted: media.muted,
      ...this.extrasAt(this.markerTime(), media.duration),
    });
  }

  /**
   * Marker and chapter for a time. Returns only the fields that changed, so the state keeps its object
   * identity on ticks inside the same window and the view does not render for them (M43).
   */
  private extrasAt(time: number, duration: number): Partial<PlayerState> {
    const patch: Partial<PlayerState> = {};
    if (!Number.isFinite(time)) return patch;
    for (const kind of [...this.skipped]) {
      const start = this.o.markers?.[kind]?.start;
      if (start !== undefined && time < start) this.skipped.delete(kind);
    }
    let marker = activeMarker(this.o.markers, time, duration, !!this.o.upNext);
    if (marker && this.skipped.has(marker.kind)) marker = null;
    const current = this.state.marker;
    if (marker?.kind !== current?.kind || marker?.nextLesson !== current?.nextLesson) {
      patch.marker = marker;
      if (marker)
        patch.announce = this.msg('player.announce.skipAvailable', {
          label: this.skipLabel(marker),
        });
    }
    const chapter = chapterAt(normalizeChapters(this.o.chapters, duration), time);
    if (
      chapter?.index !== this.state.chapter?.index ||
      chapter?.title !== this.state.chapter?.title
    ) {
      patch.chapter = chapter;
    }
    return patch;
  }

  private skipLabel(marker: { kind: MarkerKind; nextLesson: boolean }): string {
    if (marker.nextLesson) return this.msg('player.skip.next');
    if (marker.kind === 'intro') return this.msg('player.skip.intro');
    if (marker.kind === 'recap') return this.msg('player.skip.recap');
    return this.msg('player.skip.credits');
  }

  private skipped = new Set<MarkerKind>();

  /** True from start until the element reaches the resume point or the viewer seeks. */
  private startPending = false;

  /** While the engine is still seeking to the resume point the element reads 0, which must not clear the button. */
  private markerTime(): number {
    const t = this.o.media.currentTime;
    if (!this.startPending) return t;
    if (t > 0 || this.initialStart <= 0) {
      this.startPending = false;
      return t;
    }
    return this.initialStart;
  }

  /** Skips the active window (M43-S01, S02). Credits with a next title play it, otherwise seek to the end. */
  skip(): void {
    const marker = this.state.marker;
    if (!marker) return;
    const from = this.o.media.currentTime;
    this.skipped.add(marker.kind);
    this.set({ marker: null });
    if (marker.nextLesson && this.o.upNext) {
      this.tell((t) => t.onSkip?.('next', Math.round(from * 1000), Math.round(from * 1000)));
      this.playNext();
      return;
    }
    this.tell((t) =>
      t.onSkip?.(marker.kind, Math.round(from * 1000), Math.round(marker.skipTo * 1000)),
    );
    this.seekTo(marker.skipTo);
    if (!this.state.playing && !this.o.media.ended) this.play();
  }

  private syncProgress(): void {
    this.reporter.update(this.o.media.currentTime, this.o.media.duration);
  }

  private bufferedEnd(): number {
    const { media } = this.o;
    const t = media.currentTime;
    let last = 0;
    for (let i = 0; i < media.buffered.length; i++) {
      const s = media.buffered.start(i);
      const e = media.buffered.end(i);
      last = e;
      if (t >= s - 0.1 && t <= e + 0.1) return e;
    }
    return last;
  }

  private onFirstFrame(): void {
    if (this.firstFrame) return;
    this.firstFrame = true;
    this.startupMs = Date.now() - this.startedAt;
    const startup = this.startupMs;
    this.tell((t) => t.onStartup(startup));
    if (this.firstFrameTimer) clearTimeout(this.firstFrameTimer);
    if (!this.state.error) this.set({ phase: 'ready', buffering: false });
  }

  private onTime(): void {
    const { media } = this.o;
    this.sync();
    if (Number.isFinite(media.currentTime)) {
      const ms = Math.round(media.currentTime * 1000);
      const playing = !media.paused;
      this.tell((t) => t.onTimeUpdate(ms, playing));
    }
    if (this.stallStartedAt !== null && media.currentTime > this.stallAt + 0.1) this.clearStall();
    const remaining = media.duration - media.currentTime;
    const next = this.o.upNext;
    // The strip shows in the last 8 seconds, whatever the credits marker says (M52-S04).
    const inWindow = remaining <= UP_NEXT_STRIP_SECONDS;
    const tile =
      !!next && !this.tileDismissed && Number.isFinite(remaining) && inWindow && remaining > 0;
    if (tile !== this.state.upNext.tile) {
      this.set({ upNext: { ...this.state.upNext, tile } });
      if (tile && next && !this.prefs.dataSaver && !this.prefetched) {
        this.prefetched = true;
        this.o.prefetchNext?.(next);
      }
    }
    this.checkPendingStop();
  }

  private checkPendingStop(): void {
    if (!this.pendingStop || this.state.error) return;
    if (this.bufferedEnd() - this.o.media.currentTime < END_GUARD_SECONDS) {
      const kind = this.pendingStop;
      this.pendingStop = null;
      this.setError(kind);
    }
  }

  private onWaiting(): void {
    if (!this.firstFrame || this.state.error) return;
    if (this.network && !this.network.isOnline()) {
      this.setError('offline');
      return;
    }
    this.checkPendingStop();
    if (this.stallStartedAt !== null) return;
    this.stallStartedAt = Date.now();
    this.stallAt = this.o.media.currentTime;
    this.rebufferCount += 1;
    this.spinnerTimer = setTimeout(
      () => this.set({ buffering: true, announce: this.msg('player.buffering') }),
      SPINNER_AFTER_MS,
    );
    this.slowTimer = setTimeout(() => {
      if (this.selected !== 'auto') {
        // A locked quality cannot drop by itself, so say what the viewer can do (one action: open Quality).
        if (!this.state.hint) {
          this.set({
            hint: { kind: 'locked-quality' },
            announce: this.msg('player.hint.lockedQuality'),
          });
        }
        return;
      }
      this.engine.dropQuality();
      this.set({ slowNotice: true, announce: this.msg('player.slowConnection') });
    }, SLOW_AFTER_MS);
    this.noteStallForDataSaver();
    this.armStallRecovery();
  }

  private stallTimes: number[] = [];
  private dataSaverHinted = false;

  /** Two stalls within a minute on Auto with Data saver off: offer Data saver once per video (L4-11). */
  private noteStallForDataSaver(): void {
    const now = Date.now();
    this.stallTimes = [...this.stallTimes.filter((t) => now - t <= DATA_SAVER_WINDOW_MS), now];
    if (
      this.stallTimes.length < SLOW_READINGS_IN_A_ROW ||
      this.dataSaverHinted ||
      this.prefs.dataSaver ||
      this.selected !== 'auto' ||
      this.state.hint
    )
      return;
    this.dataSaverHinted = true;
    this.set({ hint: { kind: 'data-saver' }, announce: this.msg('player.hint.dataSaver') });
    this.hintTimer = setTimeout(() => this.dismissHint(), TIP_MS);
  }

  /**
   * AirPlay (R16). hls.js feeds the video element through MSE, which Safari cannot hand to a receiver, so the
   * first time the viewer asks the player moves to native HLS at the same time, then shows the device list. If
   * native HLS cannot start, playback stays here with a toast. Never offered until the device spike passes.
   */
  openAirplay(): void {
    const show = this.o.showAirplayPicker;
    if (!show) return;
    if (this.engine.name !== 'native' && this.o.createNativeEngine) {
      if (!this.switchToNative(this.o.createNativeEngine)) return;
    }
    show();
  }

  private switchToNative(create: () => PlayerEngine): boolean {
    const { media, tokens } = this.o;
    const at = media.currentTime;
    const wasPlaying = !media.paused;
    let next: PlayerEngine;
    try {
      next = create();
    } catch {
      this.notify(this.msg('player.airplay.failed'), 'error');
      return false;
    }
    this.engineOff();
    this.engine.destroy();
    this.engine = next;
    this.engineOff = next.on((e) => this.onEngine(e));
    this.heights = [];
    this.currentHeight = null;
    this.selected = 'auto';
    this.set({ quality: this.qualityState() });
    next.setToken(tokens.token);
    next.load({ src: tokens.masterUrl ?? '', startPosition: at, lowData: false, cap: null });
    if (wasPlaying) this.play();
    return true;
  }

  /** From the webkit wireless event: the surface says "Playing on AirPlay" while true. */
  setWireless(on: boolean): void {
    if (this.state.wireless !== on) this.set({ wireless: on });
  }

  dismissHint(): void {
    if (this.hintTimer) clearTimeout(this.hintTimer);
    this.hintTimer = null;
    if (this.state.hint) this.set({ hint: null });
  }

  /** "Turn on" on the Data saver hint: same as the setting, so it follows the profile. */
  enableDataSaver(): void {
    this.setDataSaver(true);
    this.dismissHint();
  }

  private armStallRecovery(): void {
    if (this.recoverTimer) clearTimeout(this.recoverTimer);
    this.recoverTimer = setTimeout(() => {
      if (this.stallStartedAt === null) return;
      this.onNetworkFailure();
    }, STALL_RECOVERY_MS);
  }

  private clearStall(): void {
    if (this.stallStartedAt !== null) {
      this.rebufferMs += Date.now() - this.stallStartedAt;
      this.stallStartedAt = null;
    }
    for (const t of [this.spinnerTimer, this.slowTimer, this.recoverTimer]) if (t) clearTimeout(t);
    this.spinnerTimer = this.slowTimer = this.recoverTimer = null;
    if (!this.disposed && this.state.hint?.kind === 'locked-quality') this.set({ hint: null });
  }

  private onEnded(): void {
    const { media } = this.o;
    this.tell((t) => t.onEnded());
    this.reporter.setPlaying(false);
    this.reporter.update(media.duration, media.duration);
    void this.reporter.flush('ended');
    this.clearStall();
    const stripRan = this.state.upNext.tile;
    this.set({ phase: 'ended', playing: false, buffering: false, slowNotice: false });
    const next = this.o.upNext;
    if (!next || !this.prefs.autoplayNext || this.state.upNext.cancelled) return;
    if ((this.o.autoplayStreak?.get() ?? 0) >= STILL_WATCHING_AFTER) {
      this.set({
        upNext: { tile: false, countdown: null, cancelled: false, stillWatching: true },
      });
      return;
    }
    if (stripRan) {
      // The strip already counted the last seconds down, so the next video starts now.
      const streak = this.o.autoplayStreak;
      streak?.set((streak.get() ?? 0) + 1);
      this.playNext();
      return;
    }
    this.startCountdown();
  }

  /** Any pointer, touch or key input from the viewer means someone is there, so the streak starts again. */
  noteInput(): void {
    if ((this.o.autoplayStreak?.get() ?? 0) !== 0) this.o.autoplayStreak?.set(0);
  }

  /** "Keep watching" on the Still watching card: the viewer is there, so play the next title. */
  keepWatching(): void {
    this.noteInput();
    this.set({ upNext: { ...this.state.upNext, stillWatching: false } });
    this.playNext();
  }

  /** "Stop" on the Still watching card: no navigation, the card keeps Play next and Back. */
  stopAutoplay(): void {
    this.set({ upNext: { ...this.state.upNext, stillWatching: false, cancelled: true } });
  }

  private prefetched = false;

  private startCountdown(): void {
    const seconds = clampCountdown(this.o.countdownSeconds);
    this.clearCountdown();
    this.set({
      upNext: { tile: false, countdown: seconds, cancelled: false, stillWatching: false },
      announce: this.msg('player.nextStarts', { seconds }),
    });
    this.countdownTimer = setInterval(() => {
      const left = (this.state.upNext.countdown ?? 0) - 1;
      if (left <= 0) {
        this.clearCountdown();
        this.set({ upNext: { ...this.state.upNext, countdown: null } });
        const streak = this.o.autoplayStreak;
        streak?.set((streak.get() ?? 0) + 1);
        this.playNext();
        return;
      }
      this.set({ upNext: { ...this.state.upNext, countdown: left } });
    }, 1_000);
  }

  private clearCountdown(): void {
    if (this.countdownTimer) clearInterval(this.countdownTimer);
    this.countdownTimer = null;
  }

  private onMediaError(): void {
    this.errors.push('media');
    this.mediaErrors += 1;
    if (this.mediaErrors === 1) {
      this.engine.dropQuality();
      this.engine.recoverMedia();
      return;
    }
    this.setError('cannot-play');
  }

  // ---- engine and network ----

  private onEngine(e: EngineEvent): void {
    if (e.type === 'levels') {
      this.heights = e.heights;
      this.set({
        quality: this.qualityState(),
        ...(e.audio === undefined ? {} : { hasAudio: e.audio }),
      });
    } else if (e.type === 'level') {
      this.currentHeight = e.height;
      this.tell((t) => t.setHeight(e.height));
      if (e.bitrate) this.bitrates.push(e.bitrate);
      this.set({ quality: this.qualityState() });
    } else {
      this.onEngineError(e.error);
    }
  }

  private onEngineError(err: EngineError): void {
    if (!err.fatal) return;
    this.errors.push(`${err.kind}${err.status ? `:${err.status}` : ''}`);
    this.tell((t) => t.onError(`player.${err.kind}`));
    switch (err.kind) {
      case 'auth':
      case 'forbidden':
        void this.refreshAndReload(err.kind);
        break;
      case 'gone':
        this.setError('removed');
        break;
      case 'network':
        this.onNetworkFailure();
        break;
      case 'media':
        this.onMediaError();
        break;
      case 'unsupported':
        this.setError('unsupported-browser');
        break;
    }
  }

  private onNetworkFailure(): void {
    if (this.network && !this.network.isOnline()) {
      this.setError('offline');
      return;
    }
    if (this.engine.dropQuality()) {
      this.engine.recover();
      this.armStallRecovery();
      return;
    }
    this.setError('connection-lost');
  }

  private async refreshAndReload(kind: 'auth' | 'forbidden'): Promise<void> {
    if (this.refreshing) return;
    const final: PlayerErrorKind = kind === 'auth' ? 'session-expired' : 'removed';
    if (Date.now() - this.lastRefreshAt < AUTH_RETRY_WINDOW_MS) {
      this.setError(final);
      return;
    }
    this.refreshing = true;
    try {
      // Read the intent first: tearing down the engine resets `paused` on a real media element.
      const resumePlayback = this.wantsPlayback();
      const session = await this.o.tokens.refresh();
      this.lastRefreshAt = Date.now();
      this.engine.setToken(session.token);
      this.engine.reload(this.o.media.currentTime);
      if (resumePlayback) this.play();
    } catch (e) {
      const k = e instanceof SessionError ? e.kind : 'network';
      this.setError(
        k === 'auth' ? 'session-expired' : k === 'gone' ? 'removed' : 'connection-lost',
      );
    } finally {
      this.refreshing = false;
    }
  }

  /** True when the viewer is playing, or autoplay is still waiting for the first frame. */
  private wantsPlayback(): boolean {
    if (!this.o.media.paused) return true;
    return !this.firstFrame && (this.o.autoplay ?? true);
  }

  private onNetwork(online: boolean): void {
    if (!online) {
      if (this.state.buffering || this.stallStartedAt !== null) this.setError('offline');
      return;
    }
    void this.reporter.retryPending();
    if (!this.loaded) {
      this.set({ error: null, phase: 'loading', announce: '' });
      this.load();
      return;
    }
    const kind = this.state.error;
    if (kind === 'offline' || kind === 'connection-lost') {
      if (this.wasPlaying) {
        this.retry();
      } else {
        this.set({
          error: null,
          phase: 'ready',
          backOnline: true,
          announce: this.msg('player.backOnlineAnnounce'),
        });
        this.engine.recover();
      }
    }
  }

  // ---- errors, toasts, preferences ----

  private setError(kind: PlayerErrorKind): void {
    if (this.state.error === kind) return;
    if (!this.state.error) this.wasPlaying = !this.o.media.paused;
    this.sync();
    void this.reporter.flush('manual');
    this.clearStall();
    this.clearCountdown();
    if (!this.o.media.paused) this.o.media.pause();
    this.reporter.setPlaying(false);
    this.set({
      phase: 'error',
      error: kind,
      playing: false,
      buffering: false,
      slowNotice: false,
      announce: this.errorAnnounce(kind),
    });
  }

  /** Telemetry is best effort: a failing sink never touches playback. */
  private tell(fn: (t: PlaybackTelemetry) => void): void {
    const sink = this.o.telemetry;
    if (!sink) return;
    try {
      fn(sink);
    } catch {
      // ignore
    }
  }

  private toast(t: Omit<PlayerToast, 'id'>, ms: number | null): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastSeq += 1;
    this.set({ toast: { ...t, id: this.toastSeq } });
    this.toastTimer = ms === null ? null : setTimeout(() => this.set({ toast: null }), ms);
  }

  private persist(): void {
    this.o.onPreferencesChange?.({ ...this.prefs });
  }

  private cap(): number | null {
    return effectiveCap({
      dataSaver: this.prefs.dataSaver,
      dataSaverMaxHeight: this.dataSaverMaxHeight,
    });
  }

  /**
   * The profile's caption language, else the interface language, else English. Never "the first track by
   * position", which would pick whatever language was added first. A video with a single track uses it.
   */
  private errorAnnounce(kind: PlayerErrorKind): string {
    switch (kind) {
      case 'connection-lost':
        return this.msg('player.error.connectionLost.title');
      case 'offline':
        return this.msg('player.error.offline.title');
      case 'session-expired':
        return this.msg('player.error.sessionExpired.title');
      case 'removed':
        return this.msg('player.error.removed.title');
      case 'cannot-play':
        return this.msg('player.error.cannotPlay.title');
      case 'unsupported-browser':
        return this.msg('player.error.unsupportedBrowser.title');
    }
  }

  private pickTrack(): CaptionTrack | undefined {
    const by = (language: string | undefined) =>
      language ? this.tracks.find((t) => t.language === language) : undefined;
    return (
      by(this.prefs.captionLanguage) ??
      by(this.o.uiLanguage) ??
      by('en') ??
      (this.tracks.length === 1 ? this.tracks[0] : undefined)
    );
  }

  private qualityState(): PlayerState['quality'] {
    return {
      menu: buildQualityMenu({
        heights: this.heights,
        selected: this.selected,
        currentHeight: this.currentHeight,
        dataSaver: this.prefs.dataSaver,
        dataSaverMaxHeight: this.dataSaverMaxHeight,
      }),
      selected: this.selected,
      currentHeight: this.currentHeight,
      dataSaver: this.prefs.dataSaver,
    };
  }

  private reportMetrics(final: boolean): void {
    if (!this.o.metrics) return;
    const stalled = this.stallStartedAt !== null ? Date.now() - this.stallStartedAt : 0;
    const avg = this.bitrates.length
      ? this.bitrates.reduce((a, b) => a + b, 0) / this.bitrates.length
      : null;
    this.o.metrics.report({
      startupMs: this.startupMs,
      rebufferCount: this.rebufferCount,
      rebufferMs: this.rebufferMs + stalled,
      errors: [...this.errors],
      averageBitrate: avg,
      deviceClass: this.o.deviceClass ?? 'unknown',
      final,
    });
  }
}
