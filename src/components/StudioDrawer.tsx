import {
  Camera,
  Download,
  Film,
  MapPin,
  MoveVertical,
  Play,
  Plus,
  RotateCcw,
  Route,
  Sparkles,
  Square,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { type CameraControlMode, type CameraSnapshot } from '../world/camera';
import { DISTRICTS, ROADS } from '../world/config';
import { type AzaliaWorldStateData, type RoadTier } from '../world/worldState';
import {
  type CameraWaypoint,
  type WaypointEasing,
} from '../studio/cameraPath';
import {
  RENDER_QUALITY_SPECS,
  VIDEO_RESOLUTIONS,
  type ActiveTaskKind,
  type RenderJobItem,
  type RenderQualityId,
  type VideoRenderSettings,
  type VideoResolutionId,
} from '../studio/renderQueue';

export type StudioTabId = 'development' | 'camera' | 'path' | 'render';

interface StudioDrawerProps {
  open: boolean;
  activeTab: StudioTabId;
  onTabChange: (tab: StudioTabId) => void;
  onClose: () => void;

  // Task Coordinator
  activeTask: ActiveTaskKind;
  taskNotice: string | null;

  // World State & Development Animation
  worldState: AzaliaWorldStateData;
  devPreviewRoadId: string | null;
  devPreviewProgress: number;
  devPreviewDuration: number;
  onDevPreviewDurationChange: (seconds: number) => void;
  onPlayRoadPreview: (roadId: string) => void;
  onStopRoadPreview: () => void;
  onSetRoadTier: (roadId: string, tier: RoadTier) => void;

  // Camera Studio
  cameraSnapshot: CameraSnapshot;
  cameraMode: CameraControlMode;
  moveSpeed: number;
  rotationSpeed: number;
  precisionStop: boolean;
  onCameraModeChange: (mode: CameraControlMode) => void;
  onMoveSpeedChange: (speed: number) => void;
  onRotationSpeedChange: (speed: number) => void;
  onPrecisionStopChange: (enabled: boolean) => void;
  onCameraHeightChange: (y: number) => void;
  onFovChange: (fov: number) => void;
  onNudgeCamera: (dxLocal: number, dyWorld: number, dzLocal: number) => void;

  // Camera Path
  waypoints: readonly CameraWaypoint[];
  pathNaturalDuration: number;
  onCaptureWaypoint: () => void;
  onLoadSampleTour: () => void;
  onClearWaypoints: () => void;
  onUpdateWaypoint: (id: string, patch: Partial<CameraWaypoint>) => void;
  onOverwriteWaypointFromCamera: (id: string) => void;
  onJumpToWaypoint: (id: string) => void;
  onDeleteWaypoint: (id: string) => void;

  // Video Render & Queue
  renderSettings: VideoRenderSettings;
  onUpdateRenderSettings: (patch: Partial<VideoRenderSettings>) => void;
  onSyncDurationToPath: () => void;
  renderQueue: readonly RenderJobItem[];
  onStartOrQueueRender: () => void;
  onCancelRenderJob: (jobId: string) => void;
  onRemoveRenderJob: (jobId: string) => void;
}

const TABS: Array<{ id: StudioTabId; label: string }> = [
  { id: 'development', label: 'التطوير' },
  { id: 'camera', label: 'الكاميرا' },
  { id: 'path', label: 'المسار' },
  { id: 'render', label: 'الفيديو' },
];

function getRoadTitle(roadId: string, districtId: string): string {
  const district = DISTRICTS.find((d) => d.id === districtId);
  if (district) {
    return `طريق ${district.nameAr}`;
  }
  return roadId;
}

export function StudioDrawer(props: StudioDrawerProps) {
  if (!props.open) return null;

  const isRendering = props.activeTask === 'video-render';

  return (
    <aside
      aria-label="استوديو التطوير والتصوير السينمائي"
      className="absolute top-16 left-3 sm:left-5 bottom-24 z-20 w-[92vw] max-w-[368px] flex flex-col rounded-xl border border-[#c5d3be] bg-[#f7faf5]/96 text-[#1e2c1c] shadow-[0_12px_32px_rgba(31,43,30,0.16)] overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-[#dbe5d5]">
        <div className="flex items-center gap-2 min-w-0">
          <Film className="w-4 h-4 text-[#45683c] shrink-0" aria-hidden="true" />
          <h2 className="text-sm font-bold truncate">استوديو الأزلية</h2>
        </div>
        <button
          type="button"
          onClick={props.onClose}
          aria-label="إغلاق استوديو التصوير"
          className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-[#455641] hover:bg-[#e5ede0] cursor-pointer focus-visible:outline-2 focus-visible:outline-[#4c7143]"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Segmented Tabs */}
      <div
        role="tablist"
        aria-label="أقسام الاستوديو"
        className="grid grid-cols-4 gap-1 p-1.5 bg-[#ebf1e7] border-b border-[#dbe5d5]"
      >
        {TABS.map((tab) => {
          const active = props.activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => props.onTabChange(tab.id)}
              className={`py-2 px-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#4c7143] ${
                active
                  ? 'bg-[#4f7245] text-white shadow-xs'
                  : 'text-[#2e3f2b] hover:bg-[#dfe8d9]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Task Exclusion Notice */}
      {props.taskNotice && (
        <div
          role="status"
          className="px-3.5 py-2 text-xs font-medium bg-[#f3ead6] text-[#5c4314] border-b border-[#e5d6b8]"
        >
          {props.taskNotice}
        </div>
      )}

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
        {/* TAB 1: DEVELOPMENT & ANIMATION */}
        {props.activeTab === 'development' && (
          <div className="space-y-3.5">
            <div className="space-y-1">
              <h3 className="text-xs font-bold text-[#2f422b]">
                أنيميشن التطوير المستقل وحالة العالم
              </h3>
              <p className="text-xs text-[#546650] leading-relaxed">
                عاين أنيميشن التطوير (غبار متجه على المسار وظهور الطريق الحجري تدريجياً) دون تغيير الحالة المحفوظة، أو احفظ الترقية فعلياً في العالم.
              </p>
            </div>

            <div className="rounded-lg border border-[#d6e1d0] bg-white/80 p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="dev-anim-dur" className="font-semibold text-[#2d3e29]">
                  مدة أنيميشن التطوير
                </label>
                <span className="font-mono tabular-nums text-[#465b41]">
                  {props.devPreviewDuration.toFixed(1)} ث
                </span>
              </div>
              <input
                id="dev-anim-dur"
                type="range"
                min={2.0}
                max={8.0}
                step={0.5}
                value={props.devPreviewDuration}
                onChange={(e) =>
                  props.onDevPreviewDurationChange(Number(e.target.value))
                }
                className="w-full accent-[#4f7245] cursor-pointer"
              />
            </div>

            {props.devPreviewRoadId && (
              <div className="rounded-lg border border-[#c7d7bf] bg-[#edf4e9] p-3 space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span>جاري معاينة التطوير</span>
                  <span className="font-mono tabular-nums">
                    {Math.round(props.devPreviewProgress * 100)}%
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-[#d2dfcb] overflow-hidden">
                  <div
                    className="h-full bg-[#4f7245] transition-all duration-75"
                    style={{ width: `${Math.round(props.devPreviewProgress * 100)}%` }}
                  />
                </div>
                <button
                  type="button"
                  onClick={props.onStopRoadPreview}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#b8c8b0] bg-white px-3 py-1.5 text-xs font-semibold text-[#2d3e29] hover:bg-[#f2f6ef] cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>إيقاف واستعادة حالة العالم</span>
                </button>
              </div>
            )}

            <div className="space-y-2.5">
              {ROADS.map((road) => {
                const tier = props.worldState.roads[road.id] ?? 'dirt';
                const isStone = tier === 'stone';
                const isPreviewingThis = props.devPreviewRoadId === road.id;

                return (
                  <div
                    key={road.id}
                    className="rounded-lg border border-[#d6e1d0] bg-white/85 p-3 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#1e2c1c] truncate">
                          {getRoadTitle(road.id, road.districtId)}
                        </div>
                        <div className="text-[11px] text-[#566852]">
                          الحالة المحفوظة:{' '}
                          <span className="font-semibold text-[#33492e]">
                            {isStone ? 'طريق حجري مطوّر' : 'طريق ترابي أصلي'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isRendering}
                        onClick={() => props.onPlayRoadPreview(road.id)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#ebf1e7] hover:bg-[#dfe8d9] disabled:opacity-50 px-2.5 py-2 text-xs font-semibold text-[#2a3927] cursor-pointer whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {isPreviewingThis ? 'يعمل الآن' : 'معاينة الأنيميشن'}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={isRendering}
                        onClick={() =>
                          props.onSetRoadTier(road.id, isStone ? 'dirt' : 'stone')
                        }
                        className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap ${
                          isStone
                            ? 'border border-[#c9d6c3] bg-white text-[#3d4f39] hover:bg-[#f2f6ef]'
                            : 'bg-[#4f7245] text-white hover:bg-[#43633a]'
                        }`}
                      >
                        <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{isStone ? 'إرجاع لترابي' : 'تطوير إلى حجري'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 2: CAMERA STUDIO */}
        {props.activeTab === 'camera' && (
          <div className="space-y-3.5">
            <div className="space-y-1.5">
              <span className="block text-xs font-bold text-[#2f422b]">
                نمط التحكم المباشر
              </span>
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#ebf1e7] rounded-lg">
                <button
                  type="button"
                  onClick={() => props.onCameraModeChange('orbit')}
                  className={`py-2 px-2 rounded-md text-xs font-semibold cursor-pointer ${
                    props.cameraMode === 'orbit'
                      ? 'bg-white text-[#1e2c1c] shadow-xs'
                      : 'text-[#445640]'
                  }`}
                >
                  دوران حول نقطة
                </button>
                <button
                  type="button"
                  onClick={() => props.onCameraModeChange('free')}
                  className={`py-2 px-2 rounded-md text-xs font-semibold cursor-pointer ${
                    props.cameraMode === 'free'
                      ? 'bg-white text-[#1e2c1c] shadow-xs'
                      : 'text-[#445640]'
                  }`}
                >
                  تحكم حر (WASD)
                </button>
              </div>
              <p className="text-[11px] text-[#566852]">
                استخدم مفاتيح WASD أو الأسهم للحركة، و Q/E للخفض والرفع، مع توقف فوري عند الترك.
              </p>
            </div>

            <label className="flex items-center justify-between gap-2 rounded-lg border border-[#d6e1d0] bg-white/85 px-3 py-2.5 cursor-pointer">
              <span className="text-xs font-semibold text-[#2a3927]">
                توقف دقيق بدون انزلاق بعد الترك
              </span>
              <input
                type="checkbox"
                checked={props.precisionStop}
                onChange={(e) => props.onPrecisionStopChange(e.target.checked)}
                className="w-4 h-4 accent-[#4f7245]"
              />
            </label>

            <div className="rounded-lg border border-[#d6e1d0] bg-white/85 p-3 space-y-3">
              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <label htmlFor="cam-move-speed" className="font-semibold">
                    سرعة الحركة
                  </label>
                  <span className="font-mono tabular-nums text-[#465b41]">
                    {props.moveSpeed} م/ث
                  </span>
                </div>
                <input
                  id="cam-move-speed"
                  type="range"
                  min={6}
                  max={60}
                  step={2}
                  value={props.moveSpeed}
                  onChange={(e) => props.onMoveSpeedChange(Number(e.target.value))}
                  className="w-full accent-[#4f7245] cursor-pointer"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <label htmlFor="cam-rot-speed" className="font-semibold">
                    سرعة الدوران
                  </label>
                  <span className="font-mono tabular-nums text-[#465b41]">
                    {props.rotationSpeed.toFixed(2)}×
                  </span>
                </div>
                <input
                  id="cam-rot-speed"
                  type="range"
                  min={0.2}
                  max={1.4}
                  step={0.05}
                  value={props.rotationSpeed}
                  onChange={(e) =>
                    props.onRotationSpeedChange(Number(e.target.value))
                  }
                  className="w-full accent-[#4f7245] cursor-pointer"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <label htmlFor="cam-height" className="font-semibold">
                    ارتفاع الكاميرا (Y)
                  </label>
                  <span className="font-mono tabular-nums text-[#465b41]">
                    {props.cameraSnapshot.position.y.toFixed(1)} م
                  </span>
                </div>
                <input
                  id="cam-height"
                  type="range"
                  min={2}
                  max={120}
                  step={0.5}
                  value={Math.min(120, Math.max(2, props.cameraSnapshot.position.y))}
                  onChange={(e) => props.onCameraHeightChange(Number(e.target.value))}
                  className="w-full accent-[#4f7245] cursor-pointer"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <label htmlFor="cam-fov" className="font-semibold">
                    زاوية العدسة (FOV)
                  </label>
                  <span className="font-mono tabular-nums text-[#465b41]">
                    {props.cameraSnapshot.fov}°
                  </span>
                </div>
                <input
                  id="cam-fov"
                  type="range"
                  min={26}
                  max={72}
                  step={1}
                  value={props.cameraSnapshot.fov}
                  onChange={(e) => props.onFovChange(Number(e.target.value))}
                  className="w-full accent-[#4f7245] cursor-pointer"
                />
              </div>
            </div>

            {/* Quick Precise Nudge Pad */}
            <div className="rounded-lg border border-[#d6e1d0] bg-white/85 p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold">تحريك خطوة دقيقة</span>
                <span className="font-mono tabular-nums text-[11px] text-[#566852]">
                  {props.cameraSnapshot.position.x.toFixed(0)},{' '}
                  {props.cameraSnapshot.position.y.toFixed(0)},{' '}
                  {props.cameraSnapshot.position.z.toFixed(0)}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => props.onNudgeCamera(0, 3, 0)}
                  className="py-1.5 rounded-md bg-[#ebf1e7] hover:bg-[#dfe8d9] font-semibold cursor-pointer"
                >
                  رفع +
                </button>
                <button
                  type="button"
                  onClick={() => props.onNudgeCamera(0, 0, 5)}
                  className="py-1.5 rounded-md bg-[#ebf1e7] hover:bg-[#dfe8d9] font-semibold cursor-pointer"
                >
                  أمام ↑
                </button>
                <button
                  type="button"
                  onClick={() => props.onNudgeCamera(0, -3, 0)}
                  className="py-1.5 rounded-md bg-[#ebf1e7] hover:bg-[#dfe8d9] font-semibold cursor-pointer"
                >
                  خفض −
                </button>
                <button
                  type="button"
                  onClick={() => props.onNudgeCamera(-5, 0, 0)}
                  className="py-1.5 rounded-md bg-[#ebf1e7] hover:bg-[#dfe8d9] font-semibold cursor-pointer"
                >
                  يسار ←
                </button>
                <button
                  type="button"
                  onClick={() => props.onNudgeCamera(0, 0, -5)}
                  className="py-1.5 rounded-md bg-[#ebf1e7] hover:bg-[#dfe8d9] font-semibold cursor-pointer"
                >
                  خلف ↓
                </button>
                <button
                  type="button"
                  onClick={() => props.onNudgeCamera(5, 0, 0)}
                  className="py-1.5 rounded-md bg-[#ebf1e7] hover:bg-[#dfe8d9] font-semibold cursor-pointer"
                >
                  يمين →
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: CAMERA PATH */}
        {props.activeTab === 'path' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-[#2f422b]">
                نقاط المسار ({props.waypoints.length})
              </span>
              <span className="font-mono tabular-nums text-[#566852]">
                مدة المسار: {props.pathNaturalDuration.toFixed(1)} ث
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={props.onCaptureWaypoint}
                className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#4f7245] hover:bg-[#43633a] text-white px-2.5 py-2 text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>التقاط نقطة هنا</span>
              </button>
              <button
                type="button"
                onClick={props.onLoadSampleTour}
                className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#ebf1e7] hover:bg-[#dfe8d9] text-[#2a3927] px-2.5 py-2 text-xs font-semibold cursor-pointer"
              >
                <Route className="w-3.5 h-3.5" aria-hidden="true" />
                <span>مسار جولة مقترح</span>
              </button>
            </div>

            {props.waypoints.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#c5d3be] p-4 text-center space-y-2 text-xs text-[#546650]">
                <p>لا توجد نقاط مسار بعد. حرّك الكاميرا والتقط النقاط لبناء رحلتك.</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {props.waypoints.map((wp, idx) => (
                  <div
                    key={wp.id}
                    className="rounded-lg border border-[#d6e1d0] bg-white/90 p-2.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        <span className="font-mono tabular-nums text-[11px] font-bold text-[#4f7245]">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <input
                          type="text"
                          value={wp.label}
                          aria-label={`اسم نقطة المسار ${idx + 1}`}
                          onChange={(e) =>
                            props.onUpdateWaypoint(wp.id, { label: e.target.value })
                          }
                          className="w-full min-w-0 bg-transparent border-b border-transparent focus:border-[#4f7245] text-xs font-bold text-[#1e2c1c] outline-none py-0.5"
                        />
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => props.onJumpToWaypoint(wp.id)}
                          aria-label={`الانتقال إلى ${wp.label}`}
                          title="معاينة هذه النقطة"
                          className="p-1.5 rounded-md hover:bg-[#ebf1e7] text-[#354b30] cursor-pointer"
                        >
                          <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => props.onOverwriteWaypointFromCamera(wp.id)}
                          aria-label={`تحديث ${wp.label} من الكاميرا الحالية`}
                          title="تحديث من موقع الكاميرا الحالي"
                          className="p-1.5 rounded-md hover:bg-[#ebf1e7] text-[#354b30] cursor-pointer"
                        >
                          <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => props.onDeleteWaypoint(wp.id)}
                          aria-label={`حذف ${wp.label}`}
                          title="حذف النقطة"
                          className="p-1.5 rounded-md hover:bg-[#fae8e8] text-[#8d3333] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                      <label className="space-y-0.5">
                        <span className="flex items-center gap-0.5 text-[#566852]">
                          <MoveVertical className="w-3 h-3" aria-hidden="true" />
                          الارتفاع (م)
                        </span>
                        <input
                          type="number"
                          step={0.5}
                          min={2}
                          max={130}
                          value={Number(wp.position.y.toFixed(1))}
                          onChange={(e) =>
                            props.onUpdateWaypoint(wp.id, {
                              position: {
                                ...wp.position,
                                y: Number(e.target.value) || 2,
                              },
                            })
                          }
                          className="w-full rounded border border-[#d6e1d0] px-1.5 py-1 font-mono tabular-nums bg-[#fafcf9]"
                        />
                      </label>

                      <label className="space-y-0.5">
                        <span className="text-[#566852] block">
                          {idx === 0 ? 'البداية' : 'الانتقال (ث)'}
                        </span>
                        <input
                          type="number"
                          step={0.5}
                          min={0.5}
                          max={25}
                          disabled={idx === 0}
                          value={idx === 0 ? 0 : wp.transitionDuration}
                          onChange={(e) =>
                            props.onUpdateWaypoint(wp.id, {
                              transitionDuration: Math.max(
                                0.5,
                                Number(e.target.value) || 1,
                              ),
                            })
                          }
                          className="w-full rounded border border-[#d6e1d0] px-1.5 py-1 font-mono tabular-nums bg-[#fafcf9] disabled:opacity-50"
                        />
                      </label>

                      <label className="space-y-0.5">
                        <span className="text-[#566852] block">التوقف (ث)</span>
                        <input
                          type="number"
                          step={0.5}
                          min={0}
                          max={15}
                          value={wp.pauseDuration}
                          onChange={(e) =>
                            props.onUpdateWaypoint(wp.id, {
                              pauseDuration: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-full rounded border border-[#d6e1d0] px-1.5 py-1 font-mono tabular-nums bg-[#fafcf9]"
                        />
                      </label>
                    </div>

                    {idx > 0 && (
                      <div className="flex items-center justify-between text-[11px] pt-0.5">
                        <span className="text-[#566852]">نعومة الانتقال</span>
                        <select
                          aria-label={`نوع انتقال ${wp.label}`}
                          value={wp.easing}
                          onChange={(e) =>
                            props.onUpdateWaypoint(wp.id, {
                              easing: e.target.value as WaypointEasing,
                            })
                          }
                          className="rounded border border-[#d6e1d0] bg-[#fafcf9] px-2 py-0.5 text-[11px] font-semibold"
                        >
                          <option value="smooth">منحنى سينمائي ناعم</option>
                          <option value="linear">حركة خطية مباشرة</option>
                        </select>
                      </div>
                    )}
                  </div>
                ))}

                <button
                  type="button"
                  onClick={props.onClearWaypoints}
                  className="w-full inline-flex items-center justify-center gap-1 rounded-lg border border-[#d6e1d0] py-1.5 text-xs font-semibold text-[#5a6b56] hover:bg-[#eef3eb] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>مسح جميع النقاط</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: FRAME-BY-FRAME VIDEO RENDERER */}
        {props.activeTab === 'render' && (
          <div className="space-y-3.5">
            <div className="space-y-1">
              <h3 className="text-xs font-bold text-[#2f422b]">
                رندر فيديو فريم بفريم (MP4)
              </h3>
              <p className="text-[11px] text-[#546650] leading-relaxed">
                رندر مستقل تماماً عن سرعة الـViewport · بدون ضبابية مسافة (No Distance Fog) لتفاصيل واضحة حتى في الأفق البعيد.
              </p>
            </div>

            <div className="rounded-lg border border-[#d6e1d0] bg-white/90 p-3 space-y-2.5">
              <div className="grid grid-cols-2 gap-2 text-xs">
                <label className="space-y-1">
                  <span className="block font-semibold text-[#2d3e29]">
                    دقة الفيديو
                  </span>
                  <select
                    aria-label="دقة الفيديو"
                    value={props.renderSettings.resolution}
                    onChange={(e) =>
                      props.onUpdateRenderSettings({
                        resolution: e.target.value as VideoResolutionId,
                      })
                    }
                    className="w-full rounded-lg border border-[#c9d6c3] bg-[#fafcf9] px-2 py-1.5 text-xs font-semibold"
                  >
                    {VIDEO_RESOLUTIONS.map((res) => (
                      <option key={res.id} value={res.id}>
                        {res.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="block font-semibold text-[#2d3e29]">
                    معدل الإطارات (FPS)
                  </span>
                  <select
                    aria-label="معدل الإطارات"
                    value={props.renderSettings.fps}
                    onChange={(e) =>
                      props.onUpdateRenderSettings({
                        fps: Number(e.target.value) as 24 | 30 | 60,
                      })
                    }
                    className="w-full rounded-lg border border-[#c9d6c3] bg-[#fafcf9] px-2 py-1.5 text-xs font-semibold font-mono tabular-nums"
                  >
                    <option value={24}>24 FPS</option>
                    <option value={30}>30 FPS</option>
                    <option value={60}>60 FPS</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <label className="space-y-1">
                  <span className="block font-semibold text-[#2d3e29]">
                    جودة الرندر
                  </span>
                  <select
                    aria-label="جودة الرندر"
                    value={props.renderSettings.quality}
                    onChange={(e) =>
                      props.onUpdateRenderSettings({
                        quality: e.target.value as RenderQualityId,
                      })
                    }
                    className="w-full rounded-lg border border-[#c9d6c3] bg-[#fafcf9] px-2 py-1.5 text-xs font-semibold"
                  >
                    {(Object.keys(RENDER_QUALITY_SPECS) as RenderQualityId[]).map(
                      (qId) => (
                        <option key={qId} value={qId}>
                          {RENDER_QUALITY_SPECS[qId].labelAr}
                        </option>
                      ),
                    )}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="block font-semibold text-[#2d3e29]">
                    المدة (ثانية)
                  </span>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      aria-label="مدة الفيديو بالثواني"
                      min={1}
                      max={120}
                      step={0.5}
                      value={props.renderSettings.durationSeconds}
                      onChange={(e) =>
                        props.onUpdateRenderSettings({
                          durationSeconds: Math.max(
                            1,
                            Number(e.target.value) || 1,
                          ),
                        })
                      }
                      className="w-full rounded-lg border border-[#c9d6c3] bg-[#fafcf9] px-2 py-1.5 text-xs font-mono tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={props.onSyncDurationToPath}
                      title="مطابقة مع مدة المسار"
                      aria-label="مطابقة المدة مع مدة مسار الكاميرا"
                      className="px-2 py-1.5 rounded-lg bg-[#ebf1e7] hover:bg-[#dfe8d9] text-[11px] font-semibold shrink-0 cursor-pointer"
                    >
                      المسار
                    </button>
                  </div>
                </label>
              </div>

              {/* Optional Development Animation inside Video Timeline */}
              <div className="pt-2 border-t border-[#e5ede0] space-y-2">
                <label className="flex items-center justify-between gap-2 text-xs cursor-pointer">
                  <span className="font-semibold text-[#2d3e29]">
                    دمج أنيميشن تطوير طريق داخل الفيديو
                  </span>
                  <input
                    type="checkbox"
                    checked={props.renderSettings.devAnim.enabled}
                    onChange={(e) =>
                      props.onUpdateRenderSettings({
                        devAnim: {
                          ...props.renderSettings.devAnim,
                          enabled: e.target.checked,
                        },
                      })
                    }
                    className="w-4 h-4 accent-[#4f7245]"
                  />
                </label>

                {props.renderSettings.devAnim.enabled && (
                  <div className="space-y-2 pt-1">
                    <select
                      aria-label="اختيار الطريق لأنيميشن الفيديو"
                      value={props.renderSettings.devAnim.roadId}
                      onChange={(e) =>
                        props.onUpdateRenderSettings({
                          devAnim: {
                            ...props.renderSettings.devAnim,
                            roadId: e.target.value,
                          },
                        })
                      }
                      className="w-full rounded-lg border border-[#c9d6c3] bg-[#fafcf9] px-2 py-1.5 text-xs font-semibold"
                    >
                      {ROADS.map((r) => (
                        <option key={r.id} value={r.id}>
                          {getRoadTitle(r.id, r.districtId)}
                        </option>
                      ))}
                    </select>

                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <label className="space-y-0.5">
                        <span className="text-[#566852] block">زمن البدء (ث)</span>
                        <input
                          type="number"
                          min={0}
                          max={props.renderSettings.durationSeconds}
                          step={0.5}
                          value={props.renderSettings.devAnim.startTime}
                          onChange={(e) =>
                            props.onUpdateRenderSettings({
                              devAnim: {
                                ...props.renderSettings.devAnim,
                                startTime: Math.max(0, Number(e.target.value) || 0),
                              },
                            })
                          }
                          className="w-full rounded border border-[#c9d6c3] px-2 py-1 font-mono tabular-nums bg-[#fafcf9]"
                        />
                      </label>

                      <label className="space-y-0.5">
                        <span className="text-[#566852] block">المدة (ث)</span>
                        <input
                          type="number"
                          min={1}
                          max={20}
                          step={0.5}
                          value={props.renderSettings.devAnim.duration}
                          onChange={(e) =>
                            props.onUpdateRenderSettings({
                              devAnim: {
                                ...props.renderSettings.devAnim,
                                duration: Math.max(1, Number(e.target.value) || 1),
                              },
                            })
                          }
                          className="w-full rounded border border-[#c9d6c3] px-2 py-1 font-mono tabular-nums bg-[#fafcf9]"
                        />
                      </label>
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-1 flex items-center justify-between text-[11px] text-[#566852]">
                <span>إجمالي الفريمات</span>
                <span className="font-mono tabular-nums font-semibold text-[#2a3927]">
                  {Math.max(
                    1,
                    Math.round(
                      props.renderSettings.durationSeconds *
                        props.renderSettings.fps,
                    ),
                  )}{' '}
                  فريم
                </span>
              </div>

              <button
                type="button"
                disabled={props.waypoints.length < 2}
                onClick={props.onStartOrQueueRender}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#4f7245] hover:bg-[#43633a] disabled:opacity-50 text-white px-3 py-2.5 text-xs font-bold cursor-pointer"
              >
                <Video className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  {isRendering ? 'إضافة إلى طابور الرندر' : 'بدء رندر الفيديو MP4'}
                </span>
              </button>
            </div>

            {/* Render Queue */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-[#2f422b]">
                <span>طابور المهام ({props.renderQueue.length})</span>
              </div>

              {props.renderQueue.length === 0 ? (
                <p className="text-xs text-[#647760]">
                  لا توجد مهام رندر حالياً.
                </p>
              ) : (
                <div className="space-y-2">
                  {props.renderQueue.map((job) => (
                    <div
                      key={job.id}
                      className="rounded-lg border border-[#d6e1d0] bg-white/95 p-2.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-[#1e2c1c] font-mono tabular-nums">
                          {job.settings.resolution} · {job.settings.fps}fps ·{' '}
                          {job.settings.durationSeconds}s
                        </span>
                        <span className="text-[11px] font-semibold text-[#455b40]">
                          {job.status === 'queued' && 'في الانتظار'}
                          {job.status === 'rendering' && 'جاري الرندر'}
                          {job.status === 'completed' && 'مكتمل'}
                          {job.status === 'cancelled' && 'ملغى'}
                          {job.status === 'error' && 'خطأ'}
                        </span>
                      </div>

                      {(job.status === 'rendering' || job.status === 'queued') && (
                        <>
                          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#546650]">
                            <span>
                              فريم {job.currentFrame} / {job.totalFrames}
                            </span>
                            <span>{Math.round(job.progress * 100)}%</span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-[#dce6d7] overflow-hidden">
                            <div
                              className="h-full bg-[#4f7245] transition-all duration-75"
                              style={{ width: `${Math.round(job.progress * 100)}%` }}
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => props.onCancelRenderJob(job.id)}
                            className="w-full rounded-md border border-[#dbb8b8] bg-[#fdf3f3] hover:bg-[#fae6e6] py-1.5 text-xs font-semibold text-[#8c2d2d] cursor-pointer"
                          >
                            إلغاء الرندر
                          </button>
                        </>
                      )}

                      {job.status === 'completed' && job.mp4Url && (
                        <div className="space-y-2">
                          <div className="text-[11px] text-[#546650] font-mono tabular-nums">
                            {job.codecLabel} ·{' '}
                            {((job.mp4SizeBytes ?? 0) / (1024 * 1024)).toFixed(2)}{' '}
                            MB
                          </div>
                          <video
                            src={job.mp4Url}
                            controls
                            playsInline
                            className="w-full rounded-md bg-black aspect-video"
                          />
                          <div className="flex items-center gap-1.5">
                            <a
                              href={job.mp4Url}
                              download={`azalia-${job.settings.resolution}-${job.settings.fps}fps.mp4`}
                              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#4f7245] hover:bg-[#43633a] text-white py-2 text-xs font-bold"
                            >
                              <Download className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>تصدير وتنزيل MP4</span>
                            </a>
                            <button
                              type="button"
                              onClick={() => props.onRemoveRenderJob(job.id)}
                              aria-label="إزالة المهمة"
                              className="p-2 rounded-lg border border-[#d6e1d0] text-[#5c6d58] hover:bg-[#eef3eb] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      )}

                      {(job.status === 'error' || job.status === 'cancelled') && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-[#8c2d2d]">
                            {job.errorMessage ?? 'تم إيقاف المهمة.'}
                          </span>
                          <button
                            type="button"
                            onClick={() => props.onRemoveRenderJob(job.id)}
                            className="text-[11px] font-semibold text-[#4d5f49] underline cursor-pointer"
                          >
                            إزالة
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
