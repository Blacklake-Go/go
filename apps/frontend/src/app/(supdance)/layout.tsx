import type { ReactNode } from 'react';
import { jakartaSans } from '@gitroom/frontend/fonts/plus-jakarta-sans/plus.jakarta.sans.font';
import styles from '@gitroom/frontend/components/supdance/pricing/pricing.module.css';

export default function SupdancePublicLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <html lang="zh-CN">
      <body className={`${jakartaSans.className} ${styles.body}`}>
        {children}
      </body>
    </html>
  );
}
