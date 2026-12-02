const { test } = require("node:test");
const assert = require("node:assert/strict");
const { join } = require("node:path");
const build = process.env.ONBOARDING_TEST_BUILD;
if (!build) throw new Error("Use: node scripts/test-onboarding.mjs");
const {
  PREFERENCES_STORAGE_KEY,
  defaultPreferences,
  parsePreferences,
  interestsChanged,
} = require(join(build, "models/user-preferences.model.js"));
const { readPreferences, writePreferences } = require(
  join(build, "utils/preferences-storage.js"),
);
const { buildPlanRequest, validPlanDate, validPlanTimeWindow, validPlanBudget } = require(join(build, "utils/planner-request.js"));
const { toBackendRequest, mapStartLocation } = require(join(build, "utils/plan-request.adapter.js"));
const { mockPlan } = require(join(build, "services/mock-plan.js"));
const { words } = require(join(build, "i18n/translations.js"));

function input(overrides = {}) {
  return {
    query: "Zaspa",
    coordinates: "54.39, 18.60",
    date: "2026-12-01",
    start: "12:00",
    end: "20:00",
    budget: "50",
    accessibilityNeeds: {
      avoid_stairs: false,
      avoid_transfers: false,
      stroller_friendly: false,
      induction_loop: false,
    },
    indoorOnly: false,
    carAvailable: false, hasTransitPass: false, hasBikeOrScooter: false, allowUnknownPrices: false,
    ...overrides,
  };
}
function storage(initial = null) {
  const values = new Map(
    initial === null ? [] : [[PREFERENCES_STORAGE_KEY, initial]],
  );
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}
function json(change) {
  return JSON.stringify({ ...defaultPreferences(), ...change });
}

