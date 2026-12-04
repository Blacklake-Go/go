'use client';

import { useState } from 'react';
import { CredentialEditor } from './credential-editor';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useUser } from '@gitroom/frontend/components/layout/user.context';

type CatalogEntry = {
  identifier: string; name: string; method: string; configurable: boolean; credentialSets: string[][];
  openForNewConnections: boolean; limitation?: string;
};
const methods: Record<string, string> = {
  'managed-oauth': '平台应用授权', 'account-fields': '账号专属字段',
  'provider-flow': '平台专属连接流程', extension: '浏览器扩展', 'unmanaged-oauth': '未纳入托管',
};
export function ChannelSettings() {
  const user = useUser();
  const fetch = useFetch();
  const permitted = user?.isSuperAdmin && !user.impersonate;
  const catalog = useSWR<CatalogEntry[]>(permitted ? '/admin/channels' : null, async (url: string) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error('无法读取渠道目录');
    return response.json();
  });
  const [channel, setChannel] = useState('youtube');
  if (!permitted) return <p className="p-5">需要平台管理员本人登录。</p>;
  if (!catalog.data) return <p role="status" className="p-5">{catalog.error ? '渠道目录读取失败。' : '正在读取渠道目录…'}</p>;
  const current = catalog.data.find(item => item.identifier === channel);
  return <main className="flex min-w-0 flex-1 flex-col gap-5 p-5">
    <label>选择托管渠道 <select className="rounded border bg-newBgColor p-2"
      value={channel} onChange={event => setChannel(event.target.value)}>
      {catalog.data.filter(item => item.configurable).map(item =>
        <option key={item.identifier} value={item.identifier}>{item.name}</option>)}
    </select></label>
    {current?.configurable && <CredentialEditor key={channel} title={current.name + ' 渠道配置'} endpoint={'/admin/channels/' + channel + '/config'} onChange={() => catalog.mutate()}>
      {channel === 'gmb' && <p>未配置专属 Google 应用时使用 YouTube 的 Google 应用。</p>}
      {current.credentialSets.length > 1 && <p className="break-words text-sm">可用组合 {current.credentialSets.map(g => g.join(' + ')).join(' 或 ')}</p>}
    </CredentialEditor>}
      <details>
        <summary className="cursor-pointer font-semibold">全部渠道{catalog.data ? '（' + catalog.data.length + '）' : ''}</summary>
        {catalog.error && <p role="alert">渠道目录读取失败。</p>}
        <ul className="divide-y">{catalog.data?.map(item => <li key={item.identifier} className="py-2">
          <strong>{item.name}</strong> · {methods[item.method]} · {item.openForNewConnections ? '允许新连接' : '新连接关闭'}
          {item.configurable && ' · 可在此编辑'}
          {item.limitation === 'reconnect-required' && ' · 授权失效时需重新连接'}
          {item.credentialSets.length > 0 && <div className="break-all text-sm">{item.credentialSets.map(group => group.join(' + ')).join(' 或 ')}</div>}
        </li>)}</ul>
      </details>
  </main>;
}
