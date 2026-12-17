import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  ListVideo,
  RotateCcw,
  WifiOff,
  X,
} from 'lucide-react';
import type { ResourceAssignment, ResourceProgress } from '../domain/types';
import {
  appendPlaybackSample,
  computeAssignmentCompletion,
  mergeIntervals,
  type Interval,
} from '../domain/playback/watchedIntervals';
import {
  resetResourceProgress,
  saveResourcePlaybackProgress,
  setResourceManualOverride,
  updateSyncedPreferences,
} from '../storage/repositories/academicRepo';
import { Ltr } from '../ui/Primitives';
import {
  isValidYouTubeVideoId,
  safeYouTubeEmbedHost,
} from '../domain/security/urlValidation';

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        config: {
          host?: string;
          videoId: string;
          playerVars?: Record<string, number | string>;
          events?: {
            onReady?: (event: { target: YTPlayerInstance }) => void;
            onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
            onError?: (event: { data: number }) => void;
          };
        },
      ) => YTPlayerInstance;
      PlayerState?: {
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YTPlayerInstance {
  destroy?: () => void;
  getCurrentTime?: () => number;
  getDuration?: () => number;
  getPlaybackRate?: () => number;
  setPlaybackRate?: (rate: number) => void;
  seekTo?: (seconds: number, allowSeekAhead?: boolean) => void;
}

const SPEED_OPTIONS = [1, 1.25, 1.5, 1.75, 2] as const;

let ytApiPromise: Promise<void> | null = null;

function loadYouTubeIframeApi(): Promise<void> {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'));
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      reject(new Error('YouTube player script timed out'));
    }, 10000);

    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeout);
      prevReady?.();
      resolve();
    };

    const existingScript = document.querySelector('script[src*="youtube.com/iframe_api"]');
    if (!existingScript) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        window.clearTimeout(timeout);
        ytApiPromise = null;
        reject(new Error('Unable to load YouTube IFrame API'));
      };
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

function formatClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

interface YouTubeStudyPlayerProps {
  courseInstanceId: string;
  assignment: ResourceAssignment;
  progress: ResourceProgress | undefined;
  initialStartSeconds: number;
  embedHost: string;
  playbackSpeed: 1 | 1.25 | 1.5 | 1.75 | 2;
  lang: 'en' | 'he';
  onClose: () => void;
}

