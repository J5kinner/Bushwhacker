import { LocationFrame } from "./location-frame";

export default function Loading() {
  return (
    <LocationFrame>
      <div className="flex-1 animate-pulse bg-black/5 dark:bg-white/10" />
      <div className="h-40 shrink-0 bg-background" />
    </LocationFrame>
  );
}
