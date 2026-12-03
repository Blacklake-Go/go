import type { Metadata } from 'next';
import { SupdanceBrand } from '../brand';
import { getSupdancePublicConfig } from '../public-config';
import styles from './home.module.css';

export const supdanceHomeMetadata: Metadata = {
  title: '社交内容排期与发布 · Supdance Go',
  description:
    '在 Supdance Go 规划社交内容、授权自己的账号，并通过同一个工作台管理排期和发布结果。',
  icons: { icon: '/supdance-go.svg' },
};

const steps = [
  {
    title: '授权社交账号',
    description:
      '选择渠道，在对应平台登录并授权。Supdance Go 统一维护开发者应用。',
  },
  {
    title: '创建内容和排期',
    description:
      '准备文案和素材，为各渠道选择发布时间，与团队一起查看发布日历。',
  },
  {
    title: '查看发布进度',
    description: '在工作台查看排期、发布结果和需要处理的授权状态。',
  },
];

const week = ['周一', '周二', '周三', '周四', '周五'];

function CalendarPreview() {
  return (
    <figure className={styles.preview}>
      <figcaption className={styles.previewHeader}>
        <strong>发布日历</strong>
        <span>界面示意</span>
      </figcaption>
      <div className={styles.week}>
        {week.map((day, index) => (
          <div key={day} className={styles.day}>
            <span>{day}</span>
            {index === 0 && <div className={styles.note}>上新预告</div>}
            {index === 2 && <div className={styles.note}>教程视频</div>}
            {index === 4 && <div className={styles.note}>周末灵感</div>}
          </div>
        ))}
      </div>
      <div className={styles.previewFooter}>
        内容、渠道与发布时间集中在一个工作区
      </div>
    </figure>
  );
}

export function SupdanceHomePage() {
  const config = getSupdancePublicConfig();

  return (
    <div className={styles.site}>
      <a className={styles.skip} href="#content">
        跳至主要内容
      </a>
      <header className={styles.header}>
        <a href="/" aria-label="Supdance Go 首页">
          <SupdanceBrand />
        </a>
        <nav aria-label="主要导航">
          <a href="#workflow">使用流程</a>
          <a href="#channels">渠道</a>
          <a href="/pricing">定价</a>
        </nav>
        <a className={styles.login} href="/auth/login">
          登录工作台
        </a>
      </header>
      <main id="content">
        <section className={styles.hero} aria-labelledby="home-title">
          <div>
            <p className={styles.eyebrow}>SUPDANCE GO / 社媒发布工作台</p>
            <h1 id="home-title">
              把内容排好，
              <br />
              让每个平台<strong>准时上线。</strong>
            </h1>
            <p className={styles.lead}>
              在一个日历里规划多平台内容。连接你的社交账号、安排发布时间，再回到工作台查看发布结果。
            </p>
            <div className={styles.actions}>
              {config.acceptingCustomers && (
                <a className={styles.primary} href="/auth">
                  创建工作区
                </a>
              )}
              <a
                className={
                  config.acceptingCustomers ? styles.secondary : styles.primary
                }
                href="/pricing"
              >
                查看订阅方案 <span aria-hidden="true">↗</span>
              </a>
            </div>
          </div>
          <CalendarPreview />
        </section>
        <section
          id="workflow"
          className={styles.section}
          aria-labelledby="workflow-title"
        >
          <h2 id="workflow-title">从账号授权到定时发布</h2>
          <ol className={styles.steps}>
            {steps.map(({ title, description }) => (
              <li key={title}>
                <h3>{title}</h3>
                <p>{description}</p>
              </li>
            ))}
          </ol>
        </section>
        <section
          id="channels"
          className={styles.section}
          aria-labelledby="channels-title"
        >
          <h2 id="channels-title">可连接的渠道</h2>
          {config.channels.length ? (
            <ul className={styles.channels}>
              {config.channels.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          ) : (
            <p className={styles.status}>新用户的渠道接入尚未开放。</p>
          )}
          <p className={styles.status}>
            客户通过平台授权自己的账号，无需填写开发者密钥。
          </p>
        </section>
      </main>
      <footer className={styles.footer}>
        <a href="/">
          <SupdanceBrand />
        </a>
        <nav aria-label="页脚导航">
          <a href="/pricing">订阅方案</a>
          <a href={config.sourceUrl}>源码</a>
          {config.termsUrl && <a href={config.termsUrl}>服务条款</a>}
          {config.privacyUrl && <a href={config.privacyUrl}>隐私政策</a>}
          {config.supportEmail && (
            <a href={`mailto:${config.supportEmail}`}>联系我们</a>
          )}
        </nav>
      </footer>
    </div>
  );
}
