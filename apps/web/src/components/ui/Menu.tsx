import type { ReactNode } from 'react';
import * as Dropdown from '@radix-ui/react-dropdown-menu';

/** Thin Radix wrapper: keyboard arrows, focus return and Esc come for free. */
export function Menu({ trigger, label, children }: { trigger: ReactNode; label: string; children: ReactNode }) {
  return (
    <Dropdown.Root>
      <Dropdown.Trigger aria-label={label} className="flex items-center gap-2 rounded-full p-1 pr-2 hover:bg-mint data-[state=open]:bg-mint">
        {trigger}
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content
          align="end"
          sideOffset={8}
          className="z-50 min-w-64 rounded-panel border border-line bg-surface p-1.5 shadow-lift"
        >
          {children}
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}

export const MenuItem = ({ onSelect, children }: { onSelect: () => void; children: ReactNode }) => (
  <Dropdown.Item
    onSelect={onSelect}
    className="flex cursor-pointer items-center gap-2 rounded-input px-3 py-2 text-[14px] outline-none data-[highlighted]:bg-mint"
  >
    {children}
  </Dropdown.Item>
);

export const MenuLabel = ({ children }: { children: ReactNode }) => <div className="px-3 py-2">{children}</div>;
export const MenuSeparator = () => <Dropdown.Separator className="my-1 h-px bg-line" />;
