import type { Metadata } from 'next';
import { pricing } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
import { SUPDANCE_PLAN_IDS } from '@gitroom/helpers/supdance/plan-selection';
import { getSupdanceCapabilities } from '@gitroom/helpers/configuration/supdance-capabilities';
import { SupdancePricingPage } from '@gitroom/frontend/components/supdance/pricing/pricing-page';
import { getSupdancePublicConfig } from '@gitroom/frontend/components/supdance/public-config';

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
export default async function PricingPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string }>;
}) {
  const query = await searchParams;
  return (
    <SupdancePricingPage
      {...getSupdancePublicConfig()}
      plans={SUPDANCE_PLAN_IDS.map((id) => ({
        ...pricing[id],
        id,
        ...planDetails[id],
      }))}
      initialPeriod={query.period === 'YEARLY' ? 'YEARLY' : 'MONTHLY'}
      capabilities={getSupdanceCapabilities()}
    />
  );
}
