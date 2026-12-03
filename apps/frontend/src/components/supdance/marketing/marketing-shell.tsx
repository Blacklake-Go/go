'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { SupdanceBrand } from '../brand';
import styles from './marketing.module.css';

interface SupdanceMarketingHeaderProps {
  active: 'home' | 'pricing';
  acceptingCustomers: boolean;
  supportEmail?: string;
}

interface SupdanceMarketingFooterProps {
  termsUrl?: string;
  privacyUrl?: string;
  sourceUrl: string;
  supportEmail?: string;
}

const navigation = [
  { label: '产品功能', href: '/home#features' },
  { label: '支持渠道', href: '/home#channels' },
  { label: 'AI 与工作流', href: '/home#workflow' },
  { label: '订阅方案', href: '/pricing' },
];

function safeHttpsUrl(value?: string) {
  try {
    const url = new URL(value || '');
    return url.protocol === 'https:' && !url.username && !url.password
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}

function supportHref(email?: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || '')
    ? `mailto:${encodeURIComponent(email!).replace('%40', '@')}`
    : undefined;
}

function Arrow() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 12h14m-5-5 5 5-5 5" />
    </svg>
  );
}

export function SupdanceMarketingHeader({
  active,
  acceptingCustomers,
  supportEmail,
}: SupdanceMarketingHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  const menuButton = useRef<HTMLButtonElement>(null);
  const ctaHref = acceptingCustomers ? '/auth' : '/pricing';
  const ctaLabel = acceptingCustomers ? '开始使用' : '查看方案';
  const contact = supportHref(supportEmail);
  const closeMenu = () => setMenuOpen(false);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMenuOpen(false);
        menuButton.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1001px)');
    const onViewportChange = () => {
      if (desktop.matches) setMenuOpen(false);
    };
    desktop.addEventListener('change', onViewportChange);
    return () => desktop.removeEventListener('change', onViewportChange);
  }, []);

  const links = navigation.map((link) => (
    <a
      key={link.href}
      href={link.href}
      aria-current={
        active === 'pricing' && link.href === '/pricing' ? 'page' : undefined
      }
      onClick={closeMenu}
    >
      {link.label}
    </a>
  ));

  return (
    <header className={styles.header}>
      <div className={styles.headerInner}>
        <a
          href="/home"
          className={styles.brand}
          aria-label="SupDance GO 首页"
          aria-current={active === 'home' ? 'page' : undefined}
          onClick={closeMenu}
        >
          <SupdanceBrand />
        </a>
        <nav className={styles.desktopNav} aria-label="主要导航">
          {links}
        </nav>
        <div className={styles.headerActions}>
          <a className={styles.desktopLogin} href="/auth/login">
            登录
          </a>
          <a
            className={styles.primaryAction}
            href={ctaHref}
            onClick={closeMenu}
          >
            {ctaLabel}
            <Arrow />
          </a>
          <button
            ref={menuButton}
            className={styles.menuButton}
            type="button"
            aria-label={menuOpen ? '关闭导航菜单' : '打开导航菜单'}
            aria-expanded={menuOpen}
            aria-controls={menuId}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <svg
              aria-hidden="true"
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            >
              {menuOpen ? (
                <path d="m6 6 12 12M6 18 18 6" />
              ) : (
                <path d="M4 7h16M4 12h16M4 17h16" />
              )}
            </svg>
          </button>
        </div>
      </div>
      <nav
        className={styles.mobileMenu}
        id={menuId}
        hidden={!menuOpen}
        aria-label="移动端导航"
      >
        <div className={styles.mobileLinks}>{links}</div>
        <div className={styles.mobileActions}>
          <a className={styles.login} href="/auth/login" onClick={closeMenu}>
            登录
          </a>
          <a
            className={styles.primaryAction}
            href={ctaHref}
            onClick={closeMenu}
          >
            {ctaLabel}
            <Arrow />
          </a>
        </div>
        {contact && (
          <a
            className={styles.mobileSupport}
            href={contact}
            onClick={closeMenu}
          >
            联系运营方
          </a>
        )}
      </nav>
    </header>
  );
}

export function SupdanceMarketingFooter({
  termsUrl,
  privacyUrl,
  sourceUrl,
  supportEmail,
}: SupdanceMarketingFooterProps) {
  const terms = safeHttpsUrl(termsUrl);
  const privacy = safeHttpsUrl(privacyUrl);
  const source = safeHttpsUrl(sourceUrl);
  const contact = supportHref(supportEmail);

  return (
    <footer className={styles.footer}>
      <div className={styles.footerInner}>
        <div className={styles.footerGrid}>
          <div className={styles.footerIntro}>
            <a
              className={styles.brand}
              href="/home"
              aria-label="SupDance GO 首页"
            >
              <SupdanceBrand />
            </a>
            <p className={styles.introText}>
              让好内容，被更多人看见。
              <br />
              从创作到发布，团队在同一处协作。
            </p>
          </div>
          <nav className={styles.footerColumn} aria-label="产品导航">
            <h2 className={styles.columnTitle}>产品</h2>
            <a href="/home#features">内容创作与发布</a>
            <a href="/home#channels">支持的社交渠道</a>
            <a href="/home#workflow">AI 与自动化工作流</a>
            <a href="/pricing">订阅方案</a>
          </nav>
          <nav className={styles.footerColumn} aria-label="使用与支持">
            <h2 className={styles.columnTitle}>使用与支持</h2>
            <a href="/auth/login">登录工作台</a>
            <a href="/auth">账号入口</a>
            <a href="/pricing#faq">常见问题</a>
            {contact && <a href={contact}>联系运营方</a>}
          </nav>
          <nav className={styles.footerColumn} aria-label="项目与政策">
            <h2 className={styles.columnTitle}>项目与政策</h2>
            {source && (
              <a href={source} target="_blank" rel="noopener noreferrer">
                源代码 · AGPL-3.0
              </a>
            )}
            {terms && <a href={terms}>服务条款</a>}
            {privacy && <a href={privacy}>隐私政策</a>}
          </nav>
        </div>
        <div className={styles.footerBottom}>
          <span>SupDance GO</span>
          <span>基于 Postiz 开源软件构建 · SupDance 独立运营</span>
        </div>
      </div>
    </footer>
  );
}
