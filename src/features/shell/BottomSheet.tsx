import { useEffect, useRef, useState, type ReactNode } from 'react';
import styles from './BottomSheet.module.css';

export interface BottomSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title?: string;
  readonly subtitle?: string;
  readonly expanded?: boolean;
  readonly onExpandedChange?: (expanded: boolean) => void;
  readonly headerExtra?: ReactNode;
  readonly children: ReactNode;
}

/**
 * Reusable editorial Bottom Sheet with drag-to-dismiss, expand toggle,
 * and Android virtual keyboard (`visualViewport`) adaptation.
 */
export function BottomSheet({
  open,
  onClose,
  title,
  subtitle,
  expanded = false,
  onExpandedChange,
  headerExtra,
  children,
}: BottomSheetProps) {
  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [viewportBottomInset, setViewportBottomInset] = useState(0);
  const startYRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  // Keep the sheet above Android's virtual keyboard without locking internal scroll.
  useEffect(() => {
    if (!open || !window.visualViewport) {
      return;
    }
    const vv = window.visualViewport;
    const syncViewport = () => {
      const keyboardHeight = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setViewportBottomInset(keyboardHeight > 60 ? keyboardHeight : 0);
    };
    syncViewport();
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    return () => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
    };
  }, [open]);

  if (!open) {
    return null;
  }

  const effectiveBottomInset = viewportBottomInset;

  const handlePointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    startYRef.current = event.clientY;
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (startYRef.current === null) {
      return;
    }
    const delta = event.clientY - startYRef.current;
    if (delta > 0) {
      setDragY(delta);
    } else if (delta < -48 && onExpandedChange && !expanded) {
      onExpandedChange(true);
      startYRef.current = event.clientY;
      setDragY(0);
    }
  };

  const handlePointerUp = () => {
    if (dragY > 90) {
      setDragY(0);
      setDragging(false);
      startYRef.current = null;
      onClose();
      return;
    }
    setDragY(0);
    setDragging(false);
    startYRef.current = null;
  };

  return (
    <>
      <div
        className={styles.backdrop}
        data-open={open}
        aria-hidden="true"
        onClick={onClose}
      />
      <section
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-label={title ?? 'Panel de estudio'}
        data-open={open}
        data-expanded={expanded}
        data-dragging={dragging}
        style={{
          bottom: effectiveBottomInset > 0 ? `${String(effectiveBottomInset)}px` : undefined,
          transform: dragY > 0 ? `translateY(${String(dragY)}px)` : undefined,
        }}
      >
        <button
          type="button"
          className={styles.handleBar}
          aria-label={expanded ? 'Contraer panel' : 'Expandir o arrastrar para cerrar'}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onClick={() => {
            if (onExpandedChange) {
              onExpandedChange(!expanded);
            }
          }}
        >
          <span className={styles.handlePill} />
        </button>

        {(title !== undefined || headerExtra !== undefined) && (
          <div className={styles.header}>
            <div className={styles.titleGroup}>
              {title !== undefined && <h2 className={styles.title}>{title}</h2>}
              {subtitle !== undefined && <p className={styles.subtitle}>{subtitle}</p>}
            </div>
            <div className={styles.headerActions}>
              {headerExtra}
              <button
                type="button"
                className={styles.iconBtn}
                aria-label="Cerrar"
                onClick={onClose}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>
        )}

        <div className={styles.body}>{children}</div>
      </section>
    </>
  );
}
