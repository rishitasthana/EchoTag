import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import type { ColorValue } from 'react-native';

import { colors } from '@/theme';

type PlatformNames = Extract<SymbolViewProps['name'], object>;

/** The same Material icons as the web app, with the closest Apple symbol for iPhone. */
const ICONS = {
  account: { ios: 'person.fill', android: 'person' },
  add: { ios: 'plus', android: 'add' },
  analytics: { ios: 'chart.bar', android: 'analytics' },
  audio: { ios: 'waveform', android: 'graphic_eq' },
  bolt: { ios: 'bolt.fill', android: 'bolt' },
  chapters: { ios: 'list.bullet.indent', android: 'segment' },
  check: { ios: 'checkmark.circle', android: 'task_alt' },
  checklist: { ios: 'checklist', android: 'checklist' },
  clip: { ios: 'scissors', android: 'content_cut' },
  compare: { ios: 'arrow.left.arrow.right', android: 'compare_arrows' },
  copy: { ios: 'doc.on.doc', android: 'content_copy' },
  delete: { ios: 'trash', android: 'delete' },
  done: { ios: 'checkmark.circle.fill', android: 'check_circle' },
  download: { ios: 'square.and.arrow.down', android: 'download' },
  edit: { ios: 'pencil', android: 'edit' },
  entities: { ios: 'point.3.connected.trianglepath.dotted', android: 'hub' },
  explore: { ios: 'safari', android: 'explore' },
  feed: { ios: 'dot.radiowaves.up.forward', android: 'rss_feed' },
  file: { ios: 'doc.badge.arrow.up', android: 'upload_file' },
  filter: { ios: 'line.3.horizontal.decrease', android: 'filter_alt' },
  folder: { ios: 'folder', android: 'folder_open' },
  home: { ios: 'house', android: 'home' },
  key: { ios: 'key', android: 'key' },
  length: { ios: 'timer', android: 'timelapse' },
  lens: { ios: 'square.3.layers.3d', android: 'layers' },
  library: { ios: 'music.note.list', android: 'library_music' },
  link: { ios: 'link', android: 'link' },
  lock: { ios: 'lock', android: 'lock' },
  login: { ios: 'arrow.right.to.line', android: 'login' },
  logout: { ios: 'rectangle.portrait.and.arrow.right', android: 'logout' },
  mail: { ios: 'envelope', android: 'mail' },
  meeting: { ios: 'person.3', android: 'groups' },
  menu: { ios: 'ellipsis', android: 'more_vert' },
  mic: { ios: 'mic', android: 'mic' },
  next: { ios: 'chevron.right', android: 'chevron_right' },
  overview: { ios: 'square.grid.2x2', android: 'dashboard' },
  pause: { ios: 'pause.fill', android: 'pause' },
  play: { ios: 'play.fill', android: 'play_arrow' },
  playlist: { ios: 'text.badge.plus', android: 'queue_music' },
  podcast: { ios: 'antenna.radiowaves.left.and.right', android: 'podcasts' },
  refresh: { ios: 'arrow.triangle.2.circlepath', android: 'autorenew' },
  retry: { ios: 'arrow.clockwise', android: 'refresh' },
  search: { ios: 'magnifyingglass', android: 'search' },
  security: { ios: 'lock.shield', android: 'shield' },
  settings: { ios: 'slider.horizontal.3', android: 'tune' },
  share: { ios: 'square.and.arrow.up', android: 'share' },
  speakers: { ios: 'person.wave.2', android: 'record_voice_over' },
  stop: { ios: 'stop.fill', android: 'stop' },
  studio: { ios: 'chart.bar.fill', android: 'equalizer' },
  study: { ios: 'graduationcap', android: 'school' },
  summary: { ios: 'doc.text', android: 'summarize' },
  todo: { ios: 'circle', android: 'radio_button_unchecked' },
  tag: { ios: 'tag', android: 'label' },
  upload: { ios: 'icloud.and.arrow.up', android: 'cloud_upload' },
  video: { ios: 'video', android: 'videocam' },
  vocabulary: { ios: 'character.book.closed', android: 'dictionary' },
  webhook: { ios: 'arrow.triangle.branch', android: 'webhook' },
} satisfies Record<string, PlatformNames>;
export type IconName = keyof typeof ICONS;

/** Only decoration, so put the meaning in the text or label next to it. */
export function Icon({ name, size = 20, color = colors.textMuted }: { name: IconName; size?: number; color?: ColorValue }) {
  const names: PlatformNames = ICONS[name];
  return <SymbolView name={{ ...names, web: names.android }} size={size} tintColor={color} />;
}
