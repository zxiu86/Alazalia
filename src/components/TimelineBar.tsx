import { Pause, Play, Square } from 'lucide-react';
import {
  buildTimelineSegments,
  type CameraWaypoint,
} from '../studio/cameraPath';
import {
  type ActiveTaskKind,
  type DevAnimTimelineConfig,
} from '../studio/renderQueue';

interface TimelineBarProps {
  visible: boolean;
  waypoints: readonly CameraWaypoint[];
  durationSeconds: number;
  fps: number;
  currentTime: number;
  isPlaying: boolean;
  activeTask: ActiveTaskKind;
  devAnimConfig: DevAnimTimelineConfig;
  onTogglePlay: () => void;
  onStop: () => void;
  onScrub: (timeSeconds: number) => void;
}

export function TimelineBar({
  visible,
  waypoints,
  durationSeconds,
  fps,
  currentTime,
  isPlaying,
  activeTask,
  devAnimConfig,
  onTogglePlay,
  onStop,
  onScrub,
}: TimelineBarProps) {
  if (!visible) return null;

  const safeDuration = Math.max(1, durationSeconds);
  const segments = buildTimelineSegments(waypoints);
  const naturalTotal =
    segments.length > 0 ? segments[segments.length - 1].endTime : safeDuration;

  const stopMarkers = segments.filter((s) => s.kind === 'pause');

  const taskLabel =
    activeTask === 'video-render'
      ? 'جاري الرندر المستقل'
      : activeTask === 'dev-anim-preview'
        ? 'معاينة التطوير'
        : activeTask === 'timeline-preview'
          ? 'معاينة المسار'
          : 'جاهز';

  return (
    <section
      aria-label="الخط الزمني للفيديو"
      className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 w-[95vw] max-w-[920px] rounded-xl border border-[#c5d3be] bg-[#f7faf5]/96 px-3.5 py-2.5 shadow-[0_8px_24px_rgba(31,43,30,0.14)] flex flex-col gap-2"
    >
      <div className="flex items-center justify-between gap-3 flex-wrap sm:flex-nowrap">
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={activeTask === 'video-render' || waypoints.length < 2}
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'إيقاف مؤقت للمعاينة' : 'تشغيل معاينة المسار'}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#4f7245] hover:bg-[#43633a] disabled:opacity-50 text-white px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            {isPlaying ? (
              <>
                <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                <span>إيقاف مؤقت</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
                <span>معاينة المسار</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={activeTask === 'video-render'}
            onClick={onStop}
            aria-label="إيقاف المعاينة وتحرير الكاميرا"
            className="inline-flex items-center gap-1 rounded-lg bg-[#ebf1e7] hover:bg-[#dfe8d9] disabled:opacity-50 text-[#2a3927] px-2.5 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Square className="w-3.5 h-3.5" aria-hidden="true" />
            <span>تحرير الكاميرا</span>
          </button>
        </div>

        <div className="relative flex-1 min-w-[180px] flex flex-col gap-1">
          {/* Visual track showing stops and optional dev animation span */}
          <div className="relative h-2 rounded-full bg-[#e0e9db] overflow-hidden">
            {devAnimConfig.enabled && (
              <div
                title="نطاق أنيميشن التطوير"
                className="absolute top-0 bottom-0 bg-[#c8a86b]/70"
                style={{
                  left: `${Math.min(100, (devAnimConfig.startTime / safeDuration) * 100)}%`,
                  width: `${Math.min(100, (devAnimConfig.duration / safeDuration) * 100)}%`,
                }}
              />
            )}
            {stopMarkers.map((stop, idx) => {
              const leftPct =
                naturalTotal > 0 ? (stop.startTime / naturalTotal) * 100 : 0;
              const widthPct =
                naturalTotal > 0 ? (stop.duration / naturalTotal) * 100 : 0;
              return (
                <div
                  key={`${stop.waypointIndex}-${idx}`}
                  title={`توقف ${stop.duration}ث`}
                  className="absolute top-0 bottom-0 bg-[#4f7245]/55"
                  style={{
                    left: `${Math.min(100, leftPct)}%`,
                    width: `${Math.max(1.5, Math.min(100, widthPct))}%`,
                  }}
                />
              );
            })}
          </div>

          <input
            type="range"
            aria-label="مؤشر الخط الزمني"
            disabled={activeTask === 'video-render'}
            min={0}
            max={safeDuration}
            step={1 / fps}
            value={Math.min(safeDuration, currentTime)}
            onChange={(e) => onScrub(Number(e.target.value))}
            className="w-full accent-[#4f7245] cursor-pointer h-3"
          />
        </div>

        <div className="flex items-center gap-3 text-xs shrink-0 font-mono tabular-nums text-[#2c3d29]">
          <span>
            {currentTime.toFixed(1)}s / {safeDuration.toFixed(1)}s
          </span>
          <span className="font-sans text-[11px] font-semibold text-[#546650]">
            {fps} FPS · {taskLabel}
          </span>
        </div>
      </div>
    </section>
  );
}
