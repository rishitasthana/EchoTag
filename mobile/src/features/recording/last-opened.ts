interface OpenedRecording {
  id: string;
  name: string;
}

/** What the Studio button opens. It's only read when the button is pressed, so nothing redraws when it changes. */
let lastOpened: OpenedRecording | null = null;

export const getLastOpened = () => lastOpened;

export function setLastOpened(recording: OpenedRecording | null) {
  lastOpened = recording;
}
