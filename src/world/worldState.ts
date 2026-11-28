import { ROADS } from './config';

export type RoadTier = 'dirt' | 'stone';

export interface AzaliaWorldStateData {
  version: 1;
  roads: Record<string, RoadTier>;
}

const STORAGE_KEY = 'azalia-world-state-v1';

export function createDefaultWorldState(): AzaliaWorldStateData {
  const roads: Record<string, RoadTier> = {};
  for (const road of ROADS) {
    roads[road.id] = 'dirt';
  }
  return {
    version: 1,
    roads,
  };
}

export class WorldStateStore {
  private state: AzaliaWorldStateData;
  private listeners = new Set<(state: AzaliaWorldStateData) => void>();

  constructor(initial?: AzaliaWorldStateData) {
    this.state = initial ? structuredClone(initial) : this.loadFromStorage();
  }

  public getSnapshot(): AzaliaWorldStateData {
    return structuredClone(this.state);
  }

  public getRoadTier(roadId: string): RoadTier {
    return this.state.roads[roadId] ?? 'dirt';
  }

  public setRoadTier(roadId: string, tier: RoadTier): void {
    if (this.state.roads[roadId] === tier) return;
    this.state = {
      ...this.state,
      roads: {
        ...this.state.roads,
        [roadId]: tier,
      },
    };
    this.saveToStorage();
    this.emit();
  }

  public resetAll(): void {
    this.state = createDefaultWorldState();
    this.saveToStorage();
    this.emit();
  }

  public subscribe(listener: (state: AzaliaWorldStateData) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  private loadFromStorage(): AzaliaWorldStateData {
    const fallback = createDefaultWorldState();
    if (typeof window === 'undefined' || !window.localStorage) {
      return fallback;
    }
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw) as Partial<AzaliaWorldStateData>;
      if (parsed && parsed.version === 1 && parsed.roads) {
        for (const road of ROADS) {
          const val = parsed.roads[road.id];
          if (val === 'dirt' || val === 'stone') {
            fallback.roads[road.id] = val;
          }
        }
      }
      return fallback;
    } catch {
      return fallback;
    }
  }

  private saveToStorage(): void {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }
}
