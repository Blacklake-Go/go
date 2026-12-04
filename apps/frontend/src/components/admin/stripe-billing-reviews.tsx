'use client';

import { useState } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';

const labels: Record<string, string> = {
  missing_entitlement: '商户订阅已生效，组织尚未开通', extra_entitlement: '组织仍有权益，商户无有效订阅',
  plan_mismatch: '套餐或计费周期不一致', identifier_mismatch: '订阅关联号不一致',
  trial_mismatch: '试用状态不一致', cancellation_mismatch: '期末取消日期不一致', channel_limit_mismatch: '渠道额度不一致',
  multiple_active: '同一客户有多个有效订阅',
  invalid_plan: '商户订阅的套餐信息不完整', owner_changed: '客户归属已变化', unavailable: '无法核实商户或客户归属',
  missing_customer: '现有 Stripe 订阅缺少客户绑定', started: '处理中', interrupted: '处理曾中断',
  verified: '已复核一致', unconfirmed: '尚未确认，请核查',
};
type Review = { id: string; organizationId: string; customerId: string; subscriptionId: string | null;
  revision: number; canRepair: boolean; status: string; checkedAt: string; localPlan: string | null; merchantPlan: string | null };
type Report = { configured: boolean; environment?: string; checked: number; rows: Review[]; next: string | null;
  actions: {id: string; actorId: string; before: string; result: string; createdAt: string; review: {organizationId: string}}[] };
const base = '/admin/payments/stripe/reviews';

export function StripeBillingReviews() {
  const fetch = useFetch();
  const [after, setAfter] = useState('');
  const [selected, setSelected] = useState<Pick<Review, 'id' | 'revision'> | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const {data, error, mutate, isValidating} = useSWR<Report>(after ? base+'?after='+encodeURIComponent(after) : base, async (url: string) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error('读取失败');
    return response.json();
  });
  async function repair(row: Review) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch(base+'/'+encodeURIComponent(row.id)+'/sync', {method:'POST', body:JSON.stringify({revision:row.revision})});
      setMessage(response.ok ? '已同步，并已重新核对商户与组织权益。' : '未确认同步结果，请刷新差异和操作记录。');
    } catch { setMessage('连接中断，请查询操作记录。'); }
    finally { setSelected(null); setBusy(false); void mutate(); }
  }
  return <section className="w-full max-w-3xl space-y-3 rounded border p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-semibold">订阅对账</h2>
      <button className="rounded border px-3 py-1" disabled={isValidating || busy} onClick={() => void mutate()}>刷新差异</button></div>
    {error ? <p role="alert">读取对账记录失败。</p> : !data ? <p>正在读取…</p> : !data.configured ?
      <p>请先绑定测试或正式 Stripe 商户。</p> : <>
      <p>{data.environment === 'live' ? '正式商户' : '测试商户'} · 已核对 {data.checked} 个组织</p>
      {!data.rows.length && <p>{after ? '本页没有待核查差异。' : data.checked ? '当前没有待核查差异。' : '等待 worker 首次核对。'}</p>}
      {data.rows.map(row => <article className="space-y-1 break-words border-t py-3" key={row.id}>
        <h3 className="font-semibold">{labels[row.status] || row.status}</h3>
        <p>组织 {row.organizationId} · 客户 {row.customerId || '未绑定'}</p>
        <p>组织套餐 {row.localPlan || '—'} · 商户套餐 {row.merchantPlan || '—'}</p>
        <p className="text-sm">核对时间 {new Date(row.checkedAt).toLocaleString()}{row.subscriptionId && ' · '+row.subscriptionId}</p>
        {row.canRepair && (selected?.id === row.id && selected.revision === row.revision ?
          <div className="flex flex-wrap items-center gap-2"><span>按当前商户状态更新该组织权益？</span>
            <button className="rounded border px-3 py-1" disabled={busy} onClick={() => void repair(row)}>确认同步</button>
            <button disabled={busy} onClick={() => setSelected(null)}>取消</button></div> :
          <button className="rounded border px-3 py-1" disabled={busy} onClick={() => setSelected({id:row.id, revision:row.revision})}>重新同步</button>)}
      </article>)}
      <div className="flex gap-3">{after && <button disabled={busy} onClick={() => setAfter('')}>回到首页</button>}
        {data.next && <button disabled={busy} onClick={() => setAfter(data.next!)}>下一页</button>}</div>
      {!!data.actions.length && <details><summary className="cursor-pointer">最近同步记录</summary><ul className="divide-y">
        {data.actions.map(a => <li key={a.id} className="break-words py-2">{new Date(a.createdAt).toLocaleString()} · {a.review.organizationId}
          <br/>{labels[a.before]} · {labels[a.result]} · 操作人 {a.actorId}</li>)}</ul></details>}
    </>}
    {message && <p role="status">{message}</p>}
  </section>;
}
