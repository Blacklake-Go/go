'use client';

import { StripeBillingReviews } from './stripe-billing-reviews';
import { CredentialEditor } from './credential-editor';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useUser } from '@gitroom/frontend/components/layout/user.context';

type PriceReport = {
  environment: string | null; ready: boolean; status: string;
  rows: { lookupKey: string; cents: number; status: string; priceId: string; productId: string }[];
};
const statusText: Record<string, string> = {
  verified: '已核对', 'missing-merchant': '尚未设置商户 ID',
  environment: '支付环境或密钥模式不匹配', 'wrong-merchant': '密钥所属商户与配置不匹配',
  'merchant-unavailable': '读取商户失败，请核对凭据、读取权限和网络',
  'merchant-disabled': 'Stripe 正式商户的收款或提现尚未启用',
  'changed-binding': '在售价格 ID 已变更，请复核并重新激活商户配置', 'ambiguous-catalog': '商户返回的价格数量异常', 'invalid-prices': '请修正以下价格后重新核对',
  unchecked: '待核对', product: '商品、状态或所属环境不符', currency: '币种应为 USD',
  amount: '固定金额不符', interval: '计费周期或计量方式不符', missing: '缺少有效价格', duplicate: '价格键重复',
};

export function StripePriceSettings() {
  const user = useUser();
  const fetch = useFetch();
  const allowed = user?.isSuperAdmin && !user.impersonate;
  const { data, error, isValidating, mutate } = useSWR<PriceReport>(allowed ? '/admin/payments/stripe/prices' : null, async url => {
    const response = await fetch(url);
    if (!response.ok) throw new Error('无法读取支付配置');
    return response.json();
  }, { revalidateOnFocus: false });
  if (!allowed) return <p className="p-5">需要平台管理员本人登录。</p>;
  return <main className="flex min-w-0 flex-1 flex-col items-start gap-4 p-5">
    <h1 className="text-2xl font-semibold">Stripe 订阅价格</h1>
    <details className="w-full max-w-3xl"><summary className="cursor-pointer py-2 font-semibold">管理商户凭据</summary>
      <section className="flex flex-col gap-3 py-3"><CredentialEditor payment title="Stripe 商户配置" endpoint="/admin/payments/stripe/config" onChange={() => mutate()}>
        <p>激活或恢复版本会重新核对商户和八个价格，并允许新购。部署处于配置模式时继续停售。旧签名密钥默认保留 24 小时。</p>
      </CredentialEditor></section></details>
    <p>按 Stripe 价格查找键核对四个套餐的月付和年付金额。</p>
    <button className="rounded border px-3 py-2 disabled:opacity-50" disabled={isValidating} onClick={() => mutate()}>重新核对</button>
    <p role="status">{error ? '读取失败，请重新核对。' : isValidating ? '正在核对…' :
      data && (data.environment === 'test' ? '测试' : data.environment === 'live' ? '正式' : '环境未配置') + ' · ' + statusText[data.status]}</p>
    {data && <ul className="w-full max-w-3xl divide-y">{data.rows.map(row =>
      <li key={row.lookupKey} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
        <div><strong>{row.lookupKey}</strong><p className="break-all text-sm">{row.priceId}</p></div>
        <span>USD {(row.cents / 100).toFixed(2)}</span><span>{statusText[row.status]}</span>
      </li>)}</ul>}
    <StripeBillingReviews />
  </main>;
}