test("new users have no inferred interests or accessibility needs", () => {
  assert.deepEqual(defaultPreferences(), {
    version: 1,
    language: "pl",
    interests: [],
    appearance: {
      textSize: "standard",
      highContrast: false,
      simpleLayout: false,
    },
  });
});
test("default preference objects do not share mutable arrays", () => {
  const a = defaultPreferences();
  a.interests.push("sport");
  assert.deepEqual(defaultPreferences().interests, []);
});
test("valid preferences round-trip exactly", () => {
  const value = {
    ...defaultPreferences(),
    language: "ua",
    interests: ["sport", "muzyka"],
  };
  assert.deepEqual(parsePreferences(JSON.stringify(value)), value);
});
for (const raw of [null, "", "{broken", "null", "[]", "true", "42"]) {
  test(`invalid or missing storage resets onboarding safely: ${String(raw)}`, () => {
    assert.equal(parsePreferences(raw), null);
  });
}
test("unsupported schema version is rejected", () => {
  assert.equal(parsePreferences(json({ version: 2 })), null);
});
test("unknown language is rejected", () => {
  assert.equal(parsePreferences(json({ language: "xx" })), null);
});
test("unknown interest is rejected", () => {
  assert.equal(parsePreferences(json({ interests: ["unknown"] })), null);
});
test("non-array interests are rejected", () => {
  assert.equal(parsePreferences(json({ interests: "sport" })), null);
});
test("duplicate interests are normalized", () => {
  assert.deepEqual(
    parsePreferences(json({ interests: ["sport", "sport"] })).interests,
    ["sport"],
  );
});
test("null appearance is rejected", () => {
  assert.equal(parsePreferences(json({ appearance: null })), null);
});
test("unknown font size is rejected", () => {
  assert.equal(
    parsePreferences(
      json({
        appearance: {
          textSize: "tiny",
          highContrast: false,
          simpleLayout: false,
        },
      }),
    ),
    null,
  );
});
test("truthy strings cannot replace booleans", () => {
  assert.equal(
    parsePreferences(
      json({
        appearance: {
          textSize: "large",
          highContrast: "false",
          simpleLayout: false,
        },
      }),
    ),
    null,
  );
});
test("unexpected fields are not copied from storage", () => {
  const parsed = parsePreferences(
    json({ email: "should-not-be-saved", admin: true }),
  );
  assert.equal("email" in parsed, false);
  assert.equal("admin" in parsed, false);
});
test("legacy single-column preference is disabled without losing other settings", () => {
  const old = { ...defaultPreferences(), language: "en", interests: ["sport"],
    appearance: { textSize: "large", highContrast: true, simpleLayout: true } };
  assert.deepEqual(parsePreferences(JSON.stringify(old)), {
    ...old, appearance: { ...old.appearance, simpleLayout: false },
  });
});
test("legacy extra-large text migrates to large without losing preferences", () => {
  const old = { ...defaultPreferences(), language: "ua", interests: ["muzyka"],
    appearance: { textSize: "extra-large", highContrast: true, simpleLayout: true } };
  assert.deepEqual(parsePreferences(JSON.stringify(old)), {
    ...old, appearance: { textSize: "large", highContrast: true, simpleLayout: false },
  });
});
test("only standard and large text labels remain", () => {
  assert.equal(words.textStandard[0], "Standardowy (100%)");
  assert.equal(words.textLarge[0], "Duży (125%)");
  assert.equal("textExtraLarge" in words, false);
});
test("all activities label is explicit in every supported language", () => {
  assert.deepEqual(words.allInterests, ["Wszystkie aktywności", "All activities", "Усі активності"]);
});
test("appearance-only edits do not invalidate a plan", () => {
  const previous = { ...defaultPreferences(), interests: ["sport"] };
  assert.equal(
    interestsChanged(previous, {
      ...previous,
      appearance: { textSize: "large", highContrast: true, simpleLayout: false },
    }),
    false,
  );
});
test("interest order does not invalidate a plan", () => {
  const previous = { ...defaultPreferences(), interests: ["muzyka", "sport"] };
  assert.equal(
    interestsChanged(previous, { ...previous, interests: ["sport", "muzyka"] }),
    false,
  );
});
test("adding or removing interests invalidates a plan", () => {
  const previous = { ...defaultPreferences(), interests: ["sport"] };
  assert.equal(
    interestsChanged(previous, { ...previous, interests: ["muzyka"] }),
    true,
  );
  assert.equal(
    interestsChanged(previous, { ...previous, interests: [] }),
    true,
  );
});
test("first completion has no previous plan to invalidate", () => {
  assert.equal(interestsChanged(null, defaultPreferences()), false);
});
test("absent storage does not crash", () => {
  assert.deepEqual(readPreferences(null), {
    preferences: null,
    readable: false,
  });
  assert.equal(writePreferences(null, defaultPreferences()), false);
});
test("blocked storage reads are handled", () => {
  assert.deepEqual(
    readPreferences({
      getItem() {
        throw new Error("SecurityError");
      },
    }),
    {
      preferences: null,
      readable: false,
    },
  );
});
test("quota errors when saving are handled", () => {
  assert.equal(
    writePreferences(
      {
        setItem() {
          throw new Error("QuotaExceededError");
        },
      },
      defaultPreferences(),
    ),
    false,
  );
});
test("save and reload preserve the profile", () => {
  const memory = storage();
  const value = {
    ...defaultPreferences(),
    language: "en",
    interests: ["muzyka"],
  };
  assert.equal(writePreferences(memory, value), true);
  assert.deepEqual(readPreferences(memory), {
    preferences: value,
    readable: true,
  });
});
test("malformed stored JSON returns no profile", () => {
  assert.deepEqual(readPreferences(storage("{bad")), {
    preferences: null,
    readable: true,
  });
});
test("planner uses persisted interest IDs and language", () => {
  const value = {
    ...defaultPreferences(),
    language: "en",
    interests: ["muzyka", "sport"],
  };
  const request = buildPlanRequest(input(), value);
  assert.deepEqual(request.user_context.tags, ["muzyka", "sport"]);
  assert.equal(request.user_context.language, "en");
  request.user_context.tags.push("warsztaty");
  assert.deepEqual(value.interests, ["muzyka", "sport"]);
});
test("an empty interest selection means no filtering", () => {
  assert.deepEqual(
    buildPlanRequest(input(), defaultPreferences()).user_context.tags,
    [],
  );
});
test("visual preferences are never added to the API contract", () => {
  const request = buildPlanRequest(input(), defaultPreferences());
  assert.deepEqual(Object.keys(request.user_context).sort(), [
    "accessibility_needs",
    "budget_pln",
    "car_available",
    "date",
    "has_bike_or_scooter",
    "has_transit_pass",
    "indoor_only",
    "language",
    "scooter/bike available",
    "start_location",
    "tags",
    "time_window",
    "transport_preferences",
  ]);
});
test("larger high-contrast appearance does not infer a mobility need", () => {
  const value = {
    ...defaultPreferences(),
    appearance: { textSize: "large", highContrast: true, simpleLayout: false },
  };
  assert.deepEqual(
    buildPlanRequest(input(), value).user_context.accessibility_needs,
    input().accessibilityNeeds,
  );
});
test("unknown start location is rejected instead of requesting an impossible route", () => {
  assert.equal(buildPlanRequest(input({ query: "Oliwa", coordinates: "" }), defaultPreferences()), null);
});
test("named places never inherit example coordinates", () => {
  assert.equal(buildPlanRequest(input({coordinates:""}), defaultPreferences()), null);
  assert.deepEqual(buildPlanRequest(input({query:"Oliwa",coordinates:"54.41, 18.56"}), defaultPreferences()).user_context.start_location, { query: "Oliwa", lat: 54.41, lng: 18.56 });
});
test("explicit coordinates are parsed", () => {
  assert.deepEqual(buildPlanRequest(input({query: "54.35, 18.65",coordinates:""}), defaultPreferences()).user_context.start_location, {query: "54.35, 18.65", lat: 54.35, lng: 18.65});
  assert.equal(buildPlanRequest(input({query: "99, 18.65",coordinates:""}), defaultPreferences()), null);
});
test("transport contract uses actual server modes and README bike flag", () => {
  const c = buildPlanRequest(input({carAvailable:true, hasBikeOrScooter:true}), defaultPreferences()).user_context;
  assert.deepEqual(c.transport_preferences, { modes: ["walk", "transit", "car"], car_available:true });
  assert.equal(c["scooter/bike available"], true);
});
test("walking only does not request transit or car", () => {
  const c = buildPlanRequest(input({walkOnly:true, carAvailable:true}), defaultPreferences()).user_context;
  assert.deepEqual(c.transport_preferences, { modes:["walk"], car_available:false });
  assert.equal(c.car_available,false);
});
test("all categories is an explicit per-plan choice", () => {
  const p = {...defaultPreferences(), interests:["film","sport"]};
  assert.deepEqual(buildPlanRequest(input({allInterests:true}), p).user_context.tags, []);
  assert.deepEqual(p.interests,["film","sport"]);
});
test("unknown transport costs require opt-in and positive budget", () => {
  assert.deepEqual(buildPlanRequest(input({allowUnknownPrices:true}), defaultPreferences()).planner_options, {allow_unknown_event_prices:false,allow_unknown_transport_prices:true});
  assert.equal(buildPlanRequest(input({allowUnknownPrices:true,budget:"0"}), defaultPreferences()).planner_options, undefined);
});
for (const overrides of [
  { query: " " },
  { date: "2026-02-31" },
  { date: "" },
  { start: "20:00", end: "12:00" },
  { start: "12:00", end: "12:00" },
  { start: "25:00" },
  { budget: "-1" },
  { budget: "" },
  { budget: "Infinity" },
]) {
  test(`invalid day input is rejected: ${JSON.stringify(overrides)}`, () => {
    assert.equal(
      buildPlanRequest(input(overrides), defaultPreferences()),
      null,
    );
  });
}
test("fractional budgets remain valid", () => {
  assert.equal(
    buildPlanRequest(input({ budget: "12.50" }), defaultPreferences())
      .user_context.budget_pln,
    12.5,
  );
});
test("profile interests actually filter the existing mock", () => {
  const request = buildPlanRequest(input(), {
    ...defaultPreferences(),
    interests: ["sport"],
  });
  const plan = mockPlan(request);
  assert.equal(plan.summary.activities_count, 1);
  assert.equal(plan.timeline[0].category, "sport");
});
test("zero budget still excludes unknown prices after onboarding", () => {
  const request = buildPlanRequest(
    input({ budget: "0" }),
    defaultPreferences(),
  );
  const plan = mockPlan(request);
  assert.equal(plan.summary.has_unknown_prices, false);
  assert.ok(
    plan.timeline
      .filter((step) => step.type === "activity")
      .every((step) => step.cost.amount_pln === 0),
  );
});
test("indoor filter survives onboarding request construction", () => {
  assert.equal(
    buildPlanRequest(input({ indoorOnly: true }), defaultPreferences())
      .user_context.indoor_only,
    true,
  );
});
test("all translation keys contain PL, EN and UA text", () => {
  for (const [key, values] of Object.entries(words)) {
    assert.equal(values.length, 3, key);
    assert.ok(
      values.every(
        (value) => typeof value === "string" && value.trim().length > 0,
      ),
      key,
    );
  }
  assert.equal("title" in words, false);
});

