"use client";

import {
  type CSSProperties,
  type ReactElement,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

export interface ChartContextMenuAnchor {
  x: number;
  y: number;
}

export interface ChartContextMenuHeader {
  title: string;
  subtitle?: string;
}

export interface ChartContextMenuActionItem {
  type?: "item";
  id: string;
  label: string;
  icon?: ReactNode;
  shortcut?: string;
  disabled?: boolean;
  /** Optional explanation displayed when `disabled` is true. */
  disabledReason?: string;
  destructive?: boolean;
  onSelect?: () => void;
  /** Nested submenu items (for example "Drill down by ▸"). */
  children?: readonly ChartContextMenuItem[];
}

export interface ChartContextMenuDividerItem {
  type: "divider";
  id: string;
}

export type ChartContextMenuItem = ChartContextMenuActionItem | ChartContextMenuDividerItem;

export interface ChartContextMenuProps {
  open: boolean;
  anchor: ChartContextMenuAnchor;
  header?: ChartContextMenuHeader;
  items: readonly ChartContextMenuItem[];
  onClose: () => void;
  restoreFocusTo?: HTMLElement | null;
  ariaLabel?: string;
  className?: string;
  style?: CSSProperties;
}

const VIEWPORT_PADDING = 8;
const SUBMENU_OFFSET = 4;

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

function isActionItem(item: ChartContextMenuItem): item is ChartContextMenuActionItem {
  return item.type !== "divider";
}

function hasSubmenu(item: ChartContextMenuActionItem): boolean {
  return Array.isArray(item.children) && item.children.length > 0;
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function isCoarsePointer(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(pointer: coarse)").matches;
}

function findNextEnabledIndex(
  items: readonly ChartContextMenuActionItem[],
  fromIndex: number,
  step: 1 | -1,
): number {
  const count = items.length;
  if (count === 0) return -1;
  for (let offset = 1; offset <= count; offset += 1) {
    const idx = (fromIndex + step * offset + count) % count;
    if (!items[idx]?.disabled) return idx;
  }
  return -1;
}

function findFirstEnabledIndex(items: readonly ChartContextMenuActionItem[]): number {
  return items.findIndex((item) => !item.disabled);
}

function findLastEnabledIndex(items: readonly ChartContextMenuActionItem[]): number {
  for (let i = items.length - 1; i >= 0; i -= 1) {
    if (!items[i]?.disabled) return i;
  }
  return -1;
}

function clampMenuPosition(
  anchor: ChartContextMenuAnchor,
  width: number,
  height: number,
  vw: number,
  vh: number,
): { left: number; top: number } {
  let left = anchor.x;
  let top = anchor.y;

  if (width > 0 && left + width > vw - VIEWPORT_PADDING) {
    const flipped = anchor.x - width;
    left = flipped >= VIEWPORT_PADDING ? flipped : vw - width - VIEWPORT_PADDING;
  }
  if (height > 0 && top + height > vh - VIEWPORT_PADDING) {
    const flipped = anchor.y - height;
    top = flipped >= VIEWPORT_PADDING ? flipped : vh - height - VIEWPORT_PADDING;
  }

  return {
    left: Math.max(VIEWPORT_PADDING, Math.round(left)),
    top: Math.max(VIEWPORT_PADDING, Math.round(top)),
  };
}

function computeSubmenuPosition(
  triggerRect: DOMRect,
  submenuWidth: number,
  submenuHeight: number,
  vw: number,
  vh: number,
): { left: number; top: number; flippedLeft: boolean } {
  const rightCandidate = triggerRect.right + SUBMENU_OFFSET;
  const fitsRight = submenuWidth <= 0 || rightCandidate + submenuWidth <= vw - VIEWPORT_PADDING;

  let left: number;
  let flippedLeft = false;
  if (fitsRight) {
    left = rightCandidate;
  } else {
    flippedLeft = true;
    const leftCandidate = triggerRect.left - submenuWidth - SUBMENU_OFFSET;
    left = Math.max(VIEWPORT_PADDING, leftCandidate);
  }

  let top = triggerRect.top - 4;
  if (submenuHeight > 0 && top + submenuHeight > vh - VIEWPORT_PADDING) {
    top = Math.max(VIEWPORT_PADDING, vh - submenuHeight - VIEWPORT_PADDING);
  }

  return {
    left: Math.max(VIEWPORT_PADDING, Math.round(left)),
    top: Math.max(VIEWPORT_PADDING, Math.round(top)),
    flippedLeft,
  };
}

const baseSurfaceStyle: CSSProperties = {
  position: "fixed",
  zIndex: 60,
  width: "264px",
  maxWidth: "calc(100vw - 16px)",
  padding: "4px",
  borderRadius: "var(--radius)",
  border: "1px solid var(--border)",
  backgroundColor: "var(--popover)",
  color: "var(--popover-foreground)",
  boxShadow: "0 10px 28px -6px rgb(0 0 0 / 0.22)",
  outline: "none",
  fontSize: "13px",
  lineHeight: 1.35,
  userSelect: "none",
};

const headerStyle: CSSProperties = {
  padding: "6px 10px 8px",
  borderBottom: "1px solid var(--border)",
  marginBottom: "4px",
};

const headerTitleStyle: CSSProperties = {
  fontWeight: 600,
  fontSize: "13px",
  color: "var(--popover-foreground)",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

const headerSubtitleStyle: CSSProperties = {
  marginTop: "2px",
  fontSize: "12px",
  color: "var(--muted-foreground)",
  fontVariantNumeric: "tabular-nums",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

const dividerStyle: CSSProperties = {
  height: "1px",
  margin: "4px 0",
  border: "none",
  backgroundColor: "var(--border)",
};

const baseItemStyle: CSSProperties = {
  display: "flex",
  width: "100%",
  alignItems: "center",
  gap: "8px",
  padding: "6px 10px",
  border: "none",
  borderRadius: "calc(var(--radius) - 2px)",
  backgroundColor: "transparent",
  color: "var(--popover-foreground)",
  fontSize: "13px",
  textAlign: "left",
  cursor: "pointer",
  outline: "none",
};

const iconSlotStyle: CSSProperties = {
  display: "inline-flex",
  width: "16px",
  height: "16px",
  flexShrink: 0,
  alignItems: "center",
  justifyContent: "center",
  color: "var(--muted-foreground)",
};

const labelColumnStyle: CSSProperties = {
  display: "flex",
  minWidth: 0,
  flex: 1,
  flexDirection: "column",
};

const disabledReasonStyle: CSSProperties = {
  fontSize: "11px",
  color: "var(--muted-foreground)",
  marginTop: "1px",
};

const trailingSlotStyle: CSSProperties = {
  marginLeft: "auto",
  flexShrink: 0,
  fontSize: "11px",
  color: "var(--muted-foreground)",
};

/**
 * Zero-dependency, WAI-ARIA compliant portal context menu with nested submenus,
 * viewport-edge clamping, roving keyboard focus, Escape isolation, and focus restoration.
 */
export function ChartContextMenu({
  open,
  anchor,
  header,
  items,
  onClose,
  restoreFocusTo,
  ariaLabel = "Chart mark actions",
  className,
  style,
}: ChartContextMenuProps): ReactElement | null {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const submenuRef = useRef<HTMLDivElement | null>(null);
  const rootItemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const subItemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const previousActiveRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const restoreFocusToRef = useRef(restoreFocusTo);
  restoreFocusToRef.current = restoreFocusTo;

  const [mounted, setMounted] = useState(false);
  const [entered, setEntered] = useState(false);
  const [position, setPosition] = useState<{ left: number; top: number }>(() => ({
    left: anchor.x,
    top: anchor.y,
  }));
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const [openSubmenuId, setOpenSubmenuId] = useState<string | null>(null);
  const [activeSubIndex, setActiveSubIndex] = useState<number>(-1);
  const [submenuPosition, setSubmenuPosition] = useState<{
    left: number;
    top: number;
    flippedLeft: boolean;
  } | null>(null);

  const rootActions = useMemo(() => items.filter(isActionItem), [items]);
  const rootActionsRef = useRef(rootActions);
  rootActionsRef.current = rootActions;
  const openSubmenuParentIndex = useMemo(
    () => (openSubmenuId ? rootActions.findIndex((item) => item.id === openSubmenuId) : -1),
    [openSubmenuId, rootActions],
  );
  const openSubmenuParent =
    openSubmenuParentIndex >= 0 ? rootActions[openSubmenuParentIndex] : undefined;
  const subItems = useMemo(() => openSubmenuParent?.children ?? [], [openSubmenuParent]);
  const subActions = useMemo(() => subItems.filter(isActionItem), [subItems]);

  const reducedMotion = open ? prefersReducedMotion() : false;
  const coarsePointer = open ? isCoarsePointer() : false;

  const restoreFocus = useCallback(() => {
    const target = restoreFocusToRef.current ?? previousActiveRef.current;
    if (target?.isConnected) {
      target.focus();
    }
  }, []);

  const closeAndRestore = useCallback(() => {
    onCloseRef.current();
    restoreFocus();
  }, [restoreFocus]);

  // Mark client mount for safe SSR hydration.
  useEffect(() => {
    setMounted(true);
  }, []);

  // Reset internal focus/submenu state and manage focus when open/anchor transitions.
  useEffect(() => {
    if (!open || !mounted || typeof document === "undefined") {
      setOpenSubmenuId(null);
      setActiveSubIndex(-1);
      setSubmenuPosition(null);
      setEntered(false);
      return;
    }

    previousActiveRef.current =
      restoreFocusToRef.current ??
      (document.activeElement instanceof HTMLElement ? document.activeElement : null);

    setOpenSubmenuId(null);
    setActiveSubIndex(-1);
    setSubmenuPosition(null);

    const firstEnabled = findFirstEnabledIndex(rootActionsRef.current);
    setActiveIndex(firstEnabled);

    if (firstEnabled >= 0) {
      rootItemRefs.current[firstEnabled]?.focus();
    } else {
      menuRef.current?.focus();
    }

    if (prefersReducedMotion()) {
      setEntered(true);
      return;
    }

    let raf = 0;
    if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
      raf = window.requestAnimationFrame(() => setEntered(true));
      return () => window.cancelAnimationFrame(raf);
    }
    setEntered(true);
    return undefined;
  }, [open, mounted, anchor.x, anchor.y]);

  // Clamp root menu within viewport bounds synchronously before paint.
  useIsomorphicLayoutEffect(() => {
    if (!open || !mounted || typeof window === "undefined") return;
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const next = clampMenuPosition(
      anchor,
      rect.width,
      rect.height,
      window.innerWidth,
      window.innerHeight,
    );
    setPosition((prev) => (prev.left === next.left && prev.top === next.top ? prev : next));
  }, [open, mounted, anchor.x, anchor.y, items, header]);

  // Clamp open submenu relative to its parent trigger within viewport bounds.
  useIsomorphicLayoutEffect(() => {
    if (
      !open ||
      !mounted ||
      !openSubmenuId ||
      openSubmenuParentIndex < 0 ||
      typeof window === "undefined"
    ) {
      setSubmenuPosition(null);
      return;
    }
    const triggerEl = rootItemRefs.current[openSubmenuParentIndex];
    const subEl = submenuRef.current;
    if (!triggerEl) return;
    const triggerRect = triggerEl.getBoundingClientRect();
    const subRect = subEl?.getBoundingClientRect();
    const next = computeSubmenuPosition(
      triggerRect,
      subRect?.width ?? 220,
      subRect?.height ?? 160,
      window.innerWidth,
      window.innerHeight,
    );
    setSubmenuPosition((prev) =>
      prev &&
      prev.left === next.left &&
      prev.top === next.top &&
      prev.flippedLeft === next.flippedLeft
        ? prev
        : next,
    );
  }, [open, mounted, openSubmenuId, openSubmenuParentIndex, subItems, position]);

  // Focus active submenu item when submenu opens via keyboard.
  useEffect(() => {
    if (!open || !openSubmenuId || activeSubIndex < 0) return;
    subItemRefs.current[activeSubIndex]?.focus();
  }, [open, openSubmenuId, activeSubIndex]);

  // Global capture-phase Escape + outside pointerdown / scroll / resize dismissal.
  useEffect(() => {
    if (!open || typeof window === "undefined") return;

    const handleWindowKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeAndRestore();
      } else if (event.key === "Tab") {
        onCloseRef.current();
      }
    };

    const handlePointerDown = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (menuRef.current?.contains(target)) return;
      if (submenuRef.current?.contains(target)) return;
      onCloseRef.current();
    };

    const handleScroll = (event: Event) => {
      const target = event.target;
      if (target instanceof Node) {
        if (menuRef.current?.contains(target)) return;
        if (submenuRef.current?.contains(target)) return;
      }
      onCloseRef.current();
    };

    const handleResize = () => {
      onCloseRef.current();
    };

    // Capture phase ensures Escape closes the menu BEFORE window bubble listeners such as
    // useDrillDown's escapeToStepBack ever observe it.
    window.addEventListener("keydown", handleWindowKeyDown, true);
    window.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("scroll", handleScroll, true);
    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("keydown", handleWindowKeyDown, true);
      window.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("scroll", handleScroll, true);
      window.removeEventListener("resize", handleResize);
    };
  }, [open, closeAndRestore]);

  const openSubmenuFor = useCallback(
    (item: ChartContextMenuActionItem, focusFirstChild: boolean) => {
      if (item.disabled || !hasSubmenu(item)) return;
      setOpenSubmenuId(item.id);
      if (focusFirstChild) {
        const childrenActions = (item.children ?? []).filter(isActionItem);
        setActiveSubIndex(findFirstEnabledIndex(childrenActions));
      } else {
        setActiveSubIndex(-1);
      }
    },
    [],
  );

  const selectAction = useCallback(
    (item: ChartContextMenuActionItem) => {
      if (item.disabled) return;
      if (hasSubmenu(item)) {
        openSubmenuFor(item, true);
        return;
      }
      item.onSelect?.();
      closeAndRestore();
    },
    [closeAndRestore, openSubmenuFor],
  );

  const handleRootKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = findNextEnabledIndex(rootActions, activeIndex, 1);
      if (next >= 0) {
        setActiveIndex(next);
        setOpenSubmenuId(null);
        setActiveSubIndex(-1);
        rootItemRefs.current[next]?.focus();
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      const prev = findNextEnabledIndex(rootActions, Math.max(activeIndex, 0), -1);
      if (prev >= 0) {
        setActiveIndex(prev);
        setOpenSubmenuId(null);
        setActiveSubIndex(-1);
        rootItemRefs.current[prev]?.focus();
      }
    } else if (event.key === "Home") {
      event.preventDefault();
      const first = findFirstEnabledIndex(rootActions);
      if (first >= 0) {
        setActiveIndex(first);
        rootItemRefs.current[first]?.focus();
      }
    } else if (event.key === "End") {
      event.preventDefault();
      const last = findLastEnabledIndex(rootActions);
      if (last >= 0) {
        setActiveIndex(last);
        rootItemRefs.current[last]?.focus();
      }
    } else if (event.key === "ArrowRight") {
      const current = activeIndex >= 0 ? rootActions[activeIndex] : undefined;
      if (current && !current.disabled && hasSubmenu(current)) {
        event.preventDefault();
        openSubmenuFor(current, true);
      }
    } else if (event.key === "Enter" || event.key === " ") {
      const current = activeIndex >= 0 ? rootActions[activeIndex] : undefined;
      if (current) {
        event.preventDefault();
        selectAction(current);
      }
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeAndRestore();
    }
  };

  const handleSubmenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = findNextEnabledIndex(subActions, activeSubIndex, 1);
      if (next >= 0) {
        setActiveSubIndex(next);
        subItemRefs.current[next]?.focus();
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      const prev = findNextEnabledIndex(subActions, Math.max(activeSubIndex, 0), -1);
      if (prev >= 0) {
        setActiveSubIndex(prev);
        subItemRefs.current[prev]?.focus();
      }
    } else if (event.key === "Home") {
      event.preventDefault();
      const first = findFirstEnabledIndex(subActions);
      if (first >= 0) {
        setActiveSubIndex(first);
        subItemRefs.current[first]?.focus();
      }
    } else if (event.key === "End") {
      event.preventDefault();
      const last = findLastEnabledIndex(subActions);
      if (last >= 0) {
        setActiveSubIndex(last);
        subItemRefs.current[last]?.focus();
      }
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      event.stopPropagation();
      const parentIdx = openSubmenuParentIndex;
      setOpenSubmenuId(null);
      setActiveSubIndex(-1);
      if (parentIdx >= 0) {
        setActiveIndex(parentIdx);
        rootItemRefs.current[parentIdx]?.focus();
      }
    } else if (event.key === "Enter" || event.key === " ") {
      const current = activeSubIndex >= 0 ? subActions[activeSubIndex] : undefined;
      if (current) {
        event.preventDefault();
        selectAction(current);
      }
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeAndRestore();
    }
  };

  if (!open || !mounted || typeof document === "undefined") {
    return null;
  }

  const transitionStyle: CSSProperties = reducedMotion
    ? { opacity: 1, transform: "none" }
    : {
        opacity: entered ? 1 : 0,
        transform: entered ? "scale(1)" : "scale(0.98)",
        transformOrigin: "top left",
        transition: "opacity 120ms ease-out, transform 120ms ease-out",
      };

  const minRowHeight = coarsePointer ? "44px" : "32px";
  let rootActionCursor = 0;
  let subActionCursor = 0;

  return createPortal(
    <>
      <div
        ref={menuRef}
        role="menu"
        aria-label={ariaLabel}
        tabIndex={-1}
        data-chart-context-menu="true"
        className={className}
        onKeyDown={handleRootKeyDown}
        onContextMenu={(event) => event.preventDefault()}
        style={{
          ...baseSurfaceStyle,
          left: `${position.left}px`,
          top: `${position.top}px`,
          ...transitionStyle,
          ...style,
        }}
      >
        {header ? (
          <div role="presentation" style={headerStyle}>
            <div style={headerTitleStyle}>{header.title}</div>
            {header.subtitle ? <div style={headerSubtitleStyle}>{header.subtitle}</div> : null}
          </div>
        ) : null}

        {items.map((item) => {
          if (!isActionItem(item)) {
            return <hr key={item.id} style={dividerStyle} />;
          }

          const actionIndex = rootActionCursor;
          rootActionCursor += 1;
          const isFocused = activeIndex === actionIndex;
          const isSubmenuTrigger = hasSubmenu(item);
          const isSubmenuOpen = isSubmenuTrigger && openSubmenuId === item.id;

          return (
            <button
              key={item.id}
              ref={(el) => {
                rootItemRefs.current[actionIndex] = el;
              }}
              type="button"
              role="menuitem"
              tabIndex={isFocused ? 0 : -1}
              aria-disabled={item.disabled ? "true" : undefined}
              aria-haspopup={isSubmenuTrigger ? "menu" : undefined}
              aria-expanded={isSubmenuTrigger ? isSubmenuOpen : undefined}
              onMouseEnter={() => {
                if (!item.disabled) {
                  setActiveIndex(actionIndex);
                }
                if (isSubmenuTrigger && !item.disabled) {
                  openSubmenuFor(item, false);
                } else {
                  setOpenSubmenuId(null);
                  setActiveSubIndex(-1);
                }
              }}
              onFocus={() => setActiveIndex(actionIndex)}
              onClick={() => selectAction(item)}
              style={{
                ...baseItemStyle,
                minHeight: minRowHeight,
                backgroundColor:
                  (isFocused || isSubmenuOpen) && !item.disabled ? "var(--accent)" : "transparent",
                color: item.disabled
                  ? "var(--muted-foreground)"
                  : item.destructive
                    ? "var(--destructive)"
                    : isFocused || isSubmenuOpen
                      ? "var(--accent-foreground)"
                      : "var(--popover-foreground)",
                opacity: item.disabled ? 0.65 : 1,
                cursor: item.disabled ? "not-allowed" : "pointer",
              }}
            >
              {item.icon !== undefined ? (
                <span aria-hidden="true" style={iconSlotStyle}>
                  {item.icon}
                </span>
              ) : null}
              <span style={labelColumnStyle}>
                <span>{item.label}</span>
                {item.disabled && item.disabledReason ? (
                  <span style={disabledReasonStyle}>{item.disabledReason}</span>
                ) : null}
              </span>
              {isSubmenuTrigger ? (
                <span aria-hidden="true" style={trailingSlotStyle}>
                  ▸
                </span>
              ) : item.shortcut ? (
                <span style={trailingSlotStyle}>{item.shortcut}</span>
              ) : null}
            </button>
          );
        })}
      </div>

      {openSubmenuParent && subItems.length > 0 ? (
        <div
          ref={submenuRef}
          role="menu"
          aria-label={openSubmenuParent.label}
          tabIndex={-1}
          data-chart-context-submenu="true"
          data-flipped-left={submenuPosition?.flippedLeft ? "true" : "false"}
          onKeyDown={handleSubmenuKeyDown}
          onContextMenu={(event) => event.preventDefault()}
          style={{
            ...baseSurfaceStyle,
            width: "212px",
            left: `${submenuPosition?.left ?? position.left + 268}px`,
            top: `${submenuPosition?.top ?? position.top}px`,
            ...transitionStyle,
          }}
        >
          {subItems.map((child) => {
            if (!isActionItem(child)) {
              return <hr key={child.id} style={dividerStyle} />;
            }

            const subIdx = subActionCursor;
            subActionCursor += 1;
            const isSubFocused = activeSubIndex === subIdx;

            return (
              <button
                key={child.id}
                ref={(el) => {
                  subItemRefs.current[subIdx] = el;
                }}
                type="button"
                role="menuitem"
                tabIndex={isSubFocused ? 0 : -1}
                aria-disabled={child.disabled ? "true" : undefined}
                onMouseEnter={() => {
                  if (!child.disabled) setActiveSubIndex(subIdx);
                }}
                onFocus={() => setActiveSubIndex(subIdx)}
                onClick={() => selectAction(child)}
                style={{
                  ...baseItemStyle,
                  minHeight: minRowHeight,
                  backgroundColor:
                    isSubFocused && !child.disabled ? "var(--accent)" : "transparent",
                  color: child.disabled
                    ? "var(--muted-foreground)"
                    : child.destructive
                      ? "var(--destructive)"
                      : isSubFocused
                        ? "var(--accent-foreground)"
                        : "var(--popover-foreground)",
                  opacity: child.disabled ? 0.65 : 1,
                  cursor: child.disabled ? "not-allowed" : "pointer",
                }}
              >
                {child.icon !== undefined ? (
                  <span aria-hidden="true" style={iconSlotStyle}>
                    {child.icon}
                  </span>
                ) : null}
                <span style={labelColumnStyle}>
                  <span>{child.label}</span>
                  {child.disabled && child.disabledReason ? (
                    <span style={disabledReasonStyle}>{child.disabledReason}</span>
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
    </>,
    document.body,
  );
}
