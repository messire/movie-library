// Confirmed domain events for presentation effects (completion animations etc.). Only the feature
// controllers emit them, and only for transitions they actually observed.

export type FeatureEvent =
  | { type: "download-completed"; id: number; name: string }
  | { type: "library-imported"; added: number };

type Listener = (e: FeatureEvent) => void;

export class EventBus {
  private listeners = new Set<Listener>();
  emit(e: FeatureEvent) {
    for (const l of [...this.listeners]) l(e);
  }
  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
  get size() {
    return this.listeners.size;
  }
}