test("wire contract preserves dynamic input and exact README flag", () => {
  const p = {...defaultPreferences(), language:"ua", interests:["film","konferencja"]};
  const request = buildPlanRequest(input({query:"Oliwa",coordinates:"54.41, 18.56",date:"2026-12-05",start:"09:00",end:"17:45",budget:"123.45",carAvailable:true,hasBikeOrScooter:true,hasTransitPass:true,indoorOnly:true}),p);
  const wire = toBackendRequest(request);
  assert.deepEqual(wire, {user_context:{language:"ua",start_location:{query:"Oliwa",lat:54.41,lng:18.56},date:"2026-12-05",time_window:{start:"09:00",end:"17:45"},budget_pln:123.45,tags:["film","konferencja"],accessibility_needs:input().accessibilityNeeds,indoor_only:true,car_available:true,"scooter/bike available":true,transport_preferences:{modes:["walk","transit","car"],car_available:true}}});
  assert.equal(request.user_context.has_transit_pass,true);
});
test("wire preserves zero budget and false flags without injecting example values", () => {
  const wire = toBackendRequest(buildPlanRequest(input({budget:"0",walkOnly:true,allowUnknownPrices:true}),defaultPreferences()));
  assert.equal(wire.user_context.budget_pln,0);
  assert.equal(wire.user_context.car_available,false);
  assert.equal(wire.user_context['scooter/bike available'],false);
  assert.deepEqual(wire.user_context.tags,[]);
  assert.deepEqual(wire.user_context.transport_preferences.modes,["walk"]);
  assert.equal(wire.planner_options,undefined);
});
test("unknown transport prices are opt-in only, not unknown event costs", () => {
  const wire = toBackendRequest(buildPlanRequest(input({allowUnknownPrices:true}),defaultPreferences()));
  assert.deepEqual(wire.planner_options,{allow_unknown_transport_prices:true});
});
test("invalid explicit coordinates do not fall back to guessed values", () => {
  assert.equal(buildPlanRequest(input({coordinates:"91, 18"}),defaultPreferences()),null);
  assert.equal(buildPlanRequest(input({coordinates:"54.4"}),defaultPreferences()),null);
});


