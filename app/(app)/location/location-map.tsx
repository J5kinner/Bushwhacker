"use client";

import { useEffect, useRef, type RefObject } from "react";
import type { LayerGroup, Map as LeafletMap, Marker } from "leaflet";
// Static, not dynamic. Only Leaflet's JS touches `window` at import time; its
// stylesheet is a plain CSS import that Next extracts at build time, and
// `await import()` on a stylesheet is not reliably handled.
import "leaflet/dist/leaflet.css";
import type { MemberLocation } from "@/lib/queries";
import { distanceBetween, type Coordinates } from "@/lib/proximity";
import type { TravelMode } from "@/lib/member-route";
import { memberColour, visiblePosition } from "./member-position";

/** A route to draw. Must keep its identity between renders, or it is redrawn. */
export type RouteLine = { mode: TravelMode; points: [number, number][] };

type Dot = { userId: string; name: string; colour: string; position: Coordinates };

/**
 * OpenStreetMap only serves light tiles, so dark mode inverts them, and turns the
 * hues back so water stays blue and parks stay green. Only the tiles: the dots and
 * the route keep their own colours. The `!`s beat Leaflet's stylesheet.
 */
const DARK_MAP = [
  "dark:bg-zinc-900!",
  "dark:[&_.leaflet-tile-pane]:[filter:invert(1)_hue-rotate(180deg)_brightness(0.95)_contrast(0.9)]",
  "dark:[&_.leaflet-tooltip]:border-zinc-700!",
  "dark:[&_.leaflet-tooltip]:bg-zinc-800!",
  "dark:[&_.leaflet-tooltip]:text-zinc-100!",
  "dark:[&_.leaflet-tooltip-top]:before:border-t-zinc-800!",
  "dark:[&_.leaflet-tooltip-bottom]:before:border-b-zinc-800!",
  "dark:[&_.leaflet-tooltip-right]:before:border-r-zinc-800!",
].join(" ");

/** Members with a position worth drawing, in list order. */
function toDots(members: MemberLocation[]): Dot[] {
  return members.flatMap((m) => {
    const position = visiblePosition(m);
    if (!position) return [];
    return [
      { userId: m.userId, name: m.name, colour: memberColour(members, m.userId), position },
    ];
  });
}

/** Closer than this, two dots land on top of each other at the opening zoom. */
const OVERLAP_M = 60;
const NUDGE_PX = 9;
/** Room for the lower half of a dot and the name beneath it. */
const DOT_CLEARANCE_PX = 40;

/**
 * How far to shift a dot sideways so two people in the same place still read as
 * two dots. Each moves towards the side it is already on.
 */
function nudgeFor(dot: Dot, dots: Dot[]): number {
  const other = dots.find((d) => d.userId !== dot.userId);
  if (!other || distanceBetween(dot.position, other.position) > OVERLAP_M) return 0;
  const gap = dot.position.longitude - other.position.longitude;
  const isLeft = gap === 0 ? dots.indexOf(dot) === 0 : gap < 0;
  return isLeft ? -NUDGE_PX : NUDGE_PX;
}

/** Fit everyone, and any route, into the part of the map above the card. */
function fitAll(
  map: LeafletMap,
  dots: Dot[],
  home: Coordinates | null,
  route: RouteLine | null,
  cardHeight: number,
) {
  const points = dots.map((dot) => toLatLng(dot.position));
  if (route) points.push(...route.points);
  if (points.length === 0 && home) points.push(toLatLng(home));
  if (points.length === 0) {
    // Nothing to show: a wide view beats an empty grey square.
    map.setView(SYDNEY, 9);
    return;
  }
  map.fitBounds(points, {
    paddingTopLeft: [48, 72],
    paddingBottomRight: [48, cardHeight + 48],
    maxZoom: points.length === 1 ? 14 : 15,
    // Leaflet drops a second fit made while the first is still zooming, which left
    // a route that arrived quickly partly off the screen.
    animate: false,
  });
}

/** Shown when there is nobody, and no home, to centre on. */
const SYDNEY: [number, number] = [-33.8688, 151.2093];

