'use client';

import { useState } from 'react';
import { usePublicAvailability } from '../marketing/use-public-availability';
import {
  FiArrowUpRight,
  FiArrowRight,
  FiCalendar,
  FiCheck,
  FiChevronDown,
  FiChevronLeft,
  FiChevronRight,
  FiClock,
  FiCode,
  FiEdit3,
  FiGrid,
  FiImage,
  FiLayers,
  FiLink,
  FiPlay,
  FiRepeat,
  FiShield,
  FiUsers,
} from '@meronex/icons/fi';
import type { SupdancePublicConfig } from '@gitroom/frontend/server/supdance-public-config';
import {
  SupdanceMarketingFooter,
  SupdanceMarketingHeader,
} from '../marketing/marketing-shell';
import styles from './home.module.css';

const platforms = [
  { name: 'Instagram', icon: 'instagram', tone: '#ef5c99' },
  { name: 'YouTube', icon: 'youtube', tone: '#ff5e6a' },
  { name: 'TikTok', icon: 'tiktok', tone: '#7cded8' },
  { name: 'LinkedIn', icon: 'linkedin', tone: '#76afff' },
  { name: 'Facebook', icon: 'facebook', tone: '#7a9fff' },
  { name: 'X', icon: 'x', tone: '#e4dffc' },
  { name: 'Pinterest', icon: 'pinterest', tone: '#e9a8b4' },
  { name: 'Threads', icon: 'threads', tone: '#c2b7d6' },
  { name: 'Reddit', icon: 'reddit', tone: '#ffb082' },
  { name: 'Discord', icon: 'discord', tone: '#b4a5ff' },
  { name: 'Slack', icon: 'slack', tone: '#cba8de' },
  { name: 'Mastodon', icon: 'mastodon', tone: '#b19aff' },
  { name: 'Twitch', icon: 'twitch', tone: '#bd99ff' },
  { name: 'Google Business', icon: 'gmb', tone: '#a4c7ff' },
  { name: 'Tumblr', icon: 'tumblr', tone: '#92b8cd' },
  { name: 'Kick', icon: 'kick', tone: '#a4e58f' },
  { name: 'LinkedIn Page', icon: 'linkedin-page', tone: '#76afff' },
  { name: 'TikTok Business', icon: 'tiktok-business', tone: '#7cded8' },
];

function PlatformIcon({ name, size = 28 }: { name: string; size?: number }) {
  const platform = platforms.find((item) => item.name === name);
  return platform ? (
    <img
      src={`/icons/platforms/${platform.icon}.png`}
      alt={name}
      width={size}
      height={size}
      loading="lazy"
    />
  ) : (
    <FiLink aria-label={name} size={size} />
  );
}

function ActionLink({
  children,
  href = '/pricing',
  secondary = false,
}: {
  children: React.ReactNode;
  href?: string;
  secondary?: boolean;
}) {
  return (
    <a
      className={secondary ? styles.secondaryCta : styles.primaryCta}
      href={href}
    >
      {children}
      <FiArrowUpRight aria-hidden="true" size={20} />
    </a>
  );
}

const samplePosts = [
  {
    day: 0,
    time: '09:30',
    platform: 'Instagram',
    title: '把灵感，变成日常',
    copy: '那些打动你的瞬间，都值得认真记录。新的一周，从一个小小的创作开始。',
    art: 'CREATE\nSOMETHING\nGOOD.',
    color: 'rose',
  },
  {
    day: 1,
    time: '14:00',
    platform: 'LinkedIn',
    title: '创作背后的故事',
    copy: '从第一张草图到最终上线，我们把想法变成了作品。分享这个项目中，三个值得记住的小细节。',
    art: 'BEHIND\nTHE\nSCENES.',
    color: 'blue',
  },
  {
    day: 2,
    time: '18:30',
    platform: 'YouTube',
    title: '这一周的创作记录',
    copy: '用一个短片，记录这周的灵感与尝试。下一段故事，我们一起完成。',
    art: 'A WEEK\nIN\nMOTION.',
    color: 'purple',
  },
  {
    day: 3,
    time: '12:00',
    platform: 'X',
    title: '一个新想法',
    copy: '好内容不一定从一个大计划开始。有时候，先写下今天的一个小发现，就够了。',
    art: 'SMALL\nIDEAS.\nBIG MOVES.',
    color: 'green',
  },
  {
    day: 4,
    time: '16:30',
    platform: 'Instagram',
    title: '周末，留一点时间给自己',
    copy: '暂停一下，收集新的灵感。把这一周的美好，留在画面里。',
    art: 'MAKE\nROOM\nFOR YOU.',
    color: 'peach',
  },
] as const;

