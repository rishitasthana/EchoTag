import { endAllSessions, endSession, listSessions } from '@/api/settings';
import { Button } from '@/components/button';
import { ErrorMessage } from '@/components/error-message';
import { IconButton } from '@/components/icon-button';
import { ListRow } from '@/components/list-row';
import { PageHeader } from '@/components/page-header';
import { ResourceView } from '@/components/resource-view';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { signedIn } from '@/features/connection/signed-in';
import { useAction } from '@/hooks/use-action';
import { useApi } from '@/hooks/use-api';
import { confirm } from '@/lib/confirm';
import { formatDate, parseServerDate } from '@/lib/format';

export default signedIn(function SessionsScreen({ credentials }) {
  const sessions = useApi(credentials, listSessions);
  const { isBusy, busyKey, error, run } = useAction();

  async function endAll() {
    const agreed = await confirm('Sign out every browser?', 'This phone stays signed in.', 'Sign out');
    if (!agreed) return;
    await run(async () => {
      await endAllSessions(credentials);
      sessions.setData([]);
    }, 'all');
  }

  return (
    <Screen edges={['bottom']}>
      <PageHeader
        icon="security"
        eyebrow="Sessions and security"
        title="Web sign-ins"
        description="Browsers signed in to the web app. Phones and scripts use API keys, which you can remove under API keys."
      />
      <ErrorMessage message={error} />
      <ResourceView resource={sessions}>
        {(items) =>
          items.length === 0 ? (
            <Text color="textMuted">No browser is signed in.</Text>
          ) : (
            <>
              {items.map(({ session_id: id, ...session }) => {
                const lastUsed = parseServerDate(session.last_used_at);
                return (
                  <ListRow
                    key={id}
                    title={session.user_agent || 'Unknown browser'}
                    description={[session.ip_address, lastUsed && `last used ${formatDate(lastUsed)}`].filter(Boolean).join(' · ')}
                  >
                    <IconButton
                      icon="logout"
                      label={`Sign out ${session.user_agent || 'this browser'}`}
                      disabled={isBusy}
                      loading={busyKey === id}
                      onPress={() =>
                        void run(async () => {
                          await endSession(credentials, id);
                          sessions.setData((current) => current?.filter((item) => item.session_id !== id) ?? null);
                        }, id)
                      }
                    />
                  </ListRow>
                );
              })}
              <Button label="Sign out every browser" onPress={() => void endAll()} disabled={isBusy} loading={busyKey === 'all'} />
            </>
          )
        }
      </ResourceView>
    </Screen>
  );
});
