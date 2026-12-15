export async function dispatch(q: any, x: any) {
  const { action: a, car, day } = x;
  if (a === "traffic" || a === "incident") {
    if (a === "incident")
      await q(
        `insert into traffic_condition(condition_type,road_section,travel_time,start_time,end_time) values($1,ST_GeomFromText($2,4326),make_interval(mins=>$3),$4,$5)`,
        [
          x.condition_type,
          x.road_section,
          x.condition_type === "roadblock" ? null : x.minutes,
          x.from_time,
          x.to_time || null,
        ],
      );
    return {
      traffic: await q(
        "select condition_id,condition_type,ST_AsText(road_section) road_section,travel_time,start_time,end_time from traffic_condition order by condition_id desc",
      ),
    };
  }
  if (a === "vehicle")
    await q(
      "update patrol_car set is_available=$2,current_location=coalesce(ST_SetSRID(ST_MakePoint($3,$4),4326),current_location) where patrol_car_id=$1",
      [car, x.available, x.lon || null, x.lat || null],
    );
  else if (a === "crew")
    await q(
      "update crew_member set is_available=$3 where patrol_car_id=$1 and crew_member_id=$2",
      [car, x.crew_member_id, x.available],
    );
  else if (a === "equipment")
    await q(
      "insert into equipped_with(patrol_car_id,equipment_id,is_available) values($1,$2,$3) on conflict(patrol_car_id,equipment_id) do update set is_available=excluded.is_available",
      [car, x.equipment_id, x.available],
    );
  else if (a === "hours" || a === "coverage") {
    if (![1, 4, 8, 12].includes(+x.weeks))
      throw Error("Choose a valid number of weeks.");
    for (let i = 0; i < +x.weeks; i++) {
      if (a === "hours")
        await q(
          "insert into operating_schedule values($1,$2::date+$4::int,$3) on conflict(patrol_car_id,operation_day) do update set hours_available=excluded.hours_available",
          [car, day, x.hours, i * 7],
        );
      else
        await q(
          "insert into covers values($1,$2::date+$6::int,$3,$4,$5) on conflict(patrol_car_id,operation_day,area_id) do update set start_hour=excluded.start_hour,end_hour=excluded.end_hour",
          [car, day, x.area_id, x.start, x.end, i * 7],
        );
    }
  } else if (a !== "fleet") throw Error("Unknown operation.");
  return {
    vehicle: await q(
      "select patrol_car_id,is_available,st_x(current_location) lon,st_y(current_location) lat from patrol_car where patrol_car_id=$1",
      [car],
    ),
    crew: await q("select * from crew_member where patrol_car_id=$1", [car]),
    equipment: await q(
      "select * from equipped_with join equipment using(equipment_id) where patrol_car_id=$1",
      [car],
    ),
    schedule: await q(
      "select * from operating_schedule where patrol_car_id=$1 order by operation_day",
      [car],
    ),
    coverage: await q(
      "select * from covers where patrol_car_id=$1 order by operation_day",
      [car],
    ),
  };
}
