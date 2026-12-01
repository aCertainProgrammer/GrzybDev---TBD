import {
  ActivityStep,
  PlanRequest,
  PlanResponse,
  TimelineStep,
} from "../models/plan.model";
const first: ActivityStep = {
  id: "step_1",
  type: "activity",
  start_time: "12:30",
  start_date_time: "01.12.2026 12:30",
  end_date_time: "01.12.2026 14:00",
  end_time: "14:00",
  title: "Zajęcia ruchowe dla mieszkańców",
  category: "sport",
  description: "Otwarte zajęcia rozciągające w sali gimnastycznej.",
  location: {
    name: "Klub Sąsiedzki na Zaspie",
    address: "ul. Pilotów 15, Gdańsk",
    district: "Zaspa",
    lat: 54.3935,
    lng: 18.601,
    distance_from_start_km: 0.4,
  },
  cost: { amount_pln: 0, display: "Bezpłatne" },
  is_indoor: true,
  accessibility: {
    step_free_access: true,
    elevator: null,
    accessible_toilet: true,
    induction_loop: null,
  },
  source: {
    name: "Gdański Archipelag Kultury",
    url: "https://gak.gda.pl/wydarzenia/przyklad-1",
  },
  plan_b: {
    title: "Wystawa stała w bibliotece",
    reason: "Zajęcia pod dachem w pobliżu w razie odwołania",
    location_name: "Filia Biblioteczna Zaspa",
    cost_display: "Bezpłatne",
    source_url: "https://wbpg.org.pl/wydarzenia/przyklad-b",
  },
};
const second: ActivityStep = {
  id: "step_4",
  type: "activity",
  start_time: "15:30",
  start_date_time: "01.12.2026 15:30",
  end_date_time: "01.12.2026 17:30",
  end_time: "17:30",
  title: "Kameralny koncert akustyczny",
  category: "muzyka",
  description: "Występ lokalnych zespołów w sali koncertowej.",
  location: {
    name: "Nadbałtyckie Centrum Kultury",
    address: "ul. Korzenna 33/35, Gdańsk",
    district: "Śródmieście",
    lat: 54.3541,
    lng: 18.6512,
    distance_from_start_km: 6.2,
  },
  cost: { amount_pln: null, display: "brak danych" },
  is_indoor: true,
  accessibility: {
    step_free_access: true,
    elevator: true,
    accessible_toilet: true,
    induction_loop: false,
  },
  source: {
    name: "Nadbałtyckie Centrum Kultury",
    url: "https://nck.org.pl/wydarzenia/przyklad-2",
  },
  plan_b: null,
};
const minutes = (s: string) =>
  Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
export function mockPlan(request: PlanRequest, nearby = false): PlanResponse {
  const c = request.user_context;
  const n = c.accessibility_needs;
  const activities = structuredClone([first, second]).filter(
    (a) =>
      a.start_time >= c.time_window.start &&
      a.end_time <= c.time_window.end &&
      (!c.tags.length || c.tags.includes(a.category ?? "")) &&
      (!c.indoor_only || a.is_indoor === true) &&
      (!n.avoid_stairs || a.accessibility.step_free_access === true) &&
      (!n.induction_loop || a.accessibility.induction_loop === true) &&
      !n.stroller_friendly &&
      (!nearby || a.id === "step_1") &&
      (a.cost.amount_pln === null
        ? c.budget_pln > 0
        : a.cost.amount_pln <= c.budget_pln),
  );
  if (c.start_location.query.trim().toLowerCase() !== "zaspa")
    for (const a of activities) a.location.distance_from_start_km = null;
  const timeline: TimelineStep[] =
    activities.length === 2
      ? [
          activities[0],
          {
            id: "step_2",
            type: "transit",
            start_time: "14:00",
            start_date_time: "01.12.2026 14:00",
            end_date_time: "01.12.2026 14:25",
            end_time: "14:25",
            mode: "tram",
            line: "8",
            from_stop: "Zaspa",
            to_stop: "Brama Wyżynna",
            transfers: 0,
            duration_minutes: 25,
          },
          {
            id: "step_3",
            type: "break",
            start_time: "14:25",
            start_date_time: "01.12.2026 14:25",
            end_date_time: "01.12.2026 15:30",
            end_time: "15:30",
            note: "Przerwa na obiad i odpoczynek w okolicy Śródmieścia",
          },
          activities[1],
        ]
      : activities;
  // Legacy test fixture only, never wired into ApiService.
  const [year, month, day] = c.date.split("-");
  for (const step of timeline) {
    step.start_date_time = `${day}.${month}.${year} ${step.start_time}`;
    step.end_date_time = `${day}.${month}.${year} ${step.end_time}`;
  }
  return {
    hash: "pln_9f8a2b1c",
    weather: {
      condition: "rain",
      temperature_c: 4,
      description: "Przelotne opady deszczu",
      indoor_recommended: true,
    },
    summary: {
      estimated_cost_pln: activities.reduce(
        (sum, a) => sum + (a.cost.amount_pln ?? 0),
        0,
      ),
      has_unknown_prices: activities.some((a) => a.cost.amount_pln === null),
      activities_count: activities.length,
      total_duration_minutes: timeline.length
        ? minutes(timeline[timeline.length - 1].end_time) -
          minutes(timeline[0].start_time)
        : 0,
    },
    timeline,
  };
}
