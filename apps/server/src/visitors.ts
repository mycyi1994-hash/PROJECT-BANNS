import { WatchService } from "./service";
import { Store } from "./store";

/**
 * A single-owner server in demo mode, shown to several people at once: each browser gets its own
 * watch, kept in memory only, so one visitor's simulated call never rings on another's screen.
 * The owner's own requests (no visitor id) still reach the server's one service.
 */
export class Visitors {
  private pool = new Map<string, { service: WatchService; seen: number }>();
  private sweep: NodeJS.Timeout;
  constructor(
    private max = 100,
    private idle = 30 * 60000,
    private now = () => Date.now(),
  ) {
    this.sweep = setInterval(() => this.prune(), 60000);
    this.sweep.unref();
  }
  static valid(id: string) {
    return /^[A-Za-z0-9_-]{16,64}$/.test(id);
  }
  get(id: string): WatchService | undefined {
    if (!Visitors.valid(id)) return undefined;
    const at = this.now();
    const hit = this.pool.get(id);
    if (hit) {
      hit.seen = at;
      return hit.service;
    }
    this.prune();
    if (this.pool.size >= this.max) {
      // Full: the visitor seen longest ago makes room.
      const oldest = [...this.pool.entries()].sort((a, b) => a[1].seen - b[1].seen)[0];
      if (oldest) this.drop(oldest[0]);
    }
    let payload: string | undefined;
    const store = new Store({ readWatch: () => payload, writeWatch: (p) => void (payload = p) }, "demo");
    const service = new WatchService(store, {});
    service.start();
    this.pool.set(id, { service, seen: at });
    return service;
  }
  get size() {
    return this.pool.size;
  }
  prune() {
    const at = this.now();
    for (const [id, v] of this.pool) if (at - v.seen > this.idle) this.drop(id);
  }
  private drop(id: string) {
    this.pool.get(id)?.service.close();
    this.pool.delete(id);
  }
  close() {
    clearInterval(this.sweep);
    for (const id of [...this.pool.keys()]) this.drop(id);
  }
}