function CalendarDemo() {
  const [selected, setSelected] = useState(0);
  const [week, setWeek] = useState(0);
  const post = samplePosts[selected];
  return (
    <div className={styles.calendarDemo} aria-label="产品排程演示">
      <aside className={styles.demoSidebar}>
        <img src="/supdance-go.svg" alt="SupDance GO" width="36" height="36" />
        <div className={styles.sidebarActive}>
          <FiCalendar aria-hidden="true" />
          <span>内容日历</span>
        </div>
        <div>
          <FiImage aria-hidden="true" />
          <span>素材库</span>
        </div>
        <div>
          <FiUsers aria-hidden="true" />
          <span>团队</span>
        </div>
        <div>
          <FiGrid aria-hidden="true" />
          <span>工作流</span>
        </div>
        <span className={styles.sidebarBottom}>GO</span>
      </aside>
      <div className={styles.calendarBody}>
        <div className={styles.calendarToolbar}>
          <div>
            <strong>内容日历</strong>
            <span className={styles.demoBadge}>交互示例</span>
          </div>
          <a href="/pricing" className={styles.demoCreate}>
            开始安排你的内容 <FiArrowUpRight aria-hidden="true" />
          </a>
        </div>
        <div className={styles.calendarControls}>
          <div className={styles.calendarWeek}>
            <button
              type="button"
              aria-label="查看上一周示例"
              disabled={week === 0}
              onClick={() => setWeek(0)}
            >
              <FiChevronLeft aria-hidden="true" />
            </button>
            <span>12 月 {week === 0 ? '7 日 — 11 日' : '14 日 — 18 日'}</span>
            <button
              type="button"
              aria-label="查看下一周示例"
              disabled={week === 1}
              onClick={() => setWeek(1)}
            >
              <FiChevronRight aria-hidden="true" />
            </button>
          </div>
          <span className={styles.demoTimezone}>
            <FiClock aria-hidden="true" /> 示例时区 · UTC+8
          </span>
          <span className={styles.mobileCalendarHint}>左右滑动查看</span>
        </div>
        <div className={styles.calendarGrid}>
          {samplePosts.map((item, index) => (
            <div className={styles.calendarDay} key={item.title}>
              <div className={styles.dayHeading}>
                <span>周{['一', '二', '三', '四', '五'][index]}</span>
                <strong>{7 + index + week * 7}</strong>
              </div>
              <div className={styles.daySpace} />
              <button
                type="button"
                className={`${styles.postCard} ${
                  selected === index ? styles.postSelected : ''
                }`}
                aria-pressed={selected === index}
                onClick={() => setSelected(index)}
              >
                <span className={styles.postTime}>
                  <PlatformIcon name={item.platform} size={18} />
                  {item.time}
                </span>
                <span className={`${styles.postArt} ${styles[item.color]}`}>
                  {item.art}
                </span>
                <strong>
                  {week === 0 ? item.title : `下一周 · ${item.title}`}
                </strong>
                <span className={styles.postStatus}>
                  <span /> 已排程 · 示例
                </span>
              </button>
              <div className={styles.daySpace} />
            </div>
          ))}
        </div>
        <div className={styles.selectedPost} aria-live="polite">
          <PlatformIcon name={post.platform} size={28} />
          <div>
            <strong>{post.title}</strong>
            <p>{post.copy}</p>
          </div>
          <span>
            <FiClock aria-hidden="true" />
            12/{7 + post.day + week * 7} {post.time}
          </span>
        </div>
      </div>
    </div>
  );
}

