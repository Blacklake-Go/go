import { StripePriceSettings } from '@gitroom/frontend/components/admin/stripe-price-settings';

export const dynamic = 'force-dynamic';
export const metadata = { title: '支付配置 · Supdance Go' };

export default function Page() {
  return <StripePriceSettings />;
}
