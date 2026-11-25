import type { Redis } from 'ioredis';

export const HOUR_MS = 3_600_000;

/**
 * Atomic slot + hourly-cap reservation for one sender.
 *  slot:sender:{id}        next free send time (ms): enforces MIN_SEND_INTERVAL_MS between sends
 *  rl:sender:{id}:{hour}   emails reserved in that UTC hour (hour = floor(ms / 1h)), TTL ~2h
 * Every reservation gets one concrete send time exactly once; if the hour is full the slot rolls to the
 * start of the next hour (nothing is dropped, order is kept). Returns {slotMs, capped}: `capped` is
 * true when the slot is in a later hour than `now` because the current hour hit the cap.
 * Single Redis only: the script builds a key name inside Lua, which Redis Cluster forbids.
 */
const RESERVE_LUA = `
local HOUR = 3600000
local now, interval, cap = tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3])
local prefix = ARGV[4]
local slot = math.max(tonumber(redis.call('GET', KEYS[1])) or 0, now)
local hour
while true do
  hour = math.floor(slot / HOUR)
  local key = prefix .. hour
  local n = redis.call('INCR', key)
  if n == 1 then redis.call('PEXPIREAT', key, (hour + 2) * HOUR) end
  if n <= cap then break end
  redis.call('DECR', key)
  slot = (hour + 1) * HOUR
end
local nextFree = slot + interval
redis.call('SET', KEYS[1], nextFree, 'PXAT', nextFree + HOUR)
local nowHour = math.floor(now / HOUR)
local capped = 0
if hour > nowHour and (tonumber(redis.call('GET', prefix .. nowHour)) or 0) >= cap then capped = 1 end
return {slot, capped}
`;

export interface Reservation {
  slotMs: number;
  capped: boolean;
}

export async function reserveSlot(
  redis: Redis,
  senderId: string,
  now: number,
  minIntervalMs: number,
  cap: number,
): Promise<Reservation> {
  const [slotMs, capped] = (await redis.eval(
    RESERVE_LUA,
    1,
    `slot:sender:${senderId}`,
    now,
    minIntervalMs,
    cap,
    `rl:sender:${senderId}:`,
  )) as [number, number];
  return { slotMs, capped: capped === 1 };
}