const workflowSteps = [
  {
    title: '准备内容',
    description: '把一个想法，整理成一条清晰的内容。',
    label: '你的创作空间',
    text: '这个星期，分享我们的新作品、创作幕后和一条实用心得。',
    detail: '文案、图片、视频，各自归位。',
  },
  {
    title: '按平台调整',
    description: '保留同一个主题，给每个平台合适的表达。',
    label: '更适合这一刻的表达',
    text: 'Instagram 分享画面与灵感；LinkedIn 讲述项目过程；X 留下一条简洁的发现。',
    detail: '内容预览与平台设置，集中检查。',
  },
  {
    title: '安排发布时间',
    description: '选好渠道与时间，让下一周井然有序。',
    label: '下一周，已安排',
    text: '周一 09:30 · 灵感分享\n周三 18:30 · 创作记录\n周五 16:30 · 每周回顾',
    detail: '保存草稿，或提交到发布队列。',
  },
];

function WorkflowDemo() {
  const [step, setStep] = useState(0);
  const current = workflowSteps[step];
  return (
    <div className={styles.workflowDemo}>
      <div
        className={styles.workflowSteps}
        role="group"
        aria-label="内容工作流示例步骤"
      >
        <span className={styles.demoBadge}>工作流示例</span>
        <h3>
          从灵感到发布，
          <br />
          每一步都清楚。
        </h3>
        {workflowSteps.map((item, index) => (
          <button
            type="button"
            key={item.title}
            aria-pressed={step === index}
            onClick={() => setStep(index)}
          >
            <span>{String(index + 1).padStart(2, '0')}</span>
            <div>
              <strong>{item.title}</strong>
              <small>{item.description}</small>
            </div>
            <FiArrowRight aria-hidden="true" />
          </button>
        ))}
      </div>
      <div className={styles.workflowPreview} aria-live="polite">
        <div className={styles.workflowPreviewTop}>
          <img src="/supdance-go.svg" alt="" width="30" height="30" />
          <span>{current.label}</span>
          <span className={styles.demoBadge}>示例</span>
        </div>
        <div className={styles.workflowContent}>
          <span className={styles.workflowStepNumber}>0{step + 1}</span>
          <p>{current.text}</p>
        </div>
        <div className={styles.workflowPreviewBottom}>
          <FiCheck aria-hidden="true" />
          {current.detail}
        </div>
      </div>
    </div>
  );
}

function ProductDemo() {
  const [mode, setMode] = useState<'calendar' | 'workflow'>('calendar');
  return (
    <section id="demo" className={styles.productDemo} aria-label="了解内容排程">
      <div className={styles.demoModes} role="group" aria-label="产品演示模式">
        <button
          type="button"
          aria-pressed={mode === 'calendar'}
          onClick={() => setMode('calendar')}
        >
          <FiCalendar aria-hidden="true" />
          可视化排程
        </button>
        <button
          type="button"
          aria-pressed={mode === 'workflow'}
          onClick={() => setMode('workflow')}
        >
          <FiLayers aria-hidden="true" />
          内容工作流
        </button>
      </div>
      <div className={styles.demoFrame}>
        {mode === 'calendar' ? <CalendarDemo /> : <WorkflowDemo />}
      </div>
      <p className={styles.demoCaption}>
        点击
        {mode === 'calendar'
          ? '内容卡片，查看排期与文案'
          : '步骤，了解内容如何进入发布计划'}
        。以上为交互示例，不会连接账号或实际发布。
      </p>
    </section>
  );
}

