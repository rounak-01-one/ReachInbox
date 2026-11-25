import type { ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from './Button';

export const Skeleton = ({ className = '' }: { className?: string }) => (
  <div
    aria-hidden
    className={`rounded-md bg-[linear-gradient(90deg,var(--color-line)_25%,var(--color-paper)_50%,var(--color-line)_75%)] bg-[length:200%_100%] animate-[shimmer_1.4s_linear_infinite] ${className}`}
  />
);

export function EmptyState({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3 py-16 max-w-md">
      <p className="text-xl font-semibold">{title}</p>
      <p className="text-slate leading-relaxed">{children}</p>
      {action}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-panel border border-brick/30 bg-brick-wash p-4 text-brick">
      <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden />
      <div className="flex-1">
        <p className="font-medium">{message}</p>
      </div>
      {onRetry && (
        <Button variant="secondary" className="h-8 px-4" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}
