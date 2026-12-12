import type { HTMLAttributes, KeyboardEvent } from "react";

function activate<E extends HTMLElement>(fn: () => void) {
  return (e: KeyboardEvent<E>) => {
    if (e.target !== e.currentTarget) return; // keys inside a nested control are its own
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fn();
    }
  };
}

/** Props that make a table row act as a link: clickable, focusable, and opened with Enter or Space.
 *  `<tr {...rowLink(() => navigate(...))}>` */
export function rowLink(open: () => void, label?: string): HTMLAttributes<HTMLTableRowElement> {
  return { role: "link", tabIndex: 0, "aria-label": label, onClick: open, onKeyDown: activate(open) };
}

/** Props for a table cell that opens its own drill-down (e.g. one amount in a P&L row): focusable,
 *  opened with Enter or Space, and the click doesn't reach the row. */
export function cellLink(open: () => void, label?: string): HTMLAttributes<HTMLTableCellElement> {
  return {
    role: "button",
    tabIndex: 0,
    "aria-label": label,
    onClick: (e) => {
      e.stopPropagation();
      open();
    },
    onKeyDown: activate(open),
  };
}

/** Props for a row that expands / collapses its child rows. */
export function rowToggle(toggle: () => void, expanded: boolean): HTMLAttributes<HTMLTableRowElement> {
  return { role: "button", tabIndex: 0, "aria-expanded": expanded, onClick: toggle, onKeyDown: activate(toggle) };
}
