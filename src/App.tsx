import { ChevronDown, ChevronUp, Compass, Eye, Mountain, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { AzaliaWorld } from './world/AzaliaWorld';
import { type CameraPresetId } from './world/config';

interface PresetOption {
  id: CameraPresetId;
  label: string;
  ariaLabel: string;
}

const PRESET_OPTIONS: readonly PresetOption[] = [
  {
    id: 'overview',
    label: 'نظرة شاملة',
    ariaLabel: 'نظرة شاملة على القرية',
  },
  {
    id: 'plaza',
    label: 'الساحة المركزية',
    ariaLabel: 'التركيز على الساحة المركزية',
  },
  {
    id: 'horizon',
    label: 'زاوية منخفضة',
    ariaLabel: 'مشاهدة الأرض من زاوية منخفضة',
  },
];

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<AzaliaWorld | null>(null);

  const [activePreset, setActivePreset] = useState<CameraPresetId>('overview');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [webglError, setWebglError] = useState(false);
  const [worldReady, setWorldReady] = useState(false);

  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    try {
      const world = new AzaliaWorld(container, {
        onReady: () => setWorldReady(true),
        onContextLost: () => setWebglError(true),
        onContextRestored: () => setWebglError(false),
      });
      worldRef.current = world;

      return () => {
        world.dispose();
        worldRef.current = null;
      };
    } catch {
      setWebglError(true);
      return undefined;
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'h' || event.key === 'H') {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleSelectPreset = (presetId: CameraPresetId) => {
    setActivePreset(presetId);
    worldRef.current?.setCameraPreset(presetId);
  };

  const handleResetView = () => {
    setActivePreset('overview');
    worldRef.current?.setCameraPreset('overview');
  };

  return (
    <main
      className="relative w-full h-full overflow-hidden bg-[#d8e6d5]"
      data-state={webglError ? 'error' : worldReady ? 'ready' : 'loading'}
      data-preset={activePreset}
    >
      {/* Dedicated isolated WebGL canvas mount */}
      <div
        ref={canvasMountRef}
        className="absolute inset-0 w-full h-full"
        aria-label="عالم قرية الأزلية ثلاثي الأبعاد"
      />

      {/* Fallback message only when WebGL is unavailable or context lost */}
      {webglError && (
        <div
          role="alert"
          className="absolute inset-0 z-20 flex items-center justify-center p-6 bg-[#e6efe3] text-[#1f2b1e]"
        >
          <div className="max-w-md text-center space-y-2">
            <h1 className="text-xl font-bold">AZALIA — قرية الأزلية</h1>
            <p className="text-sm text-[#435340]">
              تعذر تشغيل العرض ثلاثي الأبعاد عبر WebGL في هذا المتصفح حالياً.
            </p>
          </div>
        </div>
      )}

      {/* Minimal title mark */}
      <header className="pointer-events-none absolute top-4 right-4 left-4 sm:top-5 sm:right-6 sm:left-6 z-10 flex items-start justify-between">
        <div className="pointer-events-auto rounded-lg border border-[#c9d6c3]/80 bg-[#f7faf5]/90 px-3 py-1.5 shadow-xs text-right">
          <h1 className="text-base sm:text-lg font-bold tracking-tight text-[#1e2c1c] whitespace-nowrap">
            قرية الأزلية
            <span className="font-latin text-xs sm:text-sm font-semibold text-[#455b40] mr-2">
              AZALIA
            </span>
          </h1>
        </div>
      </header>

      {/* Compact Collapsible Bottom Camera Dock */}
      <div
        className={`absolute bottom-0 pb-3 sm:pb-5 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center transition-transform duration-200 ease-out ${
          dockCollapsed ? 'translate-y-[calc(100%-32px)]' : 'translate-y-0'
        }`}
      >
        <button
          type="button"
          onClick={() => setDockCollapsed((prev) => !prev)}
          aria-expanded={!dockCollapsed}
          aria-label={dockCollapsed ? 'إظهار شريط الكاميرا' : 'إخفاء شريط الكاميرا'}
          className="mb-1 inline-flex items-center gap-1.5 rounded-t-lg border border-b-0 border-[#c9d6c3] bg-[#f7faf5]/95 px-3 py-1 text-[11px] sm:text-xs font-semibold text-[#2d3d2a] shadow-xs hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4c7143] whitespace-nowrap cursor-pointer"
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              <span>إظهار التحكم</span>
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              <span>إخفاء التحكم</span>
            </>
          )}
        </button>

        <nav
          aria-label="التحكم بزاوية الكاميرا"
          className="flex flex-col items-center gap-1.5 rounded-xl border border-[#c9d6c3] bg-[#f7faf5]/95 px-2 sm:px-3 py-1.5 sm:py-2 shadow-[0_8px_24px_rgba(31,43,30,0.12)] max-w-[96vw]"
        >
          <div className="flex items-center justify-start sm:justify-center gap-1 sm:gap-1.5 overflow-x-auto max-w-full">
            {PRESET_OPTIONS.map((option) => {
              const isActive = activePreset === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => handleSelectPreset(option.id)}
                  aria-label={option.ariaLabel}
                  aria-pressed={isActive}
                  className={`inline-flex items-center gap-1 sm:gap-1.5 rounded-lg px-2.5 sm:px-3.5 py-2 min-h-[40px] text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4c7143] ${
                    isActive
                      ? 'bg-[#4f7245] text-white shadow-xs'
                      : 'bg-[#ebf1e7] text-[#2a3927] hover:bg-[#dfe8d9]'
                  }`}
                >
                  {option.id === 'overview' && (
                    <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  )}
                  {option.id === 'plaza' && (
                    <Compass className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  )}
                  {option.id === 'horizon' && (
                    <Mountain className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span>{option.label}</span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={handleResetView}
              aria-label="إعادة ضبط زاوية الكاميرا"
              className="inline-flex items-center gap-1 sm:gap-1.5 rounded-lg px-2.5 sm:px-3 py-2 min-h-[40px] text-xs sm:text-sm font-semibold bg-transparent text-[#3d4f39] hover:bg-[#e5ede0] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4c7143]"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">إعادة ضبط</span>
            </button>
          </div>

          <p className="hidden sm:block text-[11px] text-[#566852] whitespace-nowrap">
            السحب للدوران · التمرير للتقريب والابتعاد · الزر الأيمن لتحريك الخريطة
          </p>
        </nav>
      </div>
    </main>
  );
}
