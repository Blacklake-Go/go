import { FC, ReactNode, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useDecisionModal } from '@gitroom/frontend/components/layout/new-modal';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useUser } from './user.context';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import { TrialTracker } from './gtm.component';
import { NewSubscription } from './new.subscription';

type CheckProps = {check: string; mutate: () => Promise<{tier?: string} | undefined>; children: ReactNode};
type PaymentState = 'checking' | 'confirmed' | 'pending' | 'canceled' | 'unavailable';

export const CheckPayment: FC<CheckProps> = (props) => {
  const user = useUser();
  if (!props.check) return <>{props.children}</>;
  return <CheckPaymentInner key={user?.orgId + '/' + props.check} {...props} />;
};

const CheckPaymentInner: FC<CheckProps> = ({check, mutate, children}) => {
  const fetch = useFetch();
  const user = useUser();
  const { supdanceSaas } = useVariables();
  const t = useT();
  const [state, setState] = useState<PaymentState>('checking');
  const [attempt, setAttempt] = useState(0);
  const allowed = user?.role === 'ADMIN' || user?.role === 'SUPERADMIN';

  useEffect(() => {
    if (!allowed || !/^[a-zA-Z0-9_-]{1,128}$/.test(check)) { setState('unavailable'); return; }
    const controller = new AbortController();
    let next: ReturnType<typeof setTimeout>;
    const deadline = setTimeout(() => {
      controller.abort();
      setState('pending');
    }, 30_000);
    const finish = (result: PaymentState) => { clearTimeout(deadline); setState(result); };
    async function poll() {
      try {
        const response = await fetch('/billing/check/' + encodeURIComponent(check), {signal: controller.signal});
        if (controller.signal.aborted) return;
        if (!response.ok) { finish('unavailable'); return; }
        const {status} = await response.json();
        if (controller.signal.aborted) return;
        if (status === 1) { finish('canceled'); return; }
        if (status === 2) {
          const updated = await mutate();
          if (controller.signal.aborted) return;
          if (!supdanceSaas || (updated?.tier && updated.tier !== 'FREE')) { finish('confirmed'); return; }
        } else if (status !== 0) { finish('unavailable'); return; }
        next = setTimeout(poll, 2000);
      } catch { if (!controller.signal.aborted) finish('unavailable'); }
    }
    void poll();
    return () => { controller.abort(); clearTimeout(deadline); clearTimeout(next); };
  }, [allowed, check, fetch, mutate, attempt, supdanceSaas]);

  if (state === 'confirmed') return <><TrialTracker /><NewSubscription />{children}</>;
  const message = !allowed ? t('payment_return_member', '请联系本工作区管理员核对订阅。') :
    state === 'checking' ? t('payment_return_checking', '正在查询本工作区的订阅状态…') :
    state === 'pending' ? t('payment_return_pending', '暂未收到订阅确认。若已付款，请勿重复支付。') :
    state === 'canceled' ? t('payment_return_canceled', '这次结账未激活订阅。') :
    t('payment_return_unavailable', '暂时无法查询订阅状态，请稍后重试。');
  return <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col justify-center gap-4 p-6 text-newTextColor">
    <h1 className="text-2xl font-semibold">{t('payment_return_title', '订阅确认')}</h1>
    <p role="status">{message}</p>
    <div className="flex flex-wrap items-center gap-4">
      {allowed && state !== 'checking' && <button type="button" className="rounded border px-4 py-2"
        onClick={() => {setState('checking'); setAttempt(v => v+1);}}>{t('payment_return_retry', '重新查询')}</button>}
      {allowed && <a className="underline" href="/billing?view=history">{t('payment_return_history', '查看账单记录')}</a>}
      <a className="underline" href="/launches">{t('payment_return_workspace', '返回工作区')}</a>
    </div>
  </main>;
};

export const ChannelsAfterPayment: FC<{
  integrations: { disabled: boolean }[];
}> = ({ integrations }) => {
  const check = useSearchParams().get('check');
  const fetch = useFetch();
  const modal = useDecisionModal();
  const t = useT();
  const shown = useRef(false);

  useEffect(() => {
    if (!check || !/^[a-zA-Z0-9_-]{1,128}$/.test(check) || shown.current || !integrations?.length) {
      return;
    }
    shown.current = true;
    (async () => {
      const { status } = await (await fetch('/billing/check/' + encodeURIComponent(check))).json();
      if (status !== 2) {
        return;
      }
      if (integrations.some((p) => p.disabled)) {
        modal.open({
          title: t('channels_still_disabled', 'Your channels are disabled'),
          onlyApprove: true,
          approveLabel: t('ok', 'OK'),
          description: t(
            'channels_still_disabled_description',
            "Your plan doesn't cover all of your connected channels, so they stay disabled. Enable the ones you want from each channel's menu, up to your plan's limit, or upgrade your plan to enable all of them."
          ),
        });
        return;
      }
      modal.open({
        title: t('channels_enabled_again', 'Your channels are enabled'),
        onlyApprove: true,
        approveLabel: t('ok', 'OK'),
        description: t(
          'channels_enabled_again_description',
          'All of your connected channels were enabled again and are ready to publish.'
        ),
      });
    })().catch(() => undefined);
  }, [check, integrations]);

  return null;
};