const channelCopies = [
  {
    name: 'Instagram',
    label: '给画面，一个好故事。',
    text: '让灵感照进日常。\n分享这周的新作品，也分享镜头之外的小小发现。\n\n#创作日常 #灵感记录',
    tag: '视觉故事',
  },
  {
    name: 'LinkedIn',
    label: '把过程，讲得更有价值。',
    text: '一个作品诞生之前，发生了什么？\n\n这次我们从用户的一个真实问题出发，经过几轮尝试，把复杂的流程变得更简单。分享三个创作心得。',
    tag: '专业表达',
  },
  {
    name: 'X',
    label: '一个发现，也值得分享。',
    text: '这周的小发现：\n把一件复杂的事说清楚，往往比多做一件事更有价值。\n\n你的创作，从哪个小问题开始？',
    tag: '轻量分享',
  },
];

function ChannelComposer() {
  const [active, setActive] = useState(0);
  const copy = channelCopies[active];
  return (
    <div className={styles.composer}>
      <div
        className={styles.composerTabs}
        role="group"
        aria-label="切换平台文案示例"
      >
        {channelCopies.map((item, index) => (
          <button
            key={item.name}
            type="button"
            aria-pressed={active === index}
            onClick={() => setActive(index)}
          >
            <PlatformIcon name={item.name} size={23} />
            {item.name}
          </button>
        ))}
      </div>
      <div className={styles.composerContent} aria-live="polite">
        <div>
          <span className={styles.demoBadge}>{copy.tag} · 示例</span>
          <h4>{copy.label}</h4>
          <p>{copy.text}</p>
        </div>
        <div
          className={`${styles.composerArt} ${
            styles[active === 0 ? 'rose' : active === 1 ? 'blue' : 'green']
          }`}
        >
          <span>
            SUPDANCE
            <br />
            STUDIO
          </span>
          <strong>
            GOOD
            <br />
            THINGS
            <br />
            TAKE
            <br />
            SHAPE.
          </strong>
          <span>MAKE IT YOURS.</span>
        </div>
      </div>
    </div>
  );
}

const faqs = [
  [
    '我需要自己申请社交平台开发者密钥吗？',
    '已开放的 OAuth 渠道不需要。SupDance 统一维护各平台开发者应用，你只需登录 GO，再到相应平台授权自己的账号。网站登录本身不会自动获得社交账号的发布权限。',
  ],
  [
    '登录之后，就能发布到所有平台吗？',
    '需要先连接你有权限管理的社交账号。可连接渠道以本实例当前开放名单为准；平台也可能要求专业账号、主页权限或额外审核，并限制内容类型与发布频率。',
  ],
  [
    '一个渠道如何计算？',
    '一个连接的社交账号、主页或频道计为一个渠道。例如，一个 Instagram 账号和一个 YouTube 频道共占两个渠道；同一平台下的多个账号分别计算。',
  ],
  [
    'AI、MCP 和 API 是怎样配合的？',
    '已开通的内置 AI 可辅助内容创作；MCP 与 API 用于连接兼容客户端和自动化流程。它们是不同能力，具体工具、接入方式和可用额度以本实例配置及套餐为准。',
  ],
  [
    '可以先试用吗？年付如何收费？',
    '符合条件的新账号可在结算时选择 7 天试用，是否适用以结算页面为准。试用通常需要付款方式，结束后自动续费。年付按全年总额一次收取，订阅页同时展示全年价和折算月价。',
  ],
  [
    '团队协作和 RSS 在哪些方案中提供？',
    '团队成员协作与 RSS 自动排程在 Team、Pro 和 Ultimate 方案中提供。渠道数、Webhook 和其他额度按套餐区分，可在订阅页查看完整对比。',
  ],
  [
    '如何更换套餐或取消订阅？',
    '你可以在工作台账单页面管理套餐、发票与续订。升级、降级、差额及生效日期以结算流程为准；取消续订不自动等同于退款，退款规则以服务条款为准。',
  ],
];