const toLatLng = (p: Coordinates): [number, number] => [p.latitude, p.longitude];

/**
 * Both members on an OpenStreetMap base layer.
 *
 * Plain Leaflet rather than react-leaflet: one map, one dependency instead of
 * two. Leaflet's JS is imported dynamically inside the effect because it
 * touches `window` at module scope, which would break the server render.
 *
 * Markers are `divIcon`s rather than Leaflet's default marker. The default one
 * resolves its PNGs relative to the stylesheet, which bundlers rewrite — the
 * well-known result is invisible or broken-image pins. A CSS dot has no assets
 * to lose, and colour-coding two people reads better than two identical pins.
 * It also means the dots still show when the tiles fail to load.
 *
 * OSM's tile usage policy allows light use like this and requires the
 * attribution rendered below.
 */
export function LocationMap({
  members,
  home,
  route,
  recentreCount,
  keepDotsClear,
  cardRef,
}: {
  members: MemberLocation[];
  home: Coordinates | null;
  route: RouteLine | null;
  /** Goes up by one each time the map should fit everyone, and any route, again. */
  recentreCount: number;
  /** Fit again if the card grows over a dot. Off for panels that cover the map on purpose. */
  keepDotsClear: boolean;
  /** The card over the bottom of the map, measured so no dot sits under it. */
  cardRef: RefObject<HTMLElement | null>;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const lineRef = useRef<LayerGroup | null>(null);
  const fittedRef = useRef<string | null>(null);

  // Read inside the effect so `members` itself need not be a dependency — a new
  // array identity on every poll would redraw the markers each render. Synced
  // from its own effect, not during render, because React forbids mutating a
  // ref's `.current` outside an effect or event handler (react-hooks/refs).
  // Declared before the draw effect below so it always runs first within a
  // commit, keeping the ref current by the time draw() reads it.
  const membersRef = useRef(members);
  const homeRef = useRef(home);
  const routeRef = useRef(route);
  useEffect(() => {
    membersRef.current = members;
    homeRef.current = home;
    routeRef.current = route;
  }, [members, home, route]);

  // Primitive dependencies, so the effect re-runs only when something visible
  // actually changes.
  const dots = toDots(members);
  const signature =
    dots
      .map((d) => `${d.userId}:${d.position.latitude},${d.position.longitude}`)
      .join("|") + (home ? `|home:${home.latitude},${home.longitude}` : "");

  // The map moves by itself only when this changes: a different set of people,
  // or a tap on recentre. A new position moves the dot and leaves the map where
  // you put it.
  const fitKey = `${dots.map((d) => d.userId).join("|")}#${recentreCount}`;

  useEffect(() => {
    let cancelled = false;

    async function draw() {
      const L = (await import("leaflet")).default;
      if (cancelled || !containerRef.current) return;

      if (!mapRef.current) {
        mapRef.current = L.map(containerRef.current, {
          // Pinching zooms; buttons would only crowd a phone screen.
          zoomControl: false,
          attributionControl: false,
        });
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
        }).addTo(mapRef.current);
        fittedRef.current = null;
      }
      const map = mapRef.current;

      for (const marker of markersRef.current) marker.remove();
      markersRef.current = [];

      const homePoint = homeRef.current;
      if (homePoint) {
        // A house, drawn in CSS like the member dots so there are no assets to lose.
        const marker = L.marker(toLatLng(homePoint), {
          icon: L.divIcon({
            className: "",
            html: `<span style="display:flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:6px;background:#f59e0b;color:#fff;font-size:13px;line-height:1;box-shadow:0 0 0 3px rgba(255,255,255,0.9),0 1px 3px rgba(0,0,0,0.4)" aria-hidden="true">&#8962;</span>`,
            iconSize: [22, 22],
            iconAnchor: [11, 11],
          }),
          zIndexOffset: -100,
        })
          .addTo(map)
          // To the side: the names take the space above and below a dot at home.
          .bindTooltip("Home", { permanent: true, direction: "right", offset: [18, 0] });
        markersRef.current.push(marker);
      }

      const current = toDots(membersRef.current);
      // The name goes on the side away from the other person, so when the map is
      // zoomed out it covers neither the other name nor the other dot.
      const northernmost = current.reduce<Dot | null>(
        (best, dot) => (best && best.position.latitude >= dot.position.latitude ? best : dot),
        null,
      );
      current.forEach((dot) => {
        const above = dot === northernmost;
        const marker = L.marker(toLatLng(dot.position), {
          icon: L.divIcon({
            className: "", // Suppress Leaflet's default divIcon chrome.
            html: `<span style="display:block;width:14px;height:14px;border-radius:9999px;background:${dot.colour};box-shadow:0 0 0 3px rgba(255,255,255,0.9),0 1px 3px rgba(0,0,0,0.4)"></span>`,
            iconSize: [14, 14],
            iconAnchor: [7 - nudgeFor(dot, current), 7],
          }),
        })
          .addTo(map)
          .bindTooltip(dot.name, {
            permanent: true,
            direction: above ? "top" : "bottom",
            offset: [nudgeFor(dot, current), above ? -8 : 8],
          });
        markersRef.current.push(marker);
      });

      // Leaflet keeps lines on a layer below the markers, so the dots stay on top.
      lineRef.current?.remove();
      lineRef.current = null;
      if (route) {
        // Dotted for walking, so the difference does not rely on colour. The
        // white edge keeps the line clear of the roads drawn on the map.
        const dashArray = route.mode === "walking" ? "1 11" : undefined;
        lineRef.current = L.layerGroup([
          L.polyline(route.points, { color: "#fff", weight: 10, dashArray, interactive: false }),
          L.polyline(route.points, { color: "#1d4ed8", weight: 6, dashArray, interactive: false }),
        ]).addTo(map);
      }

      if (fittedRef.current === fitKey) return;
      fittedRef.current = fitKey;

      fitAll(map, current, homePoint, route, cardRef.current?.offsetHeight ?? 0);
    }

    void draw();
    return () => {
      cancelled = true;
    };
  }, [signature, fitKey, cardRef, route]);

  // The card changes height with the route: loading, an answer, a failure. If it
  // grows over a dot that was in view, fit everyone into what is left.
  const cardHeightRef = useRef(0);
  useEffect(() => {
    const card = cardRef.current;
    if (!card || !keepDotsClear) return;
    const observer = new ResizeObserver(() => {
      const before = cardHeightRef.current;
      const height = card.offsetHeight;
      cardHeightRef.current = height;
      const map = mapRef.current;
      if (!map || !before || height <= before) return;

      const bottom = map.getSize().y;
      const current = toDots(membersRef.current);
      const covered = current.some((dot) => {
        const { y } = map.latLngToContainerPoint(toLatLng(dot.position));
        return y <= bottom - before && y > bottom - height - DOT_CLEARANCE_PX;
      });
      if (covered) fitAll(map, current, homeRef.current, routeRef.current, height);
    });
    observer.observe(card);
    return () => observer.disconnect();
  }, [cardRef, keepDotsClear]);

  // Tear the map down only on unmount; the effect above reuses it otherwise.
  useEffect(
    () => () => {
      mapRef.current?.remove();
      mapRef.current = null;
    },
    [],
  );

  return (
    <>
      {/*
        Hidden from assistive technology on purpose: a pane of tiles conveys
        nothing without sight, and the card carries the same information as
        text. Labelling this as an image would promise a description that a tile
        grid cannot give. Isolated so Leaflet's layers stay under the card.
      */}
      <div
        ref={containerRef}
        aria-hidden="true"
        className={`absolute inset-0 isolate bg-black/5 ${DARK_MAP}`}
      />
      <p className="absolute left-0 top-[env(safe-area-inset-top)] z-10 rounded-br-md bg-white/80 px-2 py-1 text-xs text-zinc-700 dark:bg-zinc-900/80 dark:text-zinc-300">
        ©{" "}
        <a
          href="https://www.openstreetmap.org/copyright"
          className="underline"
          target="_blank"
          rel="noreferrer"
        >
          OpenStreetMap
        </a>{" "}
        contributors
      </p>
    </>
  );
}
