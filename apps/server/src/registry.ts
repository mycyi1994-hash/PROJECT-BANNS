import { distance, pstn, simulated, type Mode } from "@banns/watch/engine";
import type { Db, User } from "./db";
import type { Feed } from "./exchange";
import type { Carrier, Switchboard } from "./phone";
import type { notifier } from "./push";
import { TEXT_GAP, WatchService } from "./service";
import { Store } from "./store";
import type { Classify } from "./intent";

export type Factory = {
  mode: Mode;
  /** The user's own read-only exchange connection. Required unless the mode is simulated. */
  feed?: (u: User) => Feed;
  /** The user's own destination number on the shared Twilio sender. Required in call modes. */
  carrier?: (u: User) => Carrier;
  /** Texts the user's own verified number after a missed call. */
  text?: (u: User) => (body: string) => Promise<unknown>;
  push?: ReturnType<typeof notifier>;
  vapid?: string;
  classify?: Classify;
  now?: () => number;
  maxCalls?: number;
};
type Live = { service: WatchService; carrier?: Carrier };

/** One WatchService per user, built from that user's own keys, number and stored state. */
export class Registry {
  private live = new Map<number, Live>();
  /** The missed-call text, at most one per user per ten minutes, counted in the database. */
  private texter(u: User) {
    const send = this.f.text?.(u);
    if (!send) return undefined;
    return (body: string) => {
      try {
        this.db.spend("text", u.id, Date.now(), { gap: TEXT_GAP });
      } catch (e) {
        return Promise.reject(e);
      }
      return send(body);
    };
  }
  constructor(
    private db: Db,
    private f: Factory,
    private board?: Switchboard,
  ) {}
  /** Readings on this server are samples, not anyone's account. */
  get simulated() {
    return simulated(this.f.mode);
  }
  /** What the user still has to connect before their watch can run in this server's mode. */
  missing(u: User) {
    const need: string[] = [];
    if (!simulated(this.f.mode) && !u.binance) need.push("binance");
    if (pstn(this.f.mode) && !u.phone) need.push("phone");
    return need;
  }
  get(id: number): WatchService | undefined {
    const hit = this.live.get(id);
    if (hit) return hit.service;
    const u = this.db.user(id);
    if (!u || this.missing(u).length) return undefined;
    const scope = this.db.scope(id);
    const carrier = pstn(this.f.mode) ? this.f.carrier?.(u) : undefined;
    const feed = simulated(this.f.mode) ? undefined : this.f.feed?.(u);
    const service = new WatchService(new Store(scope, this.f.mode), {
      feed,
      phone: carrier,
      push: this.f.push,
      vapid: this.f.vapid,
      classify: this.f.classify,
      now: this.f.now,
      maxCalls: this.f.maxCalls,
      onErase: () => scope.clearWatchHistory(),
      onCall: (event, incident, at, result) => {
        if (event === "dialed") scope.dialed(incident, at);
        else scope.callEvent(incident, event, at, result);
      },
      text: pstn(this.f.mode) && u.phone ? this.texter(u) : undefined,
      onAck: (incident, at, seen) => scope.ack(incident, at, seen?.mark, seen?.liq, seen && distance(seen)),
    });
    if (carrier) {
      carrier.attach(service);
      this.board?.add(carrier);
    }
    this.live.set(id, { service, carrier });
    service.start();
    return service;
  }
  connectionChanged(id: number) {
    this.live.get(id)?.service.resetConnection();
    this.db.scope(id).cancelKind("night_watch");
    this.reload(id);
  }
  /** Rebuild a user's service after their number or exchange key changed, or drop it when they leave. */
  reload(id: number) {
    const hit = this.live.get(id);
    if (!hit) return;
    this.live.delete(id);
    if (hit.carrier) this.board?.remove(hit.carrier);
    hit.service.close();
  }
  /** After a restart, resume every user whose watch can run, so armed night watches keep going. */
  resume() {
    for (const id of this.db.users()) this.get(id);
  }
  get available() {
    return [...this.live.values()].every((l) => l.service.available);
  }
  /** How many active watches there are and how many of them cannot read or call right now. No user ids. */
  watches() {
    const all = [...this.live.values()].filter((l) => l.service.active);
    return { total: all.length, degraded: all.filter((l) => !l.service.available).length };
  }
  close() {
    for (const id of [...this.live.keys()]) this.reload(id);
  }
}
