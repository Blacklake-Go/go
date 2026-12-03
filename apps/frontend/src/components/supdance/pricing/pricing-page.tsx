'use client';

import { useState } from 'react';
import type { PricingInnerInterface } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
import {
  supdanceBillingPath,
  supdancePriceDisplay,
  type SupdanceBillingPeriod,
  type SupdancePlanId,
} from '@gitroom/helpers/supdance/plan-selection';
import { SupdanceBrand } from '../brand';
import styles from './pricing.module.css';

export interface SupdancePricingPlan extends PricingInnerInterface {
  id: SupdancePlanId;
  name: string;
  description: string;
}

export interface SupdancePricingProps {
  plans: SupdancePricingPlan[];
  initialPeriod: SupdanceBillingPeriod;
  channels: string[];
  termsUrl?: string;
  privacyUrl?: string;
  sourceUrl: string;
  supportEmail?: string;
  acceptingCustomers: boolean;
  capabilities: {
    ai: boolean;
    images: boolean;
    videos: boolean;
    clipping: boolean;
    editor: boolean;
  };
}

function Arrow() {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m8 6 6 6-6 6M14 6l6 6-6 6" />
    </svg>
  );
}

function Check({ available = true }: { available?: boolean }) {
  return available ? (
    <svg
      className={styles.check}
      aria-hidden="true"
      width="17"
      height="17"
      viewBox="0 0 20 20"
    >
      <rect x="1" y="1" width="18" height="18" rx="5" fill="currentColor" />
      <path
        d="m6 10 2.5 2.5L14 7"
        fill="none"
        stroke="var(--check-ink)"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ) : (
    <span className={styles.unavailable} aria-label="不包含">
      —
    </span>
  );
}

function PeriodSwitch({
  value,
  onChange,
  label,
}: {
  value: SupdanceBillingPeriod;
  onChange: (period: SupdanceBillingPeriod) => void;
  label: string;
}) {
  return (
    <div className={styles.periodSwitch} role="group" aria-label={label}>
      <button
        type="button"
        aria-pressed={value === 'MONTHLY'}
        onClick={() => onChange('MONTHLY')}
      >
        按月付费
      </button>
      <button
        type="button"
        aria-pressed={value === 'YEARLY'}
        onClick={() => onChange('YEARLY')}
      >
        按年付费 <span>约省 20%</span>
      </button>
    </div>
  );
}

function PlanCard({
  plan,
  period,
  capabilities,
  acceptingCustomers,
  supportEmail,
}: {
  plan: SupdancePricingPlan;
  period: SupdanceBillingPeriod;
  capabilities: SupdancePricingProps['capabilities'];
  acceptingCustomers: boolean;
  supportEmail?: string;
}) {
  const price = supdancePriceDisplay(plan, period);
  const features = [
    `${plan.channel} 个社交账号`,
    plan.team_members ? '团队成员协作' : '适合个人管理',
    '统一应用授权，无需开发者密钥',
    '跨平台发布与定时排程',
    '内容日历与发布历史',
    '图片、视频与图文内容',
    '多平台内容分别编辑',
    '定时评论与帖子串',
    '循环发布与延时发布',
    ...(plan.public_api ? ['API 与自动化工作流'] : []),
    `${plan.webhooks.toLocaleString('en-US')} 个 Webhook`,
    ...(plan.autoPost ? ['RSS 内容自动排程'] : []),
    '渠道分组与发布组合',
    '签名与常用内容管理',
    '发布表现分析',
    ...(capabilities.editor ? ['内置图片编辑器'] : []),
    ...(capabilities.ai && plan.ai ? ['AI 文案助手'] : []),
    ...(capabilities.images && plan.image_generator
      ? [`每月 ${plan.image_generation_count} 张 AI 图片`]
      : []),
    ...(capabilities.videos ? [`每月 ${plan.generate_videos} 个 AI 视频`] : []),
    ...(capabilities.clipping
      ? [`每月 ${plan.clipping_minutes} 分钟 AI 视频剪辑`]
      : []),
  ];
  return (
    <article
      className={`${styles.plan} ${
        plan.id === 'PRO' ? styles.popularPlan : ''
      }`}
      aria-labelledby={`plan-${plan.id}`}
    >
      <div className={styles.planHeading}>
        <h2 id={`plan-${plan.id}`}>{plan.name}</h2>
        {plan.id === 'PRO' && (
          <span className={styles.popularLabel}>推荐方案</span>
        )}
      </div>
      <div
        className={styles.price}
        aria-label={`${plan.name} 每月折合 ${price.monthly} 美元`}
      >
        <span>${price.monthly}</span>
        <small>/月</small>
      </div>
      <p className={styles.planDescription}>{plan.description}</p>
      <p className={styles.billingNote}>
        {period === 'YEARLY'
          ? `每年一次支付 $${price.total} · 年省 $${price.saving}`
          : `每月支付 $${price.total} · 按月续订`}
      </p>
      <ul className={styles.features}>
        {features.map((feature) => (
          <li key={feature}>
            <Check />
            <span>{feature}</span>
          </li>
        ))}
      </ul>
      {acceptingCustomers || supportEmail ? (
        <a
          className={styles.planCta}
          href={
            acceptingCustomers
              ? supdanceBillingPath(plan.id, period)
              : `mailto:${supportEmail}?subject=${encodeURIComponent(
                  `SupDance GO ${plan.name} 开通咨询`
                )}`
          }
        >
          {acceptingCustomers ? `选择 ${plan.name}` : '咨询开通'}
          <Arrow />
        </a>
      ) : (
        <button className={styles.planCta} type="button" disabled>
          即将开放
          <Arrow />
        </button>
      )}
    </article>
  );
}

