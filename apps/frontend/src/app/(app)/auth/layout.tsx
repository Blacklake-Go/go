import { getT } from '@gitroom/react/translation/get.translation.service.backend';

export const dynamic = 'force-dynamic';
import { ReactNode } from 'react';
import loadDynamic from 'next/dynamic';
import { TestimonialComponent } from '@gitroom/frontend/components/auth/testimonial.component';
import { AttributionComponent } from '@gitroom/frontend/components/auth/attribution.component';
import { LogoTextComponent } from '@gitroom/frontend/components/ui/logo-text.component';
import { MantineWrapper } from '@gitroom/react/helpers/mantine.wrapper';
import { Toaster } from '@gitroom/react/toaster/toaster';
import Link from 'next/link';
import { isSupdanceSaasEnabled } from '@gitroom/helpers/configuration/supdance-saas.configuration';
const ReturnUrlComponent = loadDynamic(() => import('./return.url.component'));
export default async function AuthLayout({
  children,
}: {
  children: ReactNode;
}) {
  const t = await getT();
  const supdanceSaas = isSupdanceSaasEnabled();

  return (
    <MantineWrapper>
      <Toaster />
      <div className="bg-[#0E0E0E] flex flex-1 p-[12px] gap-[12px] min-h-screen w-screen text-white">
        {/*<style>{`html, body {overflow-x: hidden;}`}</style>*/}
        <ReturnUrlComponent />
        <AttributionComponent />
        <div className="flex flex-col py-[40px] px-[20px] flex-1 lg:w-[600px] lg:flex-none rounded-[12px] text-white p-[12px] bg-[#1A1919]">
          <div className="w-full max-w-[440px] mx-auto justify-center gap-[20px] h-full flex flex-col text-white">
            <LogoTextComponent />
            <div className="flex">{children}</div>
            {supdanceSaas && (
              <div className="flex flex-wrap gap-5 text-[12px] text-[#b8b1c2]">
                <Link href="/pricing" className="underline">
                  查看订阅方案
                </Link>
                <a
                  href={
                    process.env.SUPDANCE_SOURCE_URL ||
                    'https://github.com/Blacklake-Go/go'
                  }
                  className="underline"
                  rel="noreferrer"
                  target="_blank"
                >
                  源代码 · AGPL-3.0
                </a>
              </div>
            )}
          </div>
        </div>
        <div className="text-[36px] flex-1 pt-[88px] hidden lg:flex flex-col items-center">
          {supdanceSaas ? (
            <div className="w-full max-w-[600px] px-10">
              <h2 className="text-[42px] font-semibold leading-[1.5]">
                从创作到发布，
                <br />
                <span className="text-[#b49aff]">一个工作台就够了。</span>
              </h2>
              <p className="mt-6 text-[16px] leading-8 text-[#b7b1bf]">
                无需申请开发者应用。登录 SupDance
                GO，授权自己的社交账号，即可开始管理内容。
              </p>
              <ol className="mt-12 flex flex-col gap-9 text-[17px]">
                <li>
                  <span className="mr-5 text-[#8f71c8]">01</span>
                  登录，创建你的工作空间
                </li>
                <li>
                  <span className="mr-5 text-[#8f71c8]">02</span>
                  选择已开放平台，完成账号授权
                </li>
                <li>
                  <span className="mr-5 text-[#8f71c8]">03</span>
                  编辑内容，安排发布时间
                </li>
              </ol>
              <p className="mt-12 text-[12px] leading-6 text-[#8e8799]">
                SupDance GO 基于 Postiz 开源软件构建，由 SupDance 独立运营。
              </p>
            </div>
          ) : (
            <>
              <div className="text-center">
                Over <span className="text-[42px] text-[#FC69FF]">20,000+</span>{' '}
                Entrepreneurs use
                <br />
                Postiz To Grow Their Social Presence
              </div>
              <TestimonialComponent />
            </>
          )}
        </div>
      </div>
    </MantineWrapper>
  );
}
