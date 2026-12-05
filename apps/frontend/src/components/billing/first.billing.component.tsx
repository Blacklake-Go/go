'use client';

import React, { FC, useCallback, useEffect, useMemo, useState } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import { loadStripe, Stripe } from '@stripe/stripe-js';
import { OrganizationSelector } from '@gitroom/frontend/components/layout/organization.selector';
import { LanguageComponent } from '@gitroom/frontend/components/layout/language.component';
import { AttachToFeedbackIcon } from '@gitroom/frontend/components/new-layout/sentry.feedback.component';
import NotificationComponent from '@gitroom/frontend/components/notifications/notification.component';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { parseSupdancePlanSelection } from '@gitroom/helpers/supdance/plan-selection';
import { LogoTextComponent } from '@gitroom/frontend/components/ui/logo-text.component';
import { pricing } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
import { capitalize } from 'lodash';
import clsx from 'clsx';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import { CheckIconComponent } from '@gitroom/frontend/components/ui/check.icon.component';
import {
  FAQComponent,
  FAQSection,
} from '@gitroom/frontend/components/billing/faq.component';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useDubClickId } from '@gitroom/frontend/components/layout/dubAnalytics';
import { useXClickId } from '@gitroom/frontend/components/layout/x.pixel.component';
import { PlatformIcon } from '@gitroom/frontend/components/ui/platform.icon.component';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import useCookie from 'react-use-cookie';
import { LogoutComponent } from '@gitroom/frontend/components/layout/logout.component';
import { DeveloperIconComponent } from '@gitroom/frontend/components/developer/developer.icon.component';
import { InvoicesComponent } from '@gitroom/frontend/components/layout/invoices.component';

const ModeComponent = dynamic(
  () => import('@gitroom/frontend/components/layout/mode.component'),
  {
    ssr: false,
  }
);

const EmbeddedBilling = dynamic(
  () =>
    import('@gitroom/frontend/components/billing/embedded.billing').then(
      (mod) => mod.EmbeddedBilling
    ),
  {
    ssr: false,
  }
);

export function getSupdanceBillingPortalUrl(
  value: unknown
): string | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    const url = new URL(value);
    if (
      url.protocol === 'https:' &&
      url.hostname === 'billing.stripe.com' &&
      !url.port &&
      !url.username &&
      !url.password &&
      /^\/p\/session\/[^/]+/.test(url.pathname)
    ) {
      return url.href;
    }
  } catch {}
  return undefined;
}

