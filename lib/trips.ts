import { sql, spatial } from "./database";
export async function trips(q: any, x: any, uid: number) {
  const { day, car, area_id: area, clinic_id: clinic } = x;
  if (x.action === "plans")
    return {
      plans: await q("select * from trip_plan where car=$1 order by id desc", [
        car,
      ]),
      legs: await q(spatial("car_trip_route"), [car]),
    };
  const candidates = await q(sql("pickups"), [
    day,
    x.action === "groups" ? null : area || null,
    x.action === "groups" ? null : clinic || null,
  ]);
  if (x.action === "groups") return { pickups: candidates };
  const [start] = await q(
    "select st_x(current_location) lon,st_y(current_location) lat from patrol_car where patrol_car_id=$1 and is_available",
    [car],
  );
  const stops: any[] = Array.from(
    new Map(candidates.reverse().map((p: any) => [p.patient_id, p])).values(),
  );
  if (
    !start ||
    !stops.length ||
    stops.length > 12 ||
    stops.length > Number(x.seats) ||
    !area ||
    !clinic
  )
    throw Error(
      "Choose an available car, a nonempty area/clinic group and enough seats (maximum 12 pickups).",
    );
  const points = [
    start,
    ...stops,
    { lon: stops[0].clinic_lon, lat: stops[0].clinic_lat },
  ];
  if (
    points.some((p) => p.lon == null || p.lat == null) ||
    !(+x.speed > 0 && +x.speed <= 130)
  )
    throw Error("Check coordinates and speed.");
  const departure = day + " " + x.departure;
  const edges = await q(sql("trip"), [
    JSON.stringify(points),
    departure,
    x.speed,
  ]);
  const end = points.length - 1;
  const edge = (a: number, b: number) =>
    edges.find((e: any) => e.src === a && e.dst === b);
  let order: number[];
  if (stops.length <= 7)
    order = (await q(sql("route"), [JSON.stringify(edges), end]))[0]?.visited;
  else {
    const memo = new Map<string, any>();
    function best(a: number, mask: number): any {
      const key = a + "-" + mask;
      if (memo.has(key)) return memo.get(key);
      if (!mask) return { cost: edge(a, end).seconds ?? Infinity, path: [end] };
      let result: any = { cost: Infinity };
      for (let i = 1; i < end; i++)
        if (mask & (1 << i)) {
          const seconds = edge(a, i).seconds;
          if (seconds == null) continue;
          const sub = best(i, mask ^ (1 << i));
          if (seconds + sub.cost < result.cost)
            result = { cost: seconds + sub.cost, path: [i, ...sub.path] };
        }
      memo.set(key, result);
      return result;
    }
    const result = best(0, (1 << end) - 2);
    order = result.path && [0, ...result.path];
  }
  if (!order) throw Error("No open route through these stops.");
  let elapsed = 0;
  const legs = order.slice(1).map((b, i) => {
    const e = edge(order[i], b);
    elapsed += e.seconds;
    return {
      visit_order: i + 1,
      destination: b === end ? "Clinic " + clinic : points[b].full_name,
      patient_id: points[b].patient_id,
      metres: e.metres,
      seconds: e.seconds,
      incidents: e.incidents,
      path: e.path,
      arrival: new Date(
        Date.parse(departure.replace(" ", "T") + "Z") + elapsed * 1000,
      )
        .toISOString()
        .slice(0, 19),
    };
  });
  const late =
    legs.at(-1)!.arrival.replace("T", " ") >
    stops.map((p) => p.scheduled_start).sort()[0];
  if (x.action === "savePlan") {
    if (late)
      throw Error(
        "Arrival after first appointment. Choose an earlier departure.",
      );
    await q(
      "insert into trip_plan(car,day,clinic,area,legs,created_by) values($1,$2,$3,$4,$5,$6)",
      [car, day, clinic, area, JSON.stringify(legs), uid],
    );
    for (const l of legs.slice(0, -1))
      await q(
        "insert into route(patrol_car_id,patient_id,path,distance,travel_time,calculated_at,visit_order) values($1,$2,ST_GeomFromText($3,4326),$4,make_interval(secs=>$5),localtimestamp,$6)",
        [car, l.patient_id, l.path, l.metres, l.seconds, l.visit_order],
      );
  }
  return {
    summary: [
      {
        metres: legs.reduce((s, l) => s + l.metres, 0),
        minutes: Math.ceil(elapsed / 60),
        arrival: late ? "Late" : "On time",
        saved: x.action === "savePlan",
      },
    ],
    legs,
    pickups: candidates,
  };
}
