"use client";

import { MoreHorizontal } from "lucide-react";
import { Button, Popover, cx, usePopover } from "./ui";

export interface MenuItem {
  label: string;
  onSelect: () => void;
  danger?: boolean;
}

/** A "more actions" button for the things that don't deserve a button of their own. */
export function ActionsMenu({ items, label = "More actions" }: { items: MenuItem[]; label?: string }) {
  const popover = usePopover();
  return (
    <>
      <Button
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={popover.isOpen}
        className="px-2!"
        onClick={(e) => popover.open(e.currentTarget)}
      >
        <MoreHorizontal size={16} />
      </Button>
      <Popover anchor={popover.anchor} onClose={popover.close} width={200} align="end">
        <ul role="menu" className="p-1">
          {items.map((item) => (
            <li key={item.label} role="none">
              <button
                type="button"
                role="menuitem"
                className={cx(
                  "w-full rounded-lg px-2.5 py-1.5 text-left text-[13px] hover:bg-ink/5",
                  item.danger && "text-critical-ink",
                )}
                onClick={() => {
                  popover.close();
                  item.onSelect();
                }}
              >
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      </Popover>
    </>
  );
}