test("map selection creates a coordinate label and numeric API coordinates", () => {
  const origin = mapStartLocation(54.37123456, 18.62543219);
  assert.deepEqual(origin, {query: "54.371235, 18.625432", lat: 54.371235, lng: 18.625432});
  const request = buildPlanRequest(input({origin, query: undefined, coordinates: undefined}), defaultPreferences());
  assert.deepEqual(toBackendRequest(request).user_context.start_location, origin);
});
test("the selected point wins over any stale text or example name", () => {
  const origin = mapStartLocation(54.415, 18.57);
  const request = buildPlanRequest(input({origin, query: "Zaspa", coordinates: "54.39, 18.60"}), defaultPreferences());
  assert.deepEqual(toBackendRequest(request).user_context.start_location, origin);
});
test("map coordinates reject nulls, strings, non-finite and out-of-range values", () => {
  for (const [lat, lng] of [[null, 18], [54, null], ["54", 18], [NaN, 18], [54, Infinity], [91, 18], [54, 181]]) {
    assert.equal(mapStartLocation(lat, lng), null);
  }
  assert.deepEqual(mapStartLocation(0, 0), {query: "0, 0", lat: 0, lng: 0});
});
test("map input with invalid coordinates never falls back to typed coordinates", () => {
  assert.equal(buildPlanRequest(input({origin: {query: "Zaspa",lat: null,lng: null}}), defaultPreferences()), null);
});
test("request without any origin cannot generate a plan", () => {
  assert.equal(buildPlanRequest(input({query: undefined,coordinates: undefined}), defaultPreferences()), null);
});

