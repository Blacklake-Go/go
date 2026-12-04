import { useSearchParams } from 'next/navigation';
import { useUser } from './user.context';
import { FC, useEffect } from 'react';
import { useFireEvents } from '@gitroom/helpers/utils/use.fire.events';
export const NewSubscription: FC = () => {
  const check = useSearchParams().get('check');
  const user = useUser();
  const orgId = user?.orgId;
  const paid = !!user && !user.isTrailing && !user.isLifetime && user.tier.current !== 'FREE';
  const fireEvents = useFireEvents();
  useEffect(() => {
    if (!check || !orgId || !paid) return;
    const key = 'billing-confirmed/' + orgId + '/' + check;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, '1');
    } catch { return; }
    fireEvents('purchase');
  }, [check, orgId, paid, fireEvents]);
  return null;
};
