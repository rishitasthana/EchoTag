import * as Sharing from 'expo-sharing';

import { useAction } from '@/hooks/use-action';

/** Gets a file from the server and opens the phone's share sheet, where it can be saved or sent. */
export function useShareFile() {
  const { run, ...state } = useAction();
  const share = (download: () => Promise<string>, key?: string) =>
    run(async () => {
      const uri = await download();
      // Closing the share sheet without choosing anything isn't an error.
      await Sharing.shareAsync(uri);
    }, key);
  return { ...state, share };
}
