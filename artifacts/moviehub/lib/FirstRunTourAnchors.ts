export type TourAnchorFrame = {
  x: number;
  y: number;
  width: number;
  height: number;
};

const anchors = new Map<string, TourAnchorFrame>();
const listeners = new Set<(route: string, frame: TourAnchorFrame) => void>();

export function publishTourAnchor(route: string, frame: TourAnchorFrame) {
  anchors.set(route, frame);
  listeners.forEach((listener) => listener(route, frame));
}

export function getTourAnchors() {
  return new Map(anchors);
}

export function subscribeToTourAnchors(listener: (route: string, frame: TourAnchorFrame) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
