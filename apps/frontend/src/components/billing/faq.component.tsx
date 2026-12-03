'use client';

import { FC, ReactNode, useCallback, useState } from 'react';
import clsx from 'clsx';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import DeleteAccountComponent from '@gitroom/frontend/components/settings/delete-account.component';
const useFaqList = () => {
  const { isGeneral, supdanceSaas, termsUrl, privacyUrl, sourceUrl } =
    useVariables();
  const user = useUser();
  const t = useT();
  if (supdanceSaas) {
    return [
      {
        title: '这是由谁提供的服务？',
        description:
          'SupDance GO 基于 Postiz 开源软件构建，由 SupDance 独立运营。订阅、客户支持与平台应用由 SupDance 管理。',
        content: (
          <a
            href={sourceUrl || 'https://github.com/Blacklake-Go/go'}
            target="_blank"
            rel="noreferrer"
            className="underline"
          >
            查看对应源代码 · AGPL-3.0
          </a>
        ),
      },
      {
        title: '需要自己申请社交平台密钥吗？',
        description:
          '已开放的 OAuth 渠道不需要你申请开发者应用。你仍需在对应平台授权自己的账号；每个账号、主页或频道分别占用一个渠道名额。可连接的平台以当前入口为准。',
      },
      {
        title: '试用、年付和自动续费怎样计算？',
        description: user?.allowTrial
          ? '当前账号可申请 7 天试用，以结算页显示为准。试用通常需要付款方式，结束后自动续费。年付按全年总额一次收取；请在确认前核对本次应付、下次扣款金额与日期。'
          : '是否可试用由账号资格和结算页决定。月付按月续订，年付按全年总额一次收取。请在确认前核对本次应付、下次扣款金额与日期。',
      },
      {
        title: '发布数量和 AI 功能有哪些限制？',
        description:
          '排程受到各平台的发布权限、内容类型、API 配额和频率限制。AI、图片编辑与剪辑只在服务配置可用时显示对应功能和额度。订阅不代表第三方平台无限调用。',
      },
      {
        title: '如何取消订阅或申请退款？',
        description:
          '在账单页面取消续订可停止未来周期的自动续费；取消不等于退还已收费用。试用用户需在试用到期前取消，以避免转为付费。退款与数据处理按 SupDance 的正式服务条款和隐私政策执行。',
        content: (
          <div className="flex flex-wrap gap-5">
            {termsUrl && (
              <a href={termsUrl} className="underline">
                服务条款
              </a>
            )}
            {privacyUrl && (
              <a href={privacyUrl} className="underline">
                隐私政策
              </a>
            )}
          </div>
        ),
      },
      ...(user?.tier?.current === 'FREE'
        ? [
            {
              title: '如何删除账号？',
              description:
                '删除账号会移除关联的组织、渠道和内容，无法撤销。请先确认需要保留的资料，以及现有订阅和待发布任务。',
              content: <DeleteAccountComponent isLink={true} />,
            },
          ]
        : []),
    ];
  }
  return [
    ...(user?.allowTrial
      ? [
          {
            title: t(
              'faq_am_i_going_to_be_charged_by_postiz',
              'Am I going to be charged by Postiz?'
            ),
            description: t(
              'faq_to_confirm_credit_card_information_postiz_will_hold',
              'To confirm credit card information Postiz will hold $2 and release it immediately, you can cancel your subscription anytime from settings without talking to a person'
            ),
          },
        ]
      : []),
    {
      title: t(
        'faq_can_i_trust_postiz_gitroom',
        `Can I trust ${isGeneral ? 'Postiz' : 'Gitroom'}?`
      ),
      description: t(
        'faq_postiz_gitroom_is_proudly_open_source',
        `${
          isGeneral ? 'Postiz' : 'Gitroom'
        } is proudly open-source! We believe in an ethical and transparent culture, meaning that ${
          isGeneral ? 'Postiz' : 'Gitroom'
        } will live forever. You can check out the entire code or use it for personal projects. To view the open-source repository, <a href="https://github.com/gitroomhq/postiz-app" target="_blank" style="text-decoration: underline;">click here</a>.`
      ),
    },
    {
      title: t('faq_what_are_channels', 'What are channels?'),
      description: t(
        'faq_postiz_gitroom_allows_you_to_schedule_posts',
        `${
          isGeneral ? 'Postiz' : 'Gitroom'
        } allows you to schedule your posts between different channels.
A channel is a publishing platform where you can schedule your posts.
For example, you can schedule your posts on X, Facebook, Instagram, TikTok, YouTube, Reddit, Linkedin, Dribbble, Threads and Pinterest.`
      ),
    },
    {
      title: t('faq_what_are_team_members', 'What are team members?'),
      description: t(
        'faq_if_you_have_a_team_with_multiple_members',
        'If you have a team with multiple members, you can invite them to your workspace to collaborate on your posts and add their personal channels'
      ),
    },
    ...(user?.tier?.current === 'FREE'
      ? [
          {
            title: t(
              'faq_how_can_i_delete_my_account',
              'How can I delete my account?'
            ),
            description: t(
              'faq_delete_account_description',
              `If you don't want to continue using ${
                isGeneral ? 'Postiz' : 'Gitroom'
              }, you can delete your account, including all your organizations, channels and posts. This action cannot be undone.`
            ),
            content: <DeleteAccountComponent isLink={true} />,
          },
        ]
      : []),
  ];
};
export const FAQSection: FC<{
  title: string;
  description: string;
  content?: ReactNode;
}> = (props) => {
  const { title, description, content } = props;
  const [show, setShow] = useState(false);
  const changeShow = useCallback(() => {
    setShow(!show);
  }, [show]);
  return (
    <div
      className="bg-sixth p-[24px] border border-tableBorder rounded-[8px] flex flex-col"
      onClick={changeShow}
    >
      <div className={`text-[20px] cursor-pointer flex justify-center`}>
        <div className="flex-1">{title}</div>
        <div className="flex items-center justify-center w-[32px]">
          {!show ? (
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
            >
              <path
                d="M18 12.75H6C5.59 12.75 5.25 12.41 5.25 12C5.25 11.59 5.59 11.25 6 11.25H18C18.41 11.25 18.75 11.59 18.75 12C18.75 12.41 18.41 12.75 18 12.75Z"
                fill="white"
              />
              <path
                d="M12 18.75C11.59 18.75 11.25 18.41 11.25 18V6C11.25 5.59 11.59 5.25 12 5.25C12.41 5.25 12.75 5.59 12.75 6V18C12.75 18.41 12.41 18.75 12 18.75Z"
                fill="white"
              />
            </svg>
          ) : (
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="32"
              height="32"
              viewBox="0 0 32 32"
              fill="none"
            >
              <path
                d="M24 17H8C7.45333 17 7 16.5467 7 16C7 15.4533 7.45333 15 8 15H24C24.5467 15 25 15.4533 25 16C25 16.5467 24.5467 17 24 17Z"
                fill="#ECECEC"
              />
            </svg>
          )}
        </div>
      </div>
      <div
        className={clsx(
          'transition-all duration-500 overflow-hidden',
          !show ? 'max-h-[0]' : 'max-h-[500px]'
        )}
      >
        <div
          onClick={(e) => {
            e.stopPropagation();
          }}
          className={`mt-[16px] w-full text-wrap font-[400] text-[16px] text-customColor17 select-text max-w-[450px]`}
          dangerouslySetInnerHTML={{
            __html: description,
          }}
        />
        {content && (
          <div
            onClick={(e) => {
              e.stopPropagation();
            }}
            className="mt-[16px]"
          >
            {content}
          </div>
        )}
      </div>
    </div>
  );
};
export const FAQComponent: FC = () => {
  const t = useT();
  const list = useFaqList();
  return (
    <div>
      {/*<h3 className="text-[24px] mt-[48px] mb-[40px] tablet:mt-[80px]">*/}
      {/*  {t('frequently_asked_questions', 'Frequently Asked Questions')}*/}
      {/*</h3>*/}
      <div className="gap-[24px] flex-col flex select-none  mt-[48px] mb-[40px] tablet:mt-[80px]">
        {list.map((item, index) => (
          <FAQSection key={index} {...item} />
        ))}
      </div>
    </div>
  );
};