function Comparison({
  plans,
  period,
  onPeriodChange,
  capabilities,
}: Pick<SupdancePricingProps, 'plans' | 'capabilities'> & {
  period: SupdanceBillingPeriod;
  onPeriodChange: (period: SupdanceBillingPeriod) => void;
}) {
  const rows: {
    name: string;
    description: string;
    value: (plan: SupdancePricingPlan) => string | boolean;
  }[] = [
    {
      name: '社交账号',
      description: '每个已连接的账号、主页或频道计为一个渠道',
      value: (p) => String(p.channel),
    },
    {
      name: '团队协作',
      description: '在同一工作空间内邀请成员共同管理内容',
      value: (p) => p.team_members,
    },
    {
      name: '统一社交应用授权',
      description: 'SupDance 维护应用配置，你只需授权自己的账号',
      value: () => true,
    },
    {
      name: '跨平台排程',
      description: '支持的平台、权限和速率限制以实际账号为准',
      value: () => true,
    },
    {
      name: '内容日历与发布历史',
      description: '按时间查看计划、状态与已发布内容',
      value: () => true,
    },
    {
      name: '公开 API',
      description: '将内容排程接入你的工具与工作流',
      value: (p) => p.public_api,
    },
    {
      name: 'Webhook',
      description: '接收发布结果，联动其他服务',
      value: (p) => p.webhooks.toLocaleString('en-US'),
    },
    {
      name: 'RSS 自动排程',
      description: '从订阅源创建内容排程',
      value: (p) => p.autoPost,
    },
    {
      name: '定时评论与帖子串',
      description: '依照渠道能力安排后续评论和连续内容',
      value: () => true,
    },
    {
      name: '重复发布与延时',
      description: '按照你的节奏安排常青内容',
      value: () => true,
    },
    {
      name: '渠道分组、组合与签名',
      description: '减少重复选择与编辑',
      value: () => true,
    },
    {
      name: '发布数据分析',
      description: '可获得的指标由各平台 API 决定',
      value: () => true,
    },
    ...(capabilities.editor
      ? [
          {
            name: '图片编辑器',
            description: '在发布前调整图片',
            value: () => true,
          },
        ]
      : []),
    ...(capabilities.ai
      ? [
          {
            name: 'AI 文案助手',
            description: '辅助撰写和修改发布文案',
            value: (p: SupdancePricingPlan) => p.ai,
          },
        ]
      : []),
    ...(capabilities.images
      ? [
          {
            name: 'AI 图片 / 月',
            description: '套餐内可生成的图片数量',
            value: (p: SupdancePricingPlan) =>
              p.image_generator ? String(p.image_generation_count) : false,
          },
        ]
      : []),
    ...(capabilities.videos
      ? [
          {
            name: 'AI 视频 / 月',
            description: '套餐内可生成的视频数量',
            value: (p: SupdancePricingPlan) => String(p.generate_videos),
          },
        ]
      : []),
    ...(capabilities.clipping
      ? [
          {
            name: 'AI 剪辑分钟 / 月',
            description: '按源视频时长计量',
            value: (p: SupdancePricingPlan) => String(p.clipping_minutes),
          },
        ]
      : []),
  ];
  return (
    <section
      id="compare"
      className={styles.comparison}
      aria-labelledby="comparison-title"
    >
      <div className={styles.sectionTitle}>
        <h2 id="comparison-title">
          找到适合你的
          <br />
          <span>创作与发布节奏。</span>
        </h2>
        <p>
          从个人创作者到品牌团队，
          <br />
          需要的功能，一目了然。
        </p>
      </div>
      <div className={styles.tableControls}>
        <span>对比所有方案</span>
        <PeriodSwitch
          value={period}
          onChange={onPeriodChange}
          label="功能对照表计费周期"
        />
      </div>
      <div
        className={styles.tableScroll}
        role="region"
        aria-label="套餐功能对照，可横向滚动"
        tabIndex={0}
      >
        <table className={styles.table}>
          <caption className={styles.srOnly}>
            SupDance GO 四档订阅方案功能对照
          </caption>
          <thead>
            <tr>
              <th scope="col">套餐功能</th>
              {plans.map((p) => (
                <th
                  scope="col"
                  key={p.id}
                  className={p.id === 'PRO' ? styles.recommendedColumn : ''}
                >
                  <span>{p.name}</span>
                  <strong>
                    ${supdancePriceDisplay(p, period).monthly}
                    <small>/月</small>
                  </strong>
                  {period === 'YEARLY' && <em>年付 ${p.year_price}</em>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.name}>
                <th scope="row">
                  <span>{row.name}</span>
                  <small>{row.description}</small>
                </th>
                {plans.map((p) => {
                  const value = row.value(p);
                  return (
                    <td
                      key={p.id}
                      className={p.id === 'PRO' ? styles.recommendedColumn : ''}
                    >
                      {typeof value === 'boolean' ? (
                        <>
                          <Check available={value} />
                          {value && <span className={styles.srOnly}>包含</span>}
                        </>
                      ) : (
                        value
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const faqs = [
  [
    '我需要自己申请社交平台开发者密钥吗？',
    '已开放的 OAuth 渠道不需要。SupDance 统一维护各平台的开发者应用；你登录后，点击“连接账号”并在对应平台完成授权即可。每个平台都需要你授权自己的账号，网站登录不会自动获得发布权限。',
  ],
  [
    '一个渠道是怎样计算的？',
    '每个连接到工作空间的社交账号、主页或频道计为一个渠道。例如，一个 Instagram 账号和一个 YouTube 频道，共占用两个渠道。同一平台的多个账号分别计数。',
  ],
  [
    '是否提供免费试用？',
    '符合条件的新账号可在订阅流程中选择 7 天试用，是否适用由结算页面确认。试用通常需要绑定付款方式，并在试用结束后自动续费；你可以在账单页面管理或取消订阅。不会因为点击“选择方案”就立即扣款。',
  ],
  [
    '年付价格如何计算？',
    '年付按整年一次收取，卡片同时显示全年总价和按 12 个月折算的月价。折算月价保留两位小数，实际应付以全年总价及结算页面税费为准。',
  ],
  [
    '所有社交平台都能直接发布吗？',
    '只开放已完成配置并具备相应发布权限的渠道。平台可能要求专业账号、主页管理员权限或额外审核，也会限制内容类型、每日发布量和可用指标。连接入口会以当前实际开放的平台为准。',
  ],
  [
    '发布和 AI 使用有额外限制吗？',
    '订阅提供排程和管理功能，各社交平台仍有独立的 API、配额及频率限制。AI 功能仅在服务开通后展示对应额度；第三方平台产生的特殊调用费用不会通过“无限发布”的承诺自动免除，开通前请确认适用范围。',
  ],
  [
    '团队之间的账号和内容会混在一起吗？',
    '每个工作空间分别管理成员、渠道、内容和订阅。成员只能访问自己获准加入的工作空间。社交应用的开发者配置由 SupDance 管理，但每个账号的发布授权独立保存。',
  ],
  [
    '可以更换套餐或取消订阅吗？',
    '可以在工作台的账单页面发起变更、查看发票或取消续订。升级、降级、差额和生效日期以结算流程展示为准；取消续订不会自动等同于退款，退款规则以 SupDance 的服务条款为准。',
  ],
];

export function SupdancePricingPage(props: SupdancePricingProps) {
  const [period, setPeriod] = useState<SupdanceBillingPeriod>(
    props.initialPeriod
  );
  const changePeriod = (next: SupdanceBillingPeriod) => {
    setPeriod(next);
    const url = new URL(window.location.href);
    url.searchParams.set('period', next);
    window.history.replaceState(window.history.state, '', url);
  };
  const contactHref = props.supportEmail
    ? `mailto:${props.supportEmail}`
    : undefined;
  return (
    <div className={styles.shell}>
      <a className={styles.skipLink} href="#plans">
        跳至订阅方案
      </a>
      <header className={styles.header}>
        <a
          className={styles.brand}
          href="/home"
          aria-label="Supdance Go 首页"
        >
          <SupdanceBrand />
        </a>
        <nav className={styles.navigation} aria-label="主要导航">
          <a href="/home">首页</a>
          <a href="#plans">订阅方案</a>
          <a href="#compare">功能对比</a>
          <a href="#faq">常见问题</a>
        </nav>
        <div className={styles.headerActions}>
          <a className={styles.login} href="/auth/login">
            登录
          </a>
          {(props.acceptingCustomers || contactHref) && (
            <a
              className={styles.headerCta}
              href={props.acceptingCustomers ? '/auth' : contactHref}
            >
              {props.acceptingCustomers ? '开始使用' : '联系我们'}
              <Arrow />
            </a>
          )}
        </div>
      </header>
      <main>
        <section className={styles.hero} aria-labelledby="pricing-title">
          <svg
            className={styles.leftDoodle}
            aria-hidden="true"
            viewBox="0 0 100 130"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
          >
            <path d="M45 3C66-5 47 42 47 48c40-11 52 3 29 16l-31 9c18 36 7 57-7 31L23 78C-2 91-8 77 14 59-5 33 5 17 28 45 31 26 33 8 45 3Z" />
          </svg>
          <svg
            className={styles.rightDoodle}
            aria-hidden="true"
            viewBox="0 0 100 120"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinejoin="round"
          >
            <path d="m54 4 12 40 32-1-25 25 9 43-33-29-43 8 29-33Z" />
          </svg>
          <h1 id="pricing-title">
            让好内容，
            <br />
            从这里
            <span className={styles.circled}>
              发布到世界
              <svg
                viewBox="0 0 430 100"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path d="M365 12C251-11 16 4 5 48c-13 52 335 62 409 22 43-24-49-58-206-52" />
              </svg>
            </span>
            。
          </h1>
          <p>
            一个工作台，连接你的社交账号。
            <br className={styles.mobileBreak} />
            无需配置开发者密钥。
            <br />
            从内容排程到团队协作，选择适合你的 SupDance GO。
          </p>
          <PeriodSwitch
            value={period}
            onChange={changePeriod}
            label="套餐计费周期"
          />
        </section>
        <section id="plans" className={styles.plans} aria-label="订阅方案">
          {props.plans.map((plan) => (
            <PlanCard
              key={plan.id}
              plan={plan}
              period={period}
              capabilities={props.capabilities}
              acceptingCustomers={props.acceptingCustomers}
              supportEmail={props.supportEmail}
            />
          ))}
        </section>
        <div className={styles.planNotes}>
          <p>
            价格单位为美元。年付按全年总额一次收取，税费以结算页面为准。符合条件的新账号可享
            7 天试用。
          </p>
          <p>
            {props.channels.length
              ? `当前开放渠道：${props.channels.join('、')}。`
              : '社交渠道正在准备开放，开通前请联系我们确认可用平台。'}{' '}
            发布数量、内容类型和数据指标受平台权限与配额限制。
          </p>
          {!props.acceptingCustomers && (
            <p className={styles.availability} role="status">
              {props.supportEmail
                ? '当前暂未开放在线订阅，可通过邮件咨询开通。'
                : '当前暂未开放在线订阅，服务准备完成后即可开通。'}
            </p>
          )}
        </div>
        <Comparison
          plans={props.plans}
          period={period}
          onPeriodChange={changePeriod}
          capabilities={props.capabilities}
        />
        <section className={styles.faq} id="faq" aria-labelledby="faq-title">
          <h2 id="faq-title">你可能想了解</h2>
          <div className={styles.faqItems}>
            {faqs.map(([question, answer]) => (
              <details key={question}>
                <summary>
                  {question}
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    width="22"
                    height="22"
                    stroke="currentColor"
                    fill="none"
                    strokeWidth="1.5"
                  >
                    <path d="M5 12h14M12 5v14" />
                  </svg>
                </summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>
        <section className={styles.closing}>
          <div>
            <h2>
              创作已就绪。
              <br />
              让发布更简单。
            </h2>
            <p>把时间留给内容，把排程交给 SupDance GO。</p>
          </div>
          {props.acceptingCustomers || contactHref ? (
            <a
              className={styles.closingCta}
              href={props.acceptingCustomers ? '/auth' : contactHref}
            >
              {props.acceptingCustomers ? '开始使用' : '联系开通'}
              <Arrow />
            </a>
          ) : (
            <span className={styles.closingCta}>服务准备中</span>
          )}
        </section>
      </main>
      <footer className={styles.footer}>
        <div>
          <a className={styles.brand} href="/pricing">
            <SupdanceBrand />
          </a>
          <p>从故事到成片，从创作到发布。</p>
        </div>
        <nav aria-label="页脚导航">
          {contactHref && <a href={contactHref}>联系我们</a>}
          {props.termsUrl && <a href={props.termsUrl}>服务条款</a>}
          {props.privacyUrl && <a href={props.privacyUrl}>隐私政策</a>}
          <a href={props.sourceUrl} target="_blank" rel="noreferrer">
            源代码 · AGPL-3.0
          </a>
        </nav>
        <div className={styles.footerBottom}>
          <span>SupDance GO</span>
          <span>基于 Postiz 开源软件构建 · 独立运营服务</span>
        </div>
      </footer>
    </div>
  );
}
