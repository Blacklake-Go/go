import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getCookieUrlFromDomain } from '@gitroom/helpers/subdomain/subdomain.management';
import { internalFetch } from '@gitroom/helpers/utils/internal.fetch';
import { isSupdanceSaasEnabled } from '@gitroom/helpers/configuration/supdance-saas.configuration';
import {
  parseSupdancePlanSelection,
  supdanceBillingPath,
} from '@gitroom/helpers/supdance/plan-selection';
import acceptLanguage from 'accept-language';
import {
  cookieName,
  headerName,
  languages,
} from '@gitroom/react/translation/i18n.config';
acceptLanguage.languages(languages);

// This function can be marked `async` if using `await` inside
export async function proxy(request: NextRequest) {
  const nextUrl = request.nextUrl;
  const authCookie =
    request.cookies.get('auth') ||
    request.headers.get('auth') ||
    nextUrl.searchParams.get('loggedAuth');
  const lng = request.cookies.has(cookieName)
    ? acceptLanguage.get(request.cookies.get(cookieName).value)
    : acceptLanguage.get(
        request.headers.get('Accept-Language') ||
          request.headers.get('accept-language')
      );

  const requestHeaders = new Headers(request.headers);
  if (lng) {
    requestHeaders.set(headerName, lng);
  }

  const topResponse = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  if (lng) {
    topResponse.headers.set(cookieName, lng);
  }

  // Only these exact marketing paths are public; their subpaths stay protected.
  if (nextUrl.pathname === '/home' || nextUrl.pathname === '/pricing') {
    return topResponse;
  }
  // Marketing can go live before billing and managed providers are ready.
  // Preserve invitation, provider and login-return flows on the root URL.
  if (
    !authCookie &&
    nextUrl.pathname === '/' &&
    (isSupdanceSaasEnabled() || process.env.SUPDANCE_PUBLIC_SITE === 'true') &&
    !['org', 'provider', 'returnUrl'].some((key) =>
      nextUrl.searchParams.has(key)
    )
  ) {
    const homeUrl = nextUrl.clone();
    homeUrl.pathname = '/home';
    const response = NextResponse.rewrite(homeUrl, {
      request: { headers: requestHeaders },
    });
    if (lng) {
      response.headers.set(cookieName, lng);
    }
    return response;
  }
  if (isSupdanceSaasEnabled() && !authCookie) {
    const check = nextUrl.searchParams.get('check');
    const checkoutReturn = nextUrl.pathname === '/launches' && !!check && /^[a-zA-Z0-9_-]{1,128}$/.test(check);
    if (nextUrl.pathname === '/billing' || checkoutReturn) {
      const selection = parseSupdancePlanSelection(nextUrl.searchParams);
      let path = '/billing';
      if (checkoutReturn) {
        const params = new URLSearchParams({check:check!});
        for (const flag of ['trialStart','onboarding']) if (nextUrl.searchParams.get(flag) === 'true') params.set(flag,'true');
        path = '/launches?' + params;
      } else if (nextUrl.searchParams.get('view') === 'history') path = '/billing?view=history';
      else if (nextUrl.searchParams.get('cancel') === 'true') {
        path = '/billing?' + new URLSearchParams({cancel:'true',...selection});
      } else if (selection.plan) path = supdanceBillingPath(selection.plan, selection.period || 'MONTHLY');
      const login = new URL('/auth', nextUrl.href);
      // Use the deployment's public origin. NextURL normalizes loopback hosts,
      // and a reverse proxy can expose an internal origin to this process.
      const publicOrigin = new URL(process.env.FRONTEND_URL || nextUrl.origin)
        .origin;
      login.searchParams.set('returnUrl', new URL(path, publicOrigin).href);
      return NextResponse.redirect(login);
    }
  }

  if (nextUrl.pathname.startsWith('/modal/') && !authCookie) {
    return NextResponse.redirect(new URL(`/auth/login-required`, nextUrl.href));
  }

  if (
    nextUrl.pathname.startsWith('/uploads/') ||
    nextUrl.pathname.startsWith('/p/') ||
    nextUrl.pathname.startsWith('/provider/') ||
    nextUrl.pathname.startsWith('/icons/') ||
    // the consent screen of MCP / OAuth clients handles signed-out visitors
    // itself (sign in and come back, or connect a self-hosted instance)
    nextUrl.pathname.startsWith('/oauth/authorize')
  ) {
    return topResponse;
  }

  if (
    nextUrl.pathname.startsWith('/integrations/social/') &&
    nextUrl.href.indexOf('state=login') === -1
  ) {
    return topResponse;
  }

  // the page of a connect link (public API), opened by people with no account
  if (nextUrl.pathname.startsWith('/integrations/connect/')) {
    return topResponse;
  }

  // If the URL is logout, delete the cookie and redirect to login
  if (nextUrl.href.indexOf('/auth/logout') > -1) {
    const response = NextResponse.redirect(
      new URL('/auth/login', nextUrl.href)
    );
    response.cookies.set('auth', '', {
      path: '/',
      ...(!process.env.NOT_SECURED
        ? {
            secure: true,
            httpOnly: true,
            sameSite: false,
          }
        : {}),
      maxAge: -1,
      domain: getCookieUrlFromDomain(process.env.FRONTEND_URL!),
    });
    return response;
  }

  if (
    nextUrl.pathname.startsWith('/auth/register') &&
    process.env.DISABLE_REGISTRATION === 'true'
  ) {
    return NextResponse.redirect(new URL('/auth/login', nextUrl.href));
  }

  const org = nextUrl.searchParams.get('org');
  const url = new URL(nextUrl).search;
  if (!nextUrl.pathname.startsWith('/auth') && !authCookie) {
    const providers = ['google', 'settings'];
    const findIndex = providers.find((p) => nextUrl.href.indexOf(p) > -1);
    const additional = !findIndex
      ? ''
      : (url.indexOf('?') > -1 ? '&' : '?') +
        `provider=${(findIndex === 'settings'
          ? process.env.POSTIZ_GENERIC_OAUTH
            ? 'generic'
            : 'github'
          : findIndex
        ).toUpperCase()}`;
    return NextResponse.redirect(
      new URL(`/auth${url}${additional}`, nextUrl.href)
    );
  }

  // If the url is /auth and the cookie exists, redirect to /
  if (nextUrl.pathname.startsWith('/auth') && authCookie) {
    return NextResponse.redirect(new URL(`/${url}`, nextUrl.href));
  }
  if (nextUrl.pathname.startsWith('/auth') && !authCookie) {
    if (org) {
      const redirect = NextResponse.redirect(new URL(`/`, nextUrl.href));
      redirect.cookies.set('org', org, {
        ...(!process.env.NOT_SECURED
          ? {
              path: '/',
              secure: true,
              httpOnly: true,
              sameSite: false,
              domain: getCookieUrlFromDomain(process.env.FRONTEND_URL!),
            }
          : {}),
        expires: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000),
      });
      return redirect;
    }
    return topResponse;
  }
  try {
    if (org) {
      const { id } = await (
        await internalFetch('/user/join-org', {
          body: JSON.stringify({
            org,
          }),
          method: 'POST',
          // joining doesn't depend on the selected org, and a stale one
          // would be refused
          headers: { showorg: '' },
        })
      ).json();
      const redirect = NextResponse.redirect(
        new URL(`/?added=true`, nextUrl.href)
      );
      if (id) {
        redirect.cookies.set('showorg', id, {
          ...(!process.env.NOT_SECURED
            ? {
                path: '/',
                secure: true,
                httpOnly: true,
                sameSite: false,
                domain: getCookieUrlFromDomain(process.env.FRONTEND_URL!),
              }
            : {}),
          expires: new Date(Date.now() + 1000 * 60 * 60 * 24 * 365),
        });
      }
      return redirect;
    }
    if (nextUrl.pathname === '/') {
      return NextResponse.redirect(
        new URL(
          !!process.env.IS_GENERAL ? '/launches' : `/analytics`,
          nextUrl.href
        )
      );
    }

    return topResponse;
  } catch (err) {
    console.log('err', err);
    return NextResponse.redirect(new URL('/auth/logout', nextUrl.href));
  }
}

// See "Matching Paths" below to learn more
export const config = {
  matcher: '/((?!api/|_next/|_static/|_vercel|[\\w-]+\\.\\w+).*)',
};
