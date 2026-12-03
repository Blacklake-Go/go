import type { Metadata } from 'next';
import { pricing } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
import { SUPDANCE_PLAN_IDS } from '@gitroom/helpers/supdance/plan-selection';
import { getSupdanceCapabilities } from '@gitroom/helpers/configuration/supdance-capabilities';
import {
  getSupdanceConnectableProviders,
  getSupdanceSaasConfigurationIssues,
  isSupdanceSaasEnabled,
} from '@gitroom/helpers/configuration/supdance-saas.configuration';
import { SupdancePricingPage } from '@gitroom/frontend/components/supdance/pricing/pricing-page';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: '订阅方案 · SupDance GO',
  description:
    'SupDance GO 社交内容发布工作台。统一应用授权，无需自行配置开发者密钥，连接账号即可管理内容与定时发布。',
  icons: { icon: '/supdance-go.svg' },
};

const planDetails = {
  STANDARD: { name: 'Standard', description: '为独立创作者准备' },
  TEAM: { name: 'Team', description: '适合成长中的品牌团队' },
  PRO: { name: 'Pro', description: '为多渠道运营而生' },
  ULTIMATE: { name: 'Ultimate', description: '适合工作室与代运营团队' },
};
const providerNames: Record<string, string> = {
  x: 'X',
  facebook: 'Facebook',
  instagram: 'Instagram',
  'instagram-standalone': 'Instagram',
  linkedin: 'LinkedIn',
  'linkedin-page': 'LinkedIn Page',
  youtube: 'YouTube',
  tiktok: 'TikTok',
  threads: 'Threads',
  pinterest: 'Pinterest',
  reddit: 'Reddit',
  discord: 'Discord',
  slack: 'Slack',
  mastodon: 'Mastodon',
  twitch: 'Twitch',
  kick: 'Kick',
  gmb: 'Google Business',
};
const publicHttpsUrl = (value?: string) => {
  try {
    const url = new URL(value || '');
    return url.protocol === 'https:' && !url.username && !url.password
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
};

export default async function PricingPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string }>;
}) {
  const query = await searchParams;
  const mode = isSupdanceSaasEnabled();
  const channels = mode ? getSupdanceConnectableProviders() : [];
  const supportEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
    process.env.SUPDANCE_SUPPORT_EMAIL || ''
  )
    ? process.env.SUPDANCE_SUPPORT_EMAIL!
    : undefined;
  return (
    <SupdancePricingPage
      plans={SUPDANCE_PLAN_IDS.map((id) => ({
        ...pricing[id],
        id,
        ...planDetails[id],
      }))}
      initialPeriod={query.period === 'YEARLY' ? 'YEARLY' : 'MONTHLY'}
      channels={[...new Set(channels.map((id) => providerNames[id] || id))]}
      acceptingCustomers={
        mode &&
        channels.length > 0 &&
        getSupdanceSaasConfigurationIssues().length === 0
      }
      termsUrl={publicHttpsUrl(process.env.SUPDANCE_TERMS_URL)}
      privacyUrl={publicHttpsUrl(process.env.SUPDANCE_PRIVACY_URL)}
      sourceUrl={
        publicHttpsUrl(process.env.SUPDANCE_SOURCE_URL) ||
        'https://github.com/Blacklake-Go/go'
      }
      supportEmail={supportEmail}
      capabilities={getSupdanceCapabilities()}
    />
  );
}