const { parseDistricts, findDistrict } = require(join(build, 'utils/district-lookup.js'));
const square = (x,y,w) => [[x,y],[x+w,y],[x+w,y+w],[x,y+w],[x,y]];
const districtFixture = {type:'FeatureCollection',features:[
  {properties:{DZIELNICY:'Test A'}, geometry:{type:'Polygon',coordinates:[square(18,54,1),square(18.2,54.2,0.2)]}},
  {properties:{DZIELNICY:'Test B'}, geometry:{type:'MultiPolygon',coordinates:[[square(19,54,1)],[square(20,54,0.5)]]}}
]};
test('district lookup uses longitude/latitude and preserves polygon holes', () => {
  const districts = parseDistricts(districtFixture);
  assert.equal(findDistrict(districts,54.1,18.1),'Test A');
  assert.equal(findDistrict(districts,54.3,18.3),null);
  assert.equal(findDistrict(districts,54.1,20.1),'Test B');
  assert.equal(findDistrict(districts,54.5,19),null);
  assert.equal(findDistrict(districts,50,18),null);
});
test('district service errors are not interpreted as valid data', () => {
  assert.throws(() => parseDistricts({error:{code:500}}));
  assert.throws(() => parseDistricts({type:'FeatureCollection',features:[],exceededTransferLimit:true}));
});
test('verified district survives map request and backend serialization', () => {
  const origin = mapStartLocation(54.37123456,18.62543219,'Wrzeszcz Dolny');
  const request = buildPlanRequest(input({origin,query:undefined,coordinates:undefined}), defaultPreferences());
  assert.deepEqual(toBackendRequest(request).user_context.start_location,{query:'Wrzeszcz Dolny',lat:54.371235,lng:18.625432});
});


test("wizard validates date before continuing", () => {
  assert.equal(validPlanDate("2026-12-02"), true);
  assert.equal(validPlanDate("2026-02-29"), false);
  assert.equal(validPlanDate(""), false);
});
test("wizard validates increasing time window", () => {
  assert.equal(validPlanTimeWindow("12:00", "20:00"), true);
  assert.equal(validPlanTimeWindow("20:00", "12:00"), false);
  assert.equal(validPlanTimeWindow("12:00", "12:00"), false);
  assert.equal(validPlanTimeWindow("24:00", "23:59"), false);
});
test("wizard accepts zero and cents but rejects invalid budgets", () => {
  for (const value of ["0", "25.50", "0.01"]) assert.equal(validPlanBudget(value), true);
  for (const value of ["", "-1", "12.345", "Infinity", "abc"]) assert.equal(validPlanBudget(value), false);
});
