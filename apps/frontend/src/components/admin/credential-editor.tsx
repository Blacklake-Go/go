'use client';

import { FormEvent, type ReactNode, useState } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';

type Revision = { version: number; action: string; fields: string[]; createdAt: string };
type Result = {
  version: number; environment: string; source: string; effective: Revision | null;
  environmentFields: string[]; editableFields: string[]; sharedWith?: string[]; webhookUrl?: string; setupClosed?: boolean; history: Revision[];
};
const actions: Record<string, string> = {
  draft: '保存草稿', validate: '校验字段', activate: '激活', disable: '暂停新连接', rollback: '恢复版本',
};
const buttonStyle = 'rounded border border-current px-3 py-2 disabled:opacity-40';

export function CredentialEditor({ endpoint, title, onChange, children, payment = false }: {
  endpoint: string; title: string; onChange: () => Promise<unknown>; children?: ReactNode; payment?: boolean;
}) {
  const fetch = useFetch();
  const Heading = payment ? 'h2' : 'h1';
  const actionNames: Record<string, string> = { ...actions, disable: payment ? '暂停新购' : '暂停新连接' };
  const { data, error, mutate } = useSWR<Result>(endpoint, async (url: string) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error('无法读取凭据配置');
    return response.json();
  });
  const fields = data?.editableFields || [];
  const [revokePreviousSigner, setRevokePreviousSigner] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const latest = data?.history[0];

  async function change(action: string, extra: Record<string, unknown> = {}) {
    if (!data || busy) return;
    setBusy(true);
    setNotice('');
    try {
      const response = await fetch(endpoint + '/' + action, {
        method: 'POST', body: JSON.stringify({ expectedVersion: data.version,
          ...(payment && revokePreviousSigner && ['activate', 'rollback'].includes(action) ? { revokePreviousSigner: true } : {}), ...extra }),
      });
      if (!response.ok) {
        const message = payment ? (await response.json().catch(() => ({}))).message : undefined;
        const reasons: Record<string, string> = {
          'Merchant validation failed: wrong-merchant': '密钥所属商户与商户 ID 不一致。',
          'Merchant validation failed: environment': '请核对密钥与测试或正式环境是否一致。',
          'Merchant validation failed: invalid-prices': '商户价格未通过校验，请核对八个有效的 USD 价格。',
          'Merchant validation failed: merchant-unavailable': '读取商户失败，请核对密钥、读取权限和网络。',
          'Merchant validation failed: merchant-disabled': 'Stripe 正式商户的收款或提现尚未启用。',
          'Webhook signing key is incomplete': '请填写该环境 Webhook 接收地址的签名密钥。',
          'Changing merchant accounts requires a subscription migration': '已有订阅绑定原商户，更换商户需要迁移。',
        };
        setNotice((typeof message === 'string' && Object.prototype.hasOwnProperty.call(reasons, message) && reasons[message]) ||
          (response.status === 409 ? '配置版本或操作顺序已变化，请复核当前记录。' : '操作未完成，请检查权限、加密配置及字段。'));
      } else setNotice(actionNames[action] + '已完成。');
      await Promise.all([mutate(), onChange()]);
    } catch {
      setNotice('无法确认保存结果，请刷新查看最新版本。');
    } finally {
      setBusy(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const input = new FormData(form);
    const values: Record<string, string | null> = {};
    for (const field of fields) {
      if (input.has('clear-' + field)) values[field] = null;
      else if (input.get(field)) values[field] = String(input.get(field));
    }
    form.reset();
    void change('draft', { values });
  }

  if (!data) return <p role="status" className="p-5">{error ? '无法读取凭据配置。' : '正在读取凭据配置…'}</p>;
  return (
    <>
      <Heading className="text-2xl font-semibold">{title}</Heading>
      {children}
      {!!data.sharedWith?.length && <p>此应用与 {data.sharedWith.join('、')} 共享凭据和暂停状态。</p>}
      {data.webhookUrl && <p className="break-all">Webhook 接收地址 <code>{data.webhookUrl}</code></p>}
      {data.setupClosed && <p>部署处于配置模式，当前暂停新购。</p>}
      <p>环境 {data.environment} · 当前来源 {data.source === 'database' ? '数据库' : '部署配置'} ·
        {data.effective ? ' 生效版本 ' + data.effective.version : ' 使用环境配置'}
        {data.effective?.action === 'disable' && ' · 已' + actionNames.disable}</p>
      <form onSubmit={save} className="flex max-w-lg flex-col gap-3">
        {fields.map(field => <fieldset key={field} className="flex flex-col gap-1">
          <label htmlFor={field}>{field}</label>
          <input type="password" id={field} name={field} autoComplete="new-password" maxLength={4096}
            placeholder={(latest?.fields ?? data.environmentFields).includes(field) ? '已设置，留空保留' : '尚未设置'}
            className="rounded border bg-transparent p-2" />
          <label><input type="checkbox" name={'clear-' + field} /> 从草稿中清除此字段</label>
        </fieldset>)}
        <button className={buttonStyle} disabled={busy} type="submit">保存草稿</button>
      </form>
      {payment && <label><input type="checkbox" checked={revokePreviousSigner} onChange={e => setRevokePreviousSigner(e.target.checked)} /> 激活或恢复版本时立即撤销旧签名密钥</label>}
      <div className="flex flex-wrap gap-2">
        <button className={buttonStyle} disabled={busy || latest?.action !== 'draft'} onClick={() => change('validate')}>校验字段</button>
        <button className={buttonStyle} disabled={busy || latest?.action !== 'validate'} onClick={() => change('activate')}>激活已校验版本</button>
        <button className={buttonStyle} disabled={busy || data.effective?.action === 'disable'} onClick={() => change('disable')}>{actionNames.disable}</button>
      </div>
      <p role="status" aria-live="polite">{notice}</p>
      <section><h2 className="font-semibold">变更记录</h2>
        <ul>{data.history.map(row => <li key={row.version} className="flex flex-wrap items-center gap-3 py-1">
          <span>v{row.version} · {actionNames[row.action]} · {new Date(row.createdAt).toLocaleString()}</span>
          {['activate', 'rollback'].includes(row.action) && row.version !== data.effective?.version &&
            <button className={buttonStyle} disabled={busy} onClick={() => change('rollback', { sourceVersion: row.version })}>恢复 v{row.version}</button>}
        </li>)}</ul>
      </section>

    </>
  );
}
