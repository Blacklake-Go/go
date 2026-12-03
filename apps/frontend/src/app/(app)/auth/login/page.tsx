export const dynamic = 'force-dynamic';
import { Login } from '@gitroom/frontend/components/auth/login';
import { Metadata } from 'next';
import { isGeneralServerSide } from '@gitroom/helpers/utils/is.general.server.side';
import { isSupdanceSaasEnabled } from '@gitroom/helpers/configuration/supdance-saas.configuration';
export const metadata: Metadata = {
  title: `${
    isSupdanceSaasEnabled()
      ? 'SupDance GO'
      : isGeneralServerSide()
      ? 'Postiz'
      : 'Gitroom'
  } Login`,
  description: '',
};
export default async function Auth() {
  return <Login />;
}