export function YouTubeStudyPlayer({
  courseInstanceId,
  assignment,
  progress,
  initialStartSeconds,
  embedHost,
  playbackSpeed,
  lang,
  onClose,
}: YouTubeStudyPlayerProps) {
  const rawVideoId = assignment.currentTarget.youtubeVideoId;
  const videoId = isValidYouTubeVideoId(rawVideoId) ? rawVideoId : null;
  const safeHost = safeYouTubeEmbedHost(embedHost);
  const containerId = useId();
  const hostElRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);

  const pendingIntervalsRef = useRef<Interval[]>([]);
  const lastSampleTimeRef = useRef<number | null>(null);
  const lastResumeRef = useRef<number>(initialStartSeconds);
  const discoveredDurationRef = useRef<number | null>(null);
  const isPlayingRef = useRef(false);

  const [currentSeconds, setCurrentSeconds] = useState(initialStartSeconds);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );

  const completion = useMemo(
    () => computeAssignmentCompletion(assignment.currentTarget, progress),
    [assignment.currentTarget, progress],
  );

  const flushPlaybackProgress = useCallback(async () => {
    const intervalsToSave = mergeIntervals(pendingIntervalsRef.current);
    const resume = Math.max(0, Math.floor(lastResumeRef.current));
    const discoveredDur = discoveredDurationRef.current;

    if (intervalsToSave.length === 0 && resume === (progress?.resumeSeconds ?? 0)) {
      return;
    }

    pendingIntervalsRef.current = [];
    try {
      await saveResourcePlaybackProgress({
        courseInstanceId,
        assignmentId: assignment.id,
        targetRevisionId: assignment.currentTarget.targetRevisionId,
        newIntervals: intervalsToSave,
        resumeSeconds: resume,
        discoveredDurationSeconds: discoveredDur,
      });
    } catch {
      // Non-fatal; local DB remains intact
    }
  }, [
    courseInstanceId,
    assignment.id,
    assignment.currentTarget.targetRevisionId,
    progress?.resumeSeconds,
  ]);

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Load and mount YouTube IFrame API player
  useEffect(() => {
    if (!videoId || isOffline) return;
    let cancelled = false;
    setPlayerError(null);

    loadYouTubeIframeApi()
      .then(() => {
        if (cancelled || !hostElRef.current || !window.YT?.Player) return;
        const mountDiv = document.createElement('div');
        mountDiv.id = `yt-player-${containerId}`;
        mountDiv.className = 'h-full w-full';
        hostElRef.current.replaceChildren();
        hostElRef.current.appendChild(mountDiv);

        const startSec = Math.max(
          0,
          Math.floor(
            initialStartSeconds > 0
              ? initialStartSeconds
              : progress?.resumeSeconds || assignment.currentTarget.startSeconds || 0,
          ),
        );
        lastResumeRef.current = startSec;
        setCurrentSeconds(startSec);

        const playerVars: Record<string, number | string> = {
          rel: 0,
          modestbranding: 1,
          start: startSec,
        };
        if (assignment.currentTarget.endSeconds && assignment.currentTarget.endSeconds > startSec) {
          playerVars.end = Math.floor(assignment.currentTarget.endSeconds);
        }

        const instance = new window.YT.Player(mountDiv, {
          host: safeHost,
          videoId,
          playerVars,
          events: {
            onReady: (ev) => {
              if (cancelled) return;
              try {
                ev.target.setPlaybackRate?.(playbackSpeed);
                const dur = ev.target.getDuration?.();
                if (typeof dur === 'number' && Number.isFinite(dur) && dur > 5) {
                  discoveredDurationRef.current = dur;
                }
              } catch {
                // Ignore playback rate restriction on certain devices
              }
            },
            onStateChange: (ev) => {
              const states = window.YT?.PlayerState;
              const playing = states ? ev.data === states.PLAYING : ev.data === 1;
              isPlayingRef.current = playing;
              const nowSec = ev.target.getCurrentTime?.() ?? lastResumeRef.current;
              if (Number.isFinite(nowSec)) {
                lastResumeRef.current = nowSec;
                setCurrentSeconds(Math.floor(nowSec));
              }
              if (playing) {
                lastSampleTimeRef.current = nowSec;
              } else {
                lastSampleTimeRef.current = null;
                void flushPlaybackProgress();
              }
            },
            onError: (ev) => {
              if (cancelled) return;
              if (ev.data === 100) {
                setPlayerError(
                  lang === 'he'
                    ? 'הסרטון הוסר או הוגדר כפרטי ב-YouTube. ניתן לתקן את הקישור או להחליף סרטון.'
                    : 'This video was removed or set to private on YouTube. Use "Repair link" to attach an updated video.',
                );
              } else if (ev.data === 101 || ev.data === 150) {
                setPlayerError(
                  lang === 'he'
                    ? 'בעל הסרטון חסם הטמעה חיצונית. ניתן לצפות ישירות ב-YouTube.'
                    : 'The video owner disabled embedding. Use "Open on YouTube" to watch directly.',
                );
              } else if (ev.data === 2) {
                setPlayerError(
                  lang === 'he'
                    ? 'מזהה הסרטון אינו תקין. נסה לתקן את הקישור.'
                    : 'Invalid YouTube video ID. Use "Repair link" to replace the URL.',
                );
              } else {
                setPlayerError(
                  lang === 'he'
                    ? 'לא ניתן לטעון את הנגן המוטמע כרגע. ניתן לפתוח ב-YouTube.'
                    : 'Embedded player could not load right now. Use "Open on YouTube" directly.',
                );
              }
            },
          },
        });
        playerRef.current = instance;
      })
      .catch(() => {
        if (!cancelled) {
          setPlayerError(
            lang === 'he'
              ? 'YouTube לא נטען כרגע — פתחו ישירות ב-YouTube.'
              : 'YouTube embed could not load — open directly on YouTube.',
          );
        }
      });

    return () => {
      cancelled = true;
      isPlayingRef.current = false;
      void flushPlaybackProgress();
      try {
        playerRef.current?.destroy?.();
      } catch {
        // Ignore teardown error
      }
      playerRef.current = null;
    };
  }, [
    videoId,
    safeHost,
    initialStartSeconds,
    isOffline,
    containerId,
    assignment.currentTarget.startSeconds,
    assignment.currentTarget.endSeconds,
    lang,
  ]);

  // Apply playback speed updates live
  useEffect(() => {
    try {
      playerRef.current?.setPlaybackRate?.(playbackSpeed);
    } catch {
      // Ignore if player not ready yet
    }
  }, [playbackSpeed]);

  // Continuous 2-second watched-interval sampling while playing
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (!isPlayingRef.current || !playerRef.current) return;
      const cur = playerRef.current.getCurrentTime?.();
      if (typeof cur !== 'number' || !Number.isFinite(cur)) return;
      const rate = playerRef.current.getPlaybackRate?.() ?? playbackSpeed;
      const dur = playerRef.current.getDuration?.();
      if (typeof dur === 'number' && Number.isFinite(dur) && dur > 5) {
        discoveredDurationRef.current = dur;
      }

      if (lastSampleTimeRef.current !== null) {
        pendingIntervalsRef.current = appendPlaybackSample(
          pendingIntervalsRef.current,
          lastSampleTimeRef.current,
          cur,
          rate,
        );
      }
      lastSampleTimeRef.current = cur;
      lastResumeRef.current = cur;
      setCurrentSeconds(Math.floor(cur));
    }, 2000);

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        void flushPlaybackProgress();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [playbackSpeed, flushPlaybackProgress]);

  if (!videoId) return null;

  const seekTo = (sec: number) => {
    const clean = Math.max(0, Math.floor(sec));
    lastSampleTimeRef.current = null; // Reset sample anchor so seek jump is never counted as watched
    lastResumeRef.current = clean;
    setCurrentSeconds(clean);
    try {
      playerRef.current?.seekTo?.(clean, true);
    } catch {
      // Ignore if player not ready
    }
  };

  const youtubeWatchUrl = `https://www.youtube.com/watch?v=${videoId}${currentSeconds > 0 ? `&t=${currentSeconds}s` : ''}`;
  const watchedPct =
    completion.watchedRatio !== null ? Math.round(completion.watchedRatio * 100) : null;

  return (
    <section className="rounded-lg border border-[#F4F3EF]/[0.1] bg-[#111419] overflow-hidden">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-[#F4F3EF]/[0.08] text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-medium text-[#F4F3EF] truncate">{assignment.title}</span>
          {watchedPct !== null && (
            <span className="font-mono text-[11px] text-[#C8FF2E] tabular-nums shrink-0">
              {watchedPct}% {lang === 'he' ? 'נצפה' : 'watched'}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Speed selector */}
          <div className="inline-flex items-center rounded-md border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] p-0.5">
            {SPEED_OPTIONS.map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => void updateSyncedPreferences({ defaultPlaybackSpeed: sp })}
                className={`rounded-[3px] px-1.5 py-0.5 text-[11px] font-mono cursor-pointer transition-colors ${
                  playbackSpeed === sp
                    ? 'bg-[#C8FF2E] text-[#080A04] font-semibold'
                    : 'text-[#A9A8A1] hover:text-[#F4F3EF]'
                }`}
              >
                {sp}x
              </button>
            ))}
          </div>

          <a
            href={youtubeWatchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-md border border-[#F4F3EF]/[0.1] bg-[#0A0C0F] px-2.5 py-1 text-[#C8FF2E] hover:bg-[#161A21]"
          >
            <span>{lang === 'he' ? 'פתיחה ב-YouTube' : 'Open on YouTube'}</span>
            {currentSeconds > 0 && (
              <Ltr className="text-[11px] text-[#38BDF8]">
                @{formatClock(currentSeconds)}
              </Ltr>
            )}
            <ExternalLink className="h-3 w-3" />
          </a>

          <button
            type="button"
            onClick={() => {
              void flushPlaybackProgress();
              onClose();
            }}
            aria-label="Close video player"
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[#A9A8A1] hover:text-[#F4F3EF] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Video Surface */}
      <div className="aspect-video w-full bg-black relative">
        {isOffline || playerError ? (
          <div className="h-full w-full flex flex-col items-center justify-center p-6 text-center space-y-3 bg-[#08090B]">
            {isOffline ? (
              <WifiOff className="h-8 w-8 text-[#A9A8A1]" />
            ) : (
              <ExternalLink className="h-8 w-8 text-[#C8FF2E]" />
            )}
            <p className="text-sm text-[#F4F3EF] max-w-md">
              {isOffline
                ? lang === 'he'
                  ? 'אין חיבור לאינטרנט — YouTube אינו זמין אופליין, אך ניתן להמשיך לעדכן שליטה ותרגול.'
                  : 'You are offline — YouTube playback requires an internet connection, while mastery & practice remain fully available offline.'
                : playerError}
            </p>
            <a
              href={youtubeWatchUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md bg-[#C8FF2E] px-4 py-2 text-xs font-semibold text-[#080A04] hover:bg-[#D6FF5C]"
            >
              <span>{lang === 'he' ? 'פתיחה ישירה ב-YouTube' : 'Open on YouTube'}</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        ) : (
          <div ref={hostElRef} className="h-full w-full" />
        )}
      </div>

      {/* Playback Status & Manual Override Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-t border-[#F4F3EF]/[0.08] bg-[#0C0E12] text-xs">
        <div className="flex flex-wrap items-center gap-3 text-[#A9A8A1]">
          <span className="inline-flex items-center gap-1 font-mono tabular-nums">
            <Clock className="h-3.5 w-3.5" />
            <Ltr>
              {formatClock(completion.watchedSeconds)}
              {completion.effectiveDurationSeconds
                ? ` / ${formatClock(completion.effectiveDurationSeconds)}`
                : ''}
            </Ltr>
          </span>
          <span
            className={
              completion.isComplete ? 'text-[#C8FF2E] font-medium' : 'text-[#A9A8A1]'
            }
          >
            {completion.source === 'manual_complete'
              ? lang === 'he'
                ? 'סומן ידנית כהושלם'
                : 'Marked complete manually'
              : completion.source === 'manual_incomplete'
                ? lang === 'he'
                  ? 'סומן ידנית כלא הושלם'
                  : 'Marked incomplete manually'
                : completion.source === 'watched_threshold'
                  ? lang === 'he'
                    ? 'הושלם (90%+ צפייה)'
                    : 'Auto-completed (90%+ watched)'
                  : lang === 'he'
                    ? 'צפייה מתועדת אוטומטית (אינה מעלה שליטה)'
                    : 'Watch intervals tracked automatically (never alters mastery)'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              void setResourceManualOverride(
                courseInstanceId,
                assignment.id,
                assignment.currentTarget.targetRevisionId,
                completion.isComplete ? 'manual_incomplete' : 'manual_complete',
              )
            }
            className="inline-flex items-center gap-1 rounded-md border border-[#F4F3EF]/[0.1] bg-[#161A21] px-2.5 py-1 text-[#F4F3EF] hover:border-[#C8FF2E]/45 cursor-pointer"
          >
            <CheckCircle2 className="h-3.5 w-3.5 text-[#C8FF2E]" />
            <span>
              {completion.isComplete
                ? lang === 'he'
                  ? 'סמן כלא הושלם'
                  : 'Mark Incomplete'
                : lang === 'he'
                  ? 'סמן כהושלם'
                  : 'Mark Complete'}
            </span>
          </button>
          <button
            type="button"
            onClick={() =>
              void resetResourceProgress(
                courseInstanceId,
                assignment.id,
                assignment.currentTarget.targetRevisionId,
              )
            }
            className="inline-flex items-center gap-1 rounded-md border border-[#F4F3EF]/[0.1] bg-[#161A21] px-2.5 py-1 text-[#A9A8A1] hover:text-[#F4F3EF] cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
            <span>{lang === 'he' ? 'איפוס צפייה' : 'Reset'}</span>
          </button>
        </div>
      </div>

      {/* Clickable Chapters (when present) */}
      {assignment.currentTarget.chapters.length > 0 && (
        <div className="px-4 py-3 border-t border-[#F4F3EF]/[0.08] bg-[#0A0C0F] space-y-2">
          <div className="flex items-center gap-1.5 signal-kicker">
            <ListVideo className="h-3.5 w-3.5" />
            <span>{lang === 'he' ? 'פרקי הסרטון' : 'Chapters'}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {assignment.currentTarget.chapters.map((ch, idx) => (
              <button
                key={`${ch.timeSeconds}-${idx}`}
                type="button"
                onClick={() => seekTo(ch.timeSeconds)}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#F4F3EF]/[0.1] bg-[#111419] px-2.5 py-1 text-xs text-[#F4F3EF] hover:border-[#C8FF2E]/50 cursor-pointer"
              >
                <Ltr className="text-[11px] text-[#C8FF2E]">
                  {formatClock(ch.timeSeconds)}
                </Ltr>
                <span>{lang === 'he' && ch.titleHe ? ch.titleHe : ch.title}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
