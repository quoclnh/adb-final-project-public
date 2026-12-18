"use client";
import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap, LatLngTuple } from "leaflet";

export type Coordinates = { latitude: number | null; longitude: number | null };
type Vehicle = Coordinates & { car_id: number; metres: number };
function point(p?: Coordinates): LatLngTuple | null {
  if (
    !p ||
    typeof p.latitude !== "number" ||
    typeof p.longitude !== "number" ||
    !(Math.abs(p.latitude) <= 90 && Math.abs(p.longitude) <= 180)
  )
    return null;
  return [p.latitude, p.longitude];
}
function Position({ position }: { position: LatLngTuple | null }) {
  return position ? (
    <span>
      Latitude {position[0].toFixed(6)} · Longitude {position[1].toFixed(6)}
    </span>
  ) : (
    <span>Coordinates unavailable</span>
  );
}
export function DispatchMap({
  patient,
  cars,
  selected,
  choose,
  notice,
}: {
  patient?: Coordinates;
  cars: Vehicle[];
  selected: number;
  choose: (id: number) => void;
  notice: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [map, ready] = useState<LeafletMap | null>(null);
  const [warning, warn] = useState("");
  const [all, showAll] = useState(false);
  const pickup = point(patient);
  const car = cars.find((c) => c.car_id === selected);
  const position = point(car);
  const visible = !!pickup || cars.some((c) => point(c));
  useEffect(() => {
    if (!visible || !host.current) return;
    const node = host.current;
    let disposed = false,
      instance: LeafletMap | undefined,
      observer: ResizeObserver | undefined;
    warn("");
    import("leaflet")
      .then((L) => {
        if (disposed) return;
        const m = L.map(node, {
          scrollWheelZoom: false,
          zoomControl: true,
        }).setView([0, 0], 2);
        instance = m;
        const tiles = L.tileLayer(
          "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
          {
            maxZoom: 19,
            attribution:
              '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
          },
        );
        tiles.on("tileerror", () => {
          if (!disposed)
            warn("Street tiles unavailable. Use the coordinates below.");
        });
        tiles.on("tileload", () => {
          if (!disposed) warn("");
        });
        tiles.addTo(m);
        observer = new ResizeObserver(() => m.invalidateSize({ pan: false }));
        observer.observe(node);
        ready(m);
      })
      .catch(() => {
        if (!disposed) warn("Map unavailable. Coordinates are shown below.");
      });
    return () => {
      disposed = true;
      observer?.disconnect();
      instance?.remove();
      ready(null);
    };
  }, [visible]);
  useEffect(() => {
    if (!map || !visible) return;
    let stopped = false,
      clear: undefined | (() => void);
    import("leaflet")
      .then((L) => {
        if (stopped) return;
        const layer = L.layerGroup().addTo(map);
        clear = () => layer.remove();
        const home = point(patient);
        const focus = point(cars.find((c) => c.car_id === selected));
        const pts: LatLngTuple[] = home ? [home] : [];
        if (home && focus)
          L.polyline([home, focus], {
            color: "#57429a",
            dashArray: "6 7",
            weight: 3,
            interactive: false,
          }).addTo(layer);
        if (home)
          L.circleMarker(home, {
            radius: 10,
            color: "#fff",
            fillColor: "#cf493d",
            fillOpacity: 1,
            weight: 3,
          })
            .bindTooltip("Patient pickup", {
              permanent: true,
              direction: "top",
              offset: [0, -10],
            })
            .addTo(layer);
        for (const c of cars) {
          const pos = point(c);
          if (!pos || !Number.isSafeInteger(c.car_id)) continue;
          const active = c.car_id === selected;
          if (all || !focus || active) pts.push(pos);
          const title = "Car " + c.car_id;
          const marker = L.marker(pos, {
            title,
            alt: title,
            zIndexOffset: active ? 1000 : 0,
            icon: L.divIcon({
              className: "dispatchPin" + (active ? " chosenPin" : ""),
              html: "<span>" + c.car_id + "</span>",
              iconSize: [36, 30],
              iconAnchor: [18, 15],
            }),
          });
          marker
            .bindTooltip(title + " · " + (c.metres / 1000).toFixed(2) + " km")
            .on("click", () => {
              choose(c.car_id);
              showAll(false);
            })
            .addTo(layer);
        }
        if (pts.length)
          map.fitBounds(L.latLngBounds(pts), {
            padding: [50, 55],
            maxZoom: 16,
            animate: false,
          });
      })
      .catch(() => {
        if (!stopped) warn("Map markers unavailable.");
      });
    return () => {
      stopped = true;
      clear?.();
    };
  }, [map, visible, patient, cars, selected, choose, all]);
  return (
    <section className="dispatchMap" aria-label="Pickup map">
      <div className="dispatchHeading">
        <strong>Pickup map</strong>
        <small>WGS 84 · SRID 4326</small>
        {car && cars.length > 1 && (
          <button type="button" onClick={() => showAll(!all)}>
            {all ? "Focus on selection" : "Show all cars"}
          </button>
        )}
      </div>
      {visible && (
        <div
          className="dispatchCanvas"
          ref={host}
          aria-label="Patient and available patrol cars"
        />
      )}
      {warning && <small role="status">{warning}</small>}
      <div className="dispatchLegend" aria-live="polite">
        <div>
          <strong>Patient pickup</strong>
          {notice ? <span>{notice}</span> : <Position position={pickup} />}
        </div>
        <div>
          <strong>
            {car
              ? "Car " +
                car.car_id +
                " · " +
                (car.metres / 1000).toFixed(2) +
                " km"
              : "Eligible cars"}
          </strong>
          {car ? (
            <Position position={position} />
          ) : (
            <span>
              {cars.length
                ? "Select a numbered marker or use the dropdown."
                : "No cars to display."}
            </span>
          )}
        </div>
      </div>
      {cars.some((c) => !point(c)) && (
        <small>Cars without saved coordinates are omitted from the map.</small>
      )}
      {car && position && pickup && (
        <small>Dashed line · Direct distance, not a driving route.</small>
      )}
    </section>
  );
}