export function SupdanceHomePage(props: SupdancePublicConfig) {
  const { channels, acceptingCustomers } = usePublicAvailability(props);
  const heroChannels = channels.length
    ? channels.slice(0, 14)
    : platforms.slice(0, 14).map((platform) => platform.name);
  return (
    <div className={styles.shell}>
      <a className={styles.skipLink} href="#main">
        跳至主要内容
      </a>
      <SupdanceMarketingHeader
        active="home"
        acceptingCustomers={acceptingCustomers}
        supportEmail={props.supportEmail}
      />
      <main id="main">
        <section className={styles.hero} aria-labelledby="home-title">
          <img
            className={styles.leftDoodle}
            src="/supdance-home-doodle-left.svg"
            alt=""
            width="248"
            height="180"
          />
          <img
            className={styles.rightDoodle}
            src="/supdance-home-doodle-right.svg"
            alt=""
            width="180"
            height="220"
          />
          <div className={styles.eyebrow}>
            <span /> YOUR CONTENT. YOUR CHANNELS.
          </div>
          <h1 id="home-title">
            让好内容，
            <br />
            自动走向每个平台。
          </h1>
          <p className={styles.heroDescription}>
            把创作、排期与团队协作，
            <br className={styles.smallBreak} />
            放进同一个工作台。
            <br />
            无需开发者密钥，授权自己的账号，
            <br className={styles.mobileBreak} />
            即可在已开放的渠道安排内容。
          </p>
          <ActionLink>找到适合你的方案</ActionLink>
          <div
            className={styles.heroPlatforms}
            aria-label={channels.length ? '当前开放渠道' : '平台适配示例'}
          >
            {heroChannels.map((name) => (
              <PlatformIcon key={name} name={name} size={29} />
            ))}
          </div>
          <a className={styles.channelHint} href="#channels">
            {channels.length
              ? `${channels.length} 种渠道已配置 · 查看可用平台`
              : '平台适配示例 · 查看当前开放渠道'}
            <FiArrowRight aria-hidden="true" />
          </a>
        </section>
        <ProductDemo />
        <div className={styles.principles} aria-label="产品特点">
          <span>
            <FiLink aria-hidden="true" />
            统一应用授权
          </span>
          <span>
            <FiCalendar aria-hidden="true" />
            跨平台内容排程
          </span>
          <span>
            <FiUsers aria-hidden="true" />
            独立团队空间
          </span>
          <span>
            <FiCode aria-hidden="true" />
            基于开源构建
          </span>
        </div>

        <section className={styles.audience} aria-labelledby="audience-title">
          <div className={styles.sectionHeading}>
            <span className={styles.kicker}>MADE FOR YOUR NEXT CHAPTER</span>
            <h2 id="audience-title">
              一个工作台。
              <br />
              不止一种创作方式。
            </h2>
          </div>
          <div className={styles.audienceGrid}>
            <article>
              <FiEdit3 aria-hidden="true" />
              <h3>独立创作者</h3>
              <p>
                把灵感集中记录，把内容提前安排。少一些来回切换，多一点专注创作的时间。
              </p>
            </article>
            <article>
              <FiUsers aria-hidden="true" />
              <h3>品牌与运营团队</h3>
              <p>
                在共同的内容日历中协作，为不同账号整理素材、文案与排期，让每一步都有迹可循。
              </p>
            </article>
            <article>
              <FiCode aria-hidden="true" />
              <h3>开发者与自动化团队</h3>
              <p>
                通过 API、Webhook 与兼容的 MCP
                客户端，把内容发布接入你已有的工具与流程。
              </p>
            </article>
          </div>
        </section>

        <section
          className={styles.workflowSection}
          id="workflow"
          aria-labelledby="workflow-title"
        >
          <div className={styles.sectionHeading}>
            <span className={styles.kicker}>
              LESS SWITCHING. MORE CREATING.
            </span>
            <h2 id="workflow-title">
              让工具配合你，
              <br />
              让想法继续向前。
            </h2>
            <p>
              从手动创作到自动化流程，
              <br className={styles.mobileBreak} />
              用适合自己的方式管理内容。
            </p>
          </div>
          <div className={styles.workflowCards}>
            <article className={styles.purpleWorkflow}>
              <div className={styles.workflowGraphic}>
                <div className={styles.promptCard}>
                  <div>
                    <img src="/supdance-go.svg" alt="" width="28" height="28" />
                    <span>我的内容工作流</span>
                  </div>
                  <p>
                    把这周的内容，
                    <br />
                    安排得井井有条。
                  </p>
                  <div className={styles.promptChannels}>
                    {['Instagram', 'LinkedIn', 'YouTube', 'X'].map((name) => (
                      <PlatformIcon key={name} name={name} size={28} />
                    ))}
                  </div>
                  <span>
                    <FiCheck aria-hidden="true" />
                    构思 → 编辑 → 排期
                  </span>
                </div>
              </div>
              <div className={styles.workflowCardCopy}>
                <span className={styles.tag}>MCP & API</span>
                <h3>
                  连接你的工具，
                  <br />
                  延续你的工作方式。
                </h3>
                <p>
                  让兼容的客户端查询渠道、准备草稿、安排排期。MCP 与 API
                  的接入方式，以本实例实际开放配置为准。
                </p>
                <a href="#demo">
                  了解内容工作流
                  <FiArrowUpRight aria-hidden="true" />
                </a>
              </div>
            </article>
            <article className={styles.pinkWorkflow}>
              <div className={styles.workflowCardCopy}>
                <span className={styles.tag}>
                  {props.capabilities.ai
                    ? 'AI ASSISTED'
                    : 'YOUR CREATIVE SPACE'}
                </span>
                <h3>
                  {props.capabilities.ai ? (
                    <>
                      从一个灵感，
                      <br />
                      到下一条好内容。
                    </>
                  ) : (
                    <>
                      创作的主导权，
                      <br />
                      始终在你手中。
                    </>
                  )}
                </h3>
                <p>
                  {props.capabilities.ai
                    ? '使用已开通的 AI 能力准备文案初稿，再按品牌语气与不同平台完善表达。可用功能与额度见订阅方案。'
                    : '在编辑器中准备文案、整理素材，再逐个平台检查预览。需要时保存为草稿，让好想法有继续打磨的空间。'}
                </p>
                <a href="/pricing#compare">
                  查看功能与方案
                  <FiArrowUpRight aria-hidden="true" />
                </a>
              </div>
              <div className={styles.writingGraphic}>
                <div>
                  <span>
                    <FiEdit3 aria-hidden="true" />
                    {props.capabilities.ai
                      ? '创作初稿 · 示例'
                      : '内容草稿 · 示例'}
                  </span>
                  <p>
                    从今天的一个小发现，
                    <br />
                    开始下一段故事。
                  </p>
                  <div className={styles.writingLine} />
                  <div className={styles.writingLine} />
                  <small>你的想法，你的表达。</small>
                </div>
              </div>
            </article>
          </div>
          <div className={styles.apiBand}>
            <div>
              <FiCode aria-hidden="true" />
              <div>
                <h3>已经有自己的工作流？</h3>
                <p>
                  用 API 与 Webhook，把发布能力接入现有工具。团队方案还支持 RSS
                  自动排程。
                </p>
              </div>
            </div>
            <a href="/pricing#compare">
              比较方案
              <FiArrowUpRight aria-hidden="true" />
            </a>
          </div>
        </section>

        <section
          className={styles.features}
          id="features"
          aria-labelledby="features-title"
        >
          <div className={styles.sectionHeading}>
            <span className={styles.kicker}>EVERYTHING IN ONE PLACE</span>
            <h2 id="features-title">
              内容的每一步，
              <br />
              <span className={styles.underlined}>都在这里。</span>
            </h2>
            <p>
              连接、创作、排程与回顾，
              <br className={styles.mobileBreak} />
              保持在同一个节奏里。
            </p>
          </div>
          <div className={styles.featureGrid}>
            <article className={styles.planningFeature}>
              <span className={styles.tag}>PLANNING</span>
              <h3>
                下一周的好内容，
                <br />
                现在就安排好。
              </h3>
              <p>
                用日历查看排期，调整时间。草稿、定时发布与循环排期，让内容计划更从容。
              </p>
              <div className={styles.agenda}>
                {samplePosts.slice(0, 3).map((post, i) => (
                  <div key={post.title}>
                    <span>
                      0{i + 1}
                      <small>周{['一', '三', '五'][i]}</small>
                    </span>
                    <PlatformIcon name={post.platform} size={26} />
                    <div>
                      <strong>{post.title}</strong>
                      <small>{post.time} · 排程示例</small>
                    </div>
                    <FiCheck aria-hidden="true" />
                  </div>
                ))}
              </div>
              <a className={styles.featureLink} href="#demo">
                体验排程示例
                <FiPlay aria-hidden="true" />
              </a>
            </article>
            <article className={styles.teamFeature}>
              <div className={styles.teamGraphic}>
                <div className={styles.teamInitials}>
                  <span>林</span>
                  <span>陈</span>
                  <span>GO</span>
                </div>
                <div className={styles.teamMessage}>
                  <FiCheck aria-hidden="true" />
                  <div>
                    <strong>创意、内容和排期</strong>
                    <span>在同一个工作空间相遇。</span>
                  </div>
                </div>
              </div>
              <span className={styles.tag}>TEAMWORK</span>
              <h3>
                各有所长，
                <br />
                一起把内容做好。
              </h3>
              <p>
                团队方案支持成员协作。账号、素材与内容按工作空间管理，让协作保持清晰。
              </p>
            </article>
            <article className={styles.composerFeature}>
              <div className={styles.composerFeatureCopy}>
                <span className={styles.tag}>MADE FOR EACH CHANNEL</span>
                <h3>
                  同一个主题，
                  <br />
                  各有各的精彩。
                </h3>
                <p>
                  按平台调整文案和素材，在发布前检查预览。点击渠道，看看不同表达的示例。
                </p>
                <span className={styles.featureAside}>
                  示例渠道不代表当前已全部开放。
                </span>
              </div>
              <ChannelComposer />
            </article>
            <article className={styles.libraryFeature}>
              <FiImage className={styles.featureIcon} aria-hidden="true" />
              <span className={styles.tag}>MEDIA LIBRARY</span>
              <h3>
                素材有序，
                <br />
                灵感不散场。
              </h3>
              <p>
                把常用图片与视频放进素材库，准备内容时随手调用。
                {props.capabilities.editor
                  ? '已开通的图片编辑器，让视觉调整更方便。'
                  : '从一次拍摄，到多次创作，让素材持续发挥价值。'}
              </p>
              <div className={styles.libraryLabels}>
                <span>
                  <FiImage aria-hidden="true" />
                  图片素材
                </span>
                <span>
                  <FiPlay aria-hidden="true" />
                  视频内容
                </span>
                <span>
                  <FiLayers aria-hidden="true" />
                  创作集合
                </span>
              </div>
            </article>
            <article className={styles.insightFeature}>
              <FiRepeat className={styles.featureIcon} aria-hidden="true" />
              <span className={styles.tag}>REVIEW & REPEAT</span>
              <h3>
                每一次发布，
                <br />
                都是下一次的起点。
              </h3>
              <p>
                集中回看发布记录与支持渠道提供的数据，理解哪些内容值得继续。可用指标取决于平台权限。
              </p>
              <div className={styles.insightLabels}>
                <span>回顾内容</span>
                <FiArrowRight aria-hidden="true" />
                <span>调整计划</span>
                <FiArrowRight aria-hidden="true" />
                <span>继续创作</span>
              </div>
            </article>
          </div>
        </section>

        <section
          className={styles.channels}
          id="channels"
          aria-labelledby="channels-title"
        >
          <div className={styles.sectionHeading}>
            <span className={styles.kicker}>YOUR WORLD, CONNECTED</span>
            <h2 id="channels-title">
              你的观众在哪里，
              <br />
              内容就走向哪里。
            </h2>
            <p>
              SupDance 维护开发者应用。
              <br className={styles.mobileBreak} />
              你授权自己的账号，管理自己的内容。
            </p>
          </div>
          {channels.length > 0 ? (
            <>
              <div className={styles.channelGrid}>
                {channels.map((name) => (
                  <div className={styles.channelTile} key={name}>
                    <PlatformIcon name={name} size={40} />
                    <span>{name}</span>
                  </div>
                ))}
              </div>
              <p className={styles.channelsNote}>
                以上为当前已配置的渠道。连接与发布仍需满足平台授权、账号类型、审核及配额要求。
              </p>
            </>
          ) : (
            <div className={styles.channelsPending}>
              <FiLink aria-hidden="true" />
              <h3>连接入口，正在准备。</h3>
              <p>
                已开放的平台会显示在这里。开通前，请先确认你需要的社交渠道是否可用。
              </p>
              {props.supportEmail ? (
                <a
                  href={`mailto:${encodeURIComponent(
                    props.supportEmail
                  ).replace('%40', '@')}`}
                >
                  咨询渠道开放情况
                  <FiArrowUpRight aria-hidden="true" />
                </a>
              ) : (
                <a href="/pricing">
                  查看方案与服务说明
                  <FiArrowUpRight aria-hidden="true" />
                </a>
              )}
            </div>
          )}
        </section>

        <section className={styles.banner}>
          <div>
            <span className={styles.kicker}>MAKE ROOM FOR YOUR NEXT IDEA</span>
            <h2>
              把下一周的内容，
              <br />
              安排好。
            </h2>
            <p>
              从一个账号，到一个团队。
              <br />
              找到适合你的创作节奏。
            </p>
          </div>
          <ActionLink>查看订阅方案</ActionLink>
        </section>

        <section className={styles.trust} aria-labelledby="trust-title">
          <div className={styles.sectionHeading}>
            <span className={styles.kicker}>CLEAR BY DESIGN</span>
            <h2 id="trust-title">
              创作可以自由，
              <br />
              服务应该清楚。
            </h2>
          </div>
          <div className={styles.trustGrid}>
            <article>
              <FiShield aria-hidden="true" />
              <h3>账号由你授权</h3>
              <p>
                开发者应用统一维护，每个社交账号分别授权。自己的内容与团队，留在自己的工作空间。
              </p>
            </article>
            <article>
              <FiLayers aria-hidden="true" />
              <h3>方案明明白白</h3>
              <p>
                渠道数、团队能力、API 与 AI
                额度，在订阅页逐项对比。账单与续订在工作台管理。
              </p>
              <a href="/pricing#compare">
                查看方案对比
                <FiArrowUpRight aria-hidden="true" />
              </a>
            </article>
            <article>
              <FiCode aria-hidden="true" />
              <h3>基于开源，独立运营</h3>
              <p>
                SupDance GO 基于 Postiz
                开源软件构建。你可以查看对应源码，了解这个工作台。
              </p>
              <a
                href={props.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                查看项目源码
                <FiArrowUpRight aria-hidden="true" />
              </a>
            </article>
          </div>
        </section>

        <section className={styles.faq} id="faq" aria-labelledby="faq-title">
          <div>
            <span className={styles.kicker}>GOOD QUESTIONS</span>
            <h2 id="faq-title">
              你可能
              <br />
              还想了解。
            </h2>
            <img
              src="/supdance-home-faq-underline.svg"
              alt=""
              width="228"
              height="62"
            />
          </div>
          <div className={styles.faqItems}>
            {faqs.map(([question, answer]) => (
              <details key={question}>
                <summary>
                  {question}
                  <FiChevronDown aria-hidden="true" />
                </summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>
        <section className={styles.closing}>
          <span className={styles.kicker}>LESS FRICTION. MORE EXPRESSION.</span>
          <h2>
            下一条好内容，
            <br />
            从这里出发。
          </h2>
          <p>把时间留给创作，把排程交给 SupDance GO。</p>
          <ActionLink>选择你的方案</ActionLink>
          <a className={styles.closingLogin} href="/auth/login">
            已经有账号？登录工作台
            <FiArrowRight aria-hidden="true" />
          </a>
        </section>
      </main>
      <SupdanceMarketingFooter
        termsUrl={props.termsUrl}
        privacyUrl={props.privacyUrl}
        sourceUrl={props.sourceUrl}
        supportEmail={props.supportEmail}
      />
    </div>
  );
}
