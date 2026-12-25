import type { ReactNode } from 'react';
import { ActivityIndicator } from 'react-native';

import type { useResource } from '@/hooks/use-resource';
import { useTheme } from '@/theme';

import { Button } from './button';
import { ErrorMessage } from './error-message';

interface ResourceViewProps<T> {
  resource: Pick<ReturnType<typeof useResource<T>>, 'data' | 'error' | 'isRefreshing' | 'refresh'>;
  children: (data: T) => ReactNode;
}

/** Shows loading, an error with a way to try again, or the data. */
export function ResourceView<T>({ resource: { data, error, isRefreshing, refresh }, children }: ResourceViewProps<T>) {
  const { colors } = useTheme();
  return (
    <>
      {error ? (
        <>
          <ErrorMessage message={error} />
          <Button label="Try again" variant="secondary" onPress={refresh} loading={isRefreshing} />
        </>
      ) : null}
      {data !== null ? children(data) : error ? null : (
        <ActivityIndicator accessibilityLabel="Loading" color={colors.primary} />
      )}
    </>
  );
}
