import type { ReactNode } from 'react';
import { SourceCodeIcon } from './icons.tsx';
import { InstallLink } from './InstallGuide.tsx';
import styles from './SiteFooter.module.css';

const YEAR = new Date().getFullYear();

/** Upstream project this app is built upon (MIT License). */
const REPOSITORY_URL = 'https://github.com/trekhleb/bible-cross-references';

interface SiteFooterProps {
  /** Page-specific credits, such as data attribution. */
  readonly children?: ReactNode;
  /** Extra class for page-specific spacing (CSS Modules class names may be undefined). */
  readonly className?: string | undefined;
}

/**
 * The minimal site-wide footer: project credit, upstream attribution, install link and data credits.
 */
export function SiteFooter({ children, className }: SiteFooterProps) {
  return (
    <footer className={className ? `${styles.footer} ${className}` : styles.footer}>
      <span className={styles.owner}>
        <span className={styles.copyright}>Bible Conect © {YEAR} · Basado en </span>
        <a
          className={styles.source}
          href={REPOSITORY_URL}
          target="_blank"
          rel="noreferrer"
          title="Proyecto base: trekhleb/bible-cross-references (Licencia MIT)"
          aria-label="Proyecto base: trekhleb/bible-cross-references (Licencia MIT)"
        >
          <SourceCodeIcon />
          <span className={styles.sourceLabel}>trekhleb/bible-cross-references (MIT)</span>
        </a>{' '}
        <InstallLink />
      </span>
      {children !== undefined && <span className={styles.credits}>{children}</span>}
    </footer>
  );
}
