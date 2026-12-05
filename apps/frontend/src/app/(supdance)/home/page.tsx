import type { Metadata } from 'next';
import { SupdanceHomePage } from '@gitroom/frontend/components/supdance/home/home-page';
import { getSupdancePublicConfig } from '@gitroom/frontend/server/supdance-public-config';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'SupDance GO · 社交内容发布工作台',
  description:
    '在 SupDance GO 统一创作、排程与发布社交内容。授权自己的社交账号，无需自行配置开发者密钥，让创作者和团队专注内容。',
  icons: { icon: '/supdance-go.svg' },
};

export default async function HomePage() {
  return <SupdanceHomePage {...await getSupdancePublicConfig()} />;
}
