import { useState } from 'react';

const hues = ['#0B7A3E', '#9A5200', '#2F5D8A', '#7A3E8E', '#B3341F', '#14302A'];

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('') || '?';

/** Coloured initials always sit underneath; the photo fades in over them only once it has loaded. */
export function Avatar({ name, url, size = 32 }: { name: string; url: string | null; size?: number }) {
  const [loaded, setLoaded] = useState(false);
  const [broken, setBroken] = useState(false);
  const hue = hues[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % hues.length];
  return (
    <span
      aria-hidden
      style={{ width: size, height: size, fontSize: size * 0.38, background: hue }}
      className="relative inline-grid shrink-0 place-items-center overflow-hidden rounded-full font-semibold text-surface"
    >
      {initials(name)}
      {url && !broken && (
        <img
          src={url}
          alt=""
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(true)}
          onError={() => setBroken(true)}
          className={`absolute inset-0 size-full object-cover transition-opacity ${loaded ? 'opacity-100' : 'opacity-0'}`}
        />
      )}
    </span>
  );
}