export const FirstBillingComponent = () => {
  const { stripeClient, supdanceSaas } = useVariables();
  const searchParams = useSearchParams();
  const requested = supdanceSaas
    ? parseSupdancePlanSelection(searchParams)
    : {};
  const user = useUser();
  const dub = useDubClickId();
  const [stripe, setStripe] = useState<null | Promise<Stripe>>(null);
  const [stripeFailed, setStripeFailed] = useState(false);
  const [tier, setTier] = useState<string>(requested.plan || 'STANDARD');
  const [period, setPeriod] = useState<string>(requested.period || 'MONTHLY');
  const fetch = useFetch();
  const { mutate } = useSWRConfig();
  const modals = useModals();
  const t = useT();
  const [datafast_visitor_id] = useCookie('datafast_visitor_id', '');
  const [datafast_session_id] = useCookie('datafast_session_id', '');
  const [fbc] = useCookie('_fbc', '');
  const [fbp] = useCookie('_fbp', '');
  const twclid = useXClickId();

  useEffect(() => {
    if (supdanceSaas && !stripeClient) {
      setStripeFailed(true);
      return;
    }
    const stripePromise = loadStripe(stripeClient);
    stripePromise.catch(() => setStripeFailed(true));
    setStripe(stripePromise);
  }, []);

  const loadCheckout = useCallback(async () => {
    const response = await fetch('/billing/embedded', {
      method: 'POST',
      body: JSON.stringify({
        billing: tier,
        period: period,
        ...(datafast_visitor_id && datafast_session_id
          ? { datafast_visitor_id, datafast_session_id }
          : {}),
        ...(dub ? { dub } : {}),
        ...(fbc ? { fbc } : {}),
        ...(fbp ? { fbp } : {}),
        ...(twclid ? { twclid } : {}),
      }),
    });
    const result = await response.json();
    if (supdanceSaas && response.status === 409 && result?.code === 'LEGACY_CHECKOUT_OPEN') {
      throw new Error('LEGACY_CHECKOUT_OPEN');
    }
    if (
      supdanceSaas &&
      (!response.ok ||
        (!result?.blocked &&
          (typeof result?.client_secret !== 'string' ||
            !result.client_secret.trim())))
    ) {
      throw new Error('Checkout is not available');
    }
    return result;
  }, [tier, period, supdanceSaas]);

  const showYouTube = () => {
    modals.openModal({
      title: 'Grow Fast With Postiz (Play the video)',
      children: (
        <iframe
          className="h-full aspect-video min-w-[800px]"
          src="https://www.youtube.com/embed/BdsCVvEYgHU?si=vvhaZJ8I5oXXvVJS?autoplay=1"
          title="Postiz Tutorial"
          allow="autoplay"
          allowFullScreen
        />
      ),
    });
  };

  const {
    data,
    isLoading,
    error: checkoutError,
    mutate: retryCheckout,
  } = useSWR(`/billing-${tier}-${period}`, loadCheckout, {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    revalidateIfStale: false,
    refreshWhenOffline: false,
    refreshWhenHidden: false,
    ...(supdanceSaas ? { shouldRetryOnError: false } : {}),
  });
  const billingPortalUrl = supdanceSaas
    ? getSupdanceBillingPortalUrl(data?.portal)
    : undefined;

  useEffect(() => {
    if (data?.blocked) {
      mutate('/user/self');
    }
  }, [data?.blocked, mutate]);

  const price = useMemo(
    () => Object.entries(pricing).filter(([key, value]) => key !== 'FREE'),
    []
  );

  const JoinOver = () => {
    if (supdanceSaas) {
      return (
        <>
          <div className="text-[46px] font-[600] leading-[130%] tablet:text-[36px] mobile:!text-[30px] text-balance">
            从创作到发布，
            <br />
            <span className="text-[#b49aff]">选择适合你的方案。</span>
          </div>
          <p className="mt-[24px] text-[16px] leading-7 text-textItemBlur">
            SupDance GO
            统一维护已开放平台的应用配置。你只需授权自己的社交账号，即可管理内容和定时排程。
          </p>
          <p className="mt-[16px] text-[14px] leading-6 text-textItemBlur">
            请核对所选套餐、计费周期和订单总额。年付一次收取全年费用；提交付款确认前不会完成订阅。
          </p>
          {!!user?.allowTrial && (
            <p className="mt-[16px] text-[14px] leading-6 text-textItemBlur">
              当前账号可申请 7
              天试用，以结算页为准。试用结束后自动续费；可在到期前取消续订。
            </p>
          )}
        </>
      );
    }
    return (
      <>
        <div className="text-[46px] font-[600] leading-[110%] tablet:text-[36px] mobile:!text-[30px] whitespace-pre-line text-balance">
          {t('billing_join_over', 'Join Over')}{' '}
          <span className="text-[#FC69FF]">
            {t('billing_entrepreneurs_count', '20,000+ Entrepreneurs')}
          </span>{' '}
          {t('billing_who_use', 'who use')}{' '}
          {t(
            'billing_postiz_grow_social',
            'Postiz To Grow Their Social Presence'
          )}
        </div>

        <div className="flex" onClick={showYouTube}>
          <div className="tablet:mb-[32px] cursor-pointer mt-[32px] flex gap-[10px] items-center underline hover:font-[700]">
            <PlatformIcon identifier="youtube" size={20} />
            <div>See the power of Postiz (click here)</div>
          </div>
        </div>

        {!!user?.allowTrial && (
          <div className="flex mt-[32px] mb-[10px] gap-[15px] tablet:mt-[32px] tablet:mb-[32px] text-[16px] font-[500] mobile:flex-col">
            <div className="flex gap-[8px]">
              <div>
                <CheckIconComponent />
              </div>
              <div>{t('billing_no_risk_trial', '100% No-Risk Free Trial')}</div>
            </div>
            <div className="flex-1 flex gap-[8px] justify-center mobile:justify-start">
              <div>
                <CheckIconComponent />
              </div>
              <div>
                {t(
                  'billing_pay_nothing_7_days',
                  'Pay NOTHING for the first 7-days'
                )}
              </div>
            </div>
            <div className="flex gap-[8px]">
              <div>
                <CheckIconComponent />
              </div>
              <div>
                {t('billing_cancel_anytime', 'Cancel anytime, from settings')}
              </div>
            </div>
          </div>
        )}
      </>
    );
  };

  return (
    <div className="blurMe flex flex-1 flex-col bg-newBgColorInner pb-[60px] mobile:pb-[100px]">
      <div className="h-[92px] px-[80px] tablet:px-[32px] mobile:!px-[16px] py-[20px] flex border-b border-newColColor">
        <div className="flex-1 flex items-center text-textColor">
          <LogoTextComponent />
        </div>
        <div className="flex items-center">
          <div className="flex gap-[20px] text-textItemBlur">
            <OrganizationSelector />
            <InvoicesComponent />
            <div className="hover:text-newTextColor">
              <ModeComponent />
            </div>
            <div className="w-[1px] h-[20px] bg-blockSeparator" />
            <LanguageComponent />
            <div className="w-[1px] h-[20px] bg-blockSeparator" />
            <AttachToFeedbackIcon />
            <DeveloperIconComponent />
            {/*<NotificationComponent />*/}
            <div className="hover:text-newTextColor">
              {user?.tier.current === 'FREE' && (
                <LogoutComponent isIcon={true} />
              )}
            </div>
          </div>
        </div>
      </div>
      <div className="flex px-[80px] tablet:px-[32px] mobile:!px-[16px] flex-1 flex-row tablet:flex-none tablet:flex-col-reverse">
        <div className="flex-1 py-[40px] tablet:pt-[80px] flex flex-col pe-[40px] tablet:pe-0">
          <div className="block tablet:hidden">
            <JoinOver />
          </div>
          {data?.blocked ? (
            <div className="mt-[24px] p-[24px] rounded-[20px] border-[1.5px] border-newColColor text-[16px] font-[500]">
              {supdanceSaas ? (
                <>
                  <p>检测到已有订阅，请前往账单管理查看付款状态或取消续订。</p>
                  {billingPortalUrl ? (
                    <a
                      className="mt-4 inline-block underline"
                      href={billingPortalUrl}
                    >
                      前往账单管理
                    </a>
                  ) : (
                    <a className="mt-4 inline-block underline" href="/pricing">
                      暂时无法打开账单管理，请联系运营方
                    </a>
                  )}
                </>
              ) : (
                t(
                  'billing_other_account_subscribed',
                  'Another account with this email already has an active subscription. Please log off and sign in to that account to manage your subscription.'
                )
              )}
            </div>
          ) : supdanceSaas && checkoutError ? (
            <div
              role="alert"
              className="mt-[24px] p-[24px] rounded-[20px] border-[1.5px] border-newColColor text-[16px] font-[500]"
            >
              <p>
                {checkoutError.message === 'LEGACY_CHECKOUT_OPEN'
                  ? '还有一笔待付款订单。请完成该订单，或等待它失效后再试。'
                  : '暂时无法创建订单，请稍后重试或通过订阅页联系运营方。当前页面未完成付款确认。'}
              </p>
              <div className="mt-4 flex gap-5 text-[14px]">
                <button
                  type="button"
                  className="underline"
                  onClick={() => retryCheckout()}
                >
                  重试加载
                </button>
                <a className="underline" href="/pricing">
                  查看订阅方案
                </a>
              </div>
            </div>
          ) : stripeFailed ? (
            <div className="mt-[24px] p-[24px] rounded-[20px] border-[1.5px] border-newColColor text-[16px] font-[500]">
              {supdanceSaas
                ? '支付表单暂时无法加载，请稍后重试或通过订阅页联系运营方。请勿在此处重复提交付款。'
                : t(
                    'billing_stripe_load_failed',
                    'The payment form could not be loaded. Please disable ad blockers or privacy extensions for this page and reload.'
                  )}
            </div>
          ) : !isLoading && data && stripe ? (
            <EmbeddedBilling
              stripe={stripe}
              secret={data.client_secret}
              showCoupon={period === 'MONTHLY'}
              autoApplyCoupon={data.auto_apply_coupon}
            />
          ) : (
            <LoadingComponent />
          )}
        </div>
        <div className="flex flex-col ps-[40px] tablet:!ps-[0] border-l border-newColColor py-[40px] mobile:!pt-[24px] tablet:border-none tablet:pb-0">
          <div className="top-[20px] sticky">
            <div className="hidden tablet:block">
              <JoinOver />
            </div>
            <div className="flex mb-[24px] mobile:flex-col">
              <div className="flex-1 text-[24px] font-[700]">
                {t('billing_choose_plan', 'Choose a Plan')}
              </div>
              <div className="h-[44px] px-[6px] mobile:px-0 flex items-center justify-center mobile:justify-start gap-[12px] border border-newColColor rounded-[12px] select-none">
                <div
                  className={clsx(
                    'h-[32px] mobile:flex-1 rounded-[6px] text-[16px] px-[12px] flex justify-center items-center',
                    period === 'MONTHLY'
                      ? 'bg-boxFocused text-textItemFocused'
                      : 'cursor-pointer'
                  )}
                  onClick={() => setPeriod('MONTHLY')}
                >
                  {t('billing_monthly', 'Monthly')}
                </div>
                <div
                  className={clsx(
                    'gap-[10px] h-[32px] mobile:flex-1 rounded-[6px] text-[16px] px-[12px] flex justify-center items-center',
                    period === 'YEARLY'
                      ? 'bg-boxFocused text-textItemFocused'
                      : 'cursor-pointer'
                  )}
                  onClick={() => setPeriod('YEARLY')}
                >
                  <div>{t('billing_yearly', 'Yearly')}</div>
                  <div className="bg-[#AA0FA4] text-[white] px-[8px] rounded-[4px] mobile:hidden">
                    {t('billing_20_percent_off', '20% Off')}
                  </div>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-[8px] mobile:!grid-cols-2 tablet:grid-cols-4">
              {price.map(
                ([key, value]) => (
                  <div
                    onClick={() => setTier(key)}
                    key={key}
                    className={clsx(
                      'cursor-pointer select-none w-[266px] h-[138px] tablet:w-full tablet:h-[124px] p-[24px] tablet:p-[15px] rounded-[20px] flex flex-col',
                      key === tier
                        ? 'border-[1.5px] border-[#618DFF]'
                        : 'border-[1.5px] border-newColColor'
                    )}
                  >
                    <div className="text-[20px] mobile:text-[18px] font-[500]">
                      {capitalize(key)}
                    </div>
                    <div className="text-[24px] mobile:text-[18px] font-[400]">
                      <span className="text-[44px] mobile:text-[30px] font-[600]">
                        $
                        {
                          value[
                            period === 'MONTHLY' ? 'month_price' : 'year_price'
                          ]
                        }
                      </span>{' '}
                      {period === 'MONTHLY'
                        ? t('billing_per_month', '/ month')
                        : t('billing_per_year', '/ year')}
                    </div>
                  </div>
                ),
                []
              )}
            </div>
            <div className="flex flex-col mt-[54px] gap-[24px] tablet:mt-[40px]">
              <div className="text-[24px] font-[700]">
                {t('billing_features', 'Features')}
              </div>
              <BillingFeatures tier={tier} />
            </div>
            <div className="flex flex-col mobile:hidden tablet:hidden">
              {/*<div>asd</div>*/}
              <FAQComponent />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

type FeatureItem = {
  key: string;
  defaultValue: string;
  prefix?: string | number;
};

export const useBillingFeatures = (tier: string) => {
  const t = useT();
  const { automations, supdanceSaas, supdanceCapabilities } = useVariables();
  const features = useMemo(() => {
    const currentPricing = pricing[tier];
    const channelsOr = currentPricing.channel;
    const list: FeatureItem[] = [];

    if (supdanceSaas) {
      list.push(
        {
          key: 'supdance_billing_channels',
          defaultValue: '个社交账号',
          prefix: channelsOr,
        },
        {
          key: 'supdance_billing_scheduling',
          defaultValue: '跨平台内容排程，受平台权限及配额限制',
        },
        { key: 'supdance_billing_history', defaultValue: '内容日历与发布历史' }
      );
      if (currentPricing.team_members) {
        list.push({
          key: 'supdance_billing_team',
          defaultValue: '团队成员协作',
        });
      }
      if (currentPricing.public_api) {
        list.push({
          key: 'supdance_billing_api',
          defaultValue: '公开 API 与工作流接入',
        });
      }
      if (supdanceCapabilities?.ai && currentPricing.ai) {
        list.push({ key: 'supdance_billing_ai', defaultValue: 'AI 文案助手' });
      }
      if (supdanceCapabilities?.editor) {
        list.push({
          key: 'supdance_billing_editor',
          defaultValue: '图片编辑器',
        });
      }
      if (supdanceCapabilities?.images && currentPricing.image_generator) {
        list.push({
          key: 'supdance_billing_images',
          defaultValue: '张 AI 图片 / 月',
          prefix: currentPricing.image_generation_count,
        });
      }
      if (supdanceCapabilities?.videos && currentPricing.generate_videos) {
        list.push({
          key: 'supdance_billing_videos',
          defaultValue: '个 AI 视频 / 月',
          prefix: currentPricing.generate_videos,
        });
      }
      if (supdanceCapabilities?.clipping && currentPricing.clipping_minutes) {
        list.push({
          key: 'supdance_billing_clipping',
          defaultValue: '分钟 AI 视频剪辑 / 月',
          prefix: currentPricing.clipping_minutes,
        });
      }
      if (automations && currentPricing.automation_runs) {
        list.push({
          key: 'supdance_billing_automations',
          defaultValue: '次评论自动化执行 / 月',
          prefix: currentPricing.automation_runs.toLocaleString(),
        });
      }
      return list;
    }

    list.push({
      key: channelsOr === 1 ? 'billing_channel' : 'billing_channels',
      defaultValue: channelsOr === 1 ? 'channel' : 'channels',
      prefix: channelsOr,
    });

    list.push({
      key: 'billing_posts_per_month',
      defaultValue: 'posts per month',
      prefix:
        currentPricing.posts_per_month > 10000
          ? 'unlimited'
          : currentPricing.posts_per_month,
    });

    if (currentPricing.team_members) {
      list.push({
        key: 'billing_unlimited_team_members',
        defaultValue: 'Unlimited team members',
      });
    }
    if (currentPricing?.ai) {
      list.push({
        key: 'billing_ai_auto_complete',
        defaultValue: 'AI auto-complete',
      });
      list.push({ key: 'billing_ai_copilots', defaultValue: 'AI copilots' });
      list.push({
        key: 'billing_ai_autocomplete',
        defaultValue: 'AI Autocomplete',
      });
    }
    list.push({
      key: 'billing_advanced_picture_editor',
      defaultValue: 'Advanced Picture Editor',
    });
    if (currentPricing?.image_generator) {
      list.push({
        key: 'billing_ai_images_per_month',
        defaultValue: 'AI Images per month',
        prefix: currentPricing?.image_generation_count,
      });
    }
    if (currentPricing?.generate_videos) {
      list.push({
        key: 'billing_ai_videos_per_month',
        defaultValue: 'AI Videos per month',
        prefix: currentPricing?.generate_videos,
      });
    }
    if (currentPricing?.clipping_minutes) {
      list.push({
        key: 'billing_clipping_minutes_per_month',
        defaultValue: 'minutes of AI video clipping per month',
        prefix: currentPricing?.clipping_minutes,
      });
    }
    if (automations && currentPricing?.automation_runs) {
      list.push({
        key: 'billing_automation_runs_per_month',
        defaultValue: 'comment automation runs per month',
        prefix: currentPricing?.automation_runs.toLocaleString(),
      });
    }
    return list;
  }, [tier, automations, supdanceSaas, supdanceCapabilities]);

  const renderFeature = (feature: FeatureItem) => {
    const translatedText = t(feature.key, feature.defaultValue);
    if (feature.prefix === 'unlimited') {
      return `${t('billing_unlimited', 'Unlimited')} ${translatedText}`;
    }
    if (feature.prefix !== undefined) {
      return `${feature.prefix} ${translatedText}`;
    }
    return translatedText;
  };

  return features.map((feature) => ({
    key: feature.key,
    label: renderFeature(feature),
  }));
};

export const BillingFeatures: FC<{ tier: string }> = ({ tier }) => {
  const features = useBillingFeatures(tier);

  return (
    <div className="grid grid-cols-2 mobile:grid-cols-1 gap-y-[8px] gap-x-[32px]">
      {features.map((feature) => (
        <div key={feature.key} className="flex items-center gap-[8px]">
          <div>
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="17"
              height="17"
              viewBox="0 0 17 17"
              fill="none"
            >
              <path
                d="M11.825 0H4.84167C1.80833 0 0 1.80833 0 4.84167V11.8167C0 14.8583 1.80833 16.6667 4.84167 16.6667H11.8167C14.85 16.6667 16.6583 14.8583 16.6583 11.825V4.84167C16.6667 1.80833 14.8583 0 11.825 0ZM12.3167 6.41667L7.59167 11.1417C7.475 11.2583 7.31667 11.325 7.15 11.325C6.98333 11.325 6.825 11.2583 6.70833 11.1417L4.35 8.78333C4.10833 8.54167 4.10833 8.14167 4.35 7.9C4.59167 7.65833 4.99167 7.65833 5.23333 7.9L7.15 9.81667L11.4333 5.53333C11.675 5.29167 12.075 5.29167 12.3167 5.53333C12.5583 5.775 12.5583 6.16667 12.3167 6.41667Z"
                fill="currentColor"
              />
            </svg>
          </div>
          <div>{feature.label}</div>
        </div>
      ))}
    </div>
  );
};
