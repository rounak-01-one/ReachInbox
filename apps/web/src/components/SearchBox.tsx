import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';

/** Debounced search field: `/` focuses it, Esc clears it. Results live on /search?q= (shareable URL). */
export function SearchBox() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const urlQuery = pathname === '/search' ? (params.get('q') ?? '') : '';
  const [value, setValue] = useState(urlQuery);
  const input = useRef<HTMLInputElement>(null);
  const backTo = useRef('/scheduled');
  if (pathname !== '/search' && !pathname.startsWith('/emails')) backTo.current = pathname;

  // The URL wins when it changes from outside (a link, back button).
  useEffect(() => setValue(urlQuery), [urlQuery]);

  useEffect(() => {
    const trimmed = value.trim();
    if (trimmed === urlQuery) return;
    const t = setTimeout(() => {
      if (trimmed) {
        const status = params.get('status');
        void navigate(`/search?q=${encodeURIComponent(trimmed)}${pathname === '/search' && status ? `&status=${status}` : ''}`, {
          replace: pathname === '/search',
        });
      } else if (pathname === '/search') void navigate(backTo.current);
    }, 250);
    return () => clearTimeout(t);
  }, [value, urlQuery, navigate, pathname, params]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) && !el.isContentEditable) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div role="search" className="relative w-full max-w-xl">
      <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate" aria-hidden />
      <input
        ref={input}
        type="search"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setValue('');
            input.current?.blur();
          }
        }}
        aria-label="Search emails"
        placeholder="Search emails"
        className="h-10 w-full rounded-full border border-line bg-surface pl-10 pr-16 text-[14px] placeholder:text-slate hover:border-slate/50 [&::-webkit-search-cancel-button]:hidden"
      />
      {value ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            setValue('');
            input.current?.focus();
          }}
          className="absolute right-2.5 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-full text-slate hover:bg-mint"
        >
          <X className="size-4" aria-hidden />
        </button>
      ) : (
        <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-md border border-line px-1.5 text-[12px] text-slate sm:block">/</kbd>
      )}
    </div>
  );
}
