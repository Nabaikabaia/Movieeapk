export type PlutoWebPlaybackErrorHandler = () => void;

export function attachPlutoWebPlayback(
  _video: HTMLVideoElement,
  _streamUrl: string,
  _onFatalError: PlutoWebPlaybackErrorHandler,
): () => void {
  return () => undefined;
}
