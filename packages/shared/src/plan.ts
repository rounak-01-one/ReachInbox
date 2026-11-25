const HOUR_MS = 3_600_000;

export interface PlanInput {
  startMs: number;
  count: number;
  delaySeconds: number;
  /** Campaign hourly limit; blank means the server cap alone. */
  hourlyLimit?: number | undefined;
  minIntervalMs: number;
  serverCap: number;
}

export interface Lane {
  hourStartUtc: number;
  count: number;
  cap: number;
  firstMs: number;
  lastMs: number;
}

export interface Plan {
  /** Estimated send time of each email, in input order. */
  slots: number[];
  /** One entry per UTC hour that holds at least one email. */
  lanes: Lane[];
}

/**
 * Mirrors the worker (packages/core rate-limit.ts), for one sender with nothing else queued: email i is due at
 * start + i * delay; it takes the next free slot (at least minInterval after the previous send); if that UTC hour
 * already holds `cap` emails it rolls to the start of the next hour. cap = min(server cap, hourly limit).
 * An estimate: mail other campaigns already queued on the same sender can only push times later.
 */
export function planSchedule({ startMs, count, delaySeconds, hourlyLimit, minIntervalMs, serverCap }: PlanInput): Plan {
  const cap = Math.max(1, Math.min(serverCap, hourlyLimit ?? serverCap));
  const slots: number[] = [];
  const lanes: Lane[] = [];
  let nextFree = 0;
  for (let i = 0; i < count; i++) {
    let slot = Math.max(nextFree, startMs + i * delaySeconds * 1000);
    let lane = lanes.find((l) => l.hourStartUtc === Math.floor(slot / HOUR_MS) * HOUR_MS);
    while (lane && lane.count >= cap) {
      slot = lane.hourStartUtc + HOUR_MS;
      lane = lanes.find((l) => l.hourStartUtc === slot);
    }
    if (!lane) {
      lane = { hourStartUtc: Math.floor(slot / HOUR_MS) * HOUR_MS, count: 0, cap, firstMs: slot, lastMs: slot };
      lanes.push(lane);
    }
    lane.count++;
    lane.lastMs = slot;
    slots.push(slot);
    nextFree = slot + minIntervalMs;
  }
  return { slots, lanes };
}
