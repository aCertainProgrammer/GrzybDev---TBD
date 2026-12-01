const { test } = require("node:test");
const assert = require("node:assert/strict");
const { join } = require("node:path");
const build = process.env.ONBOARDING_TEST_BUILD;
if (!build) throw new Error("Use: node scripts/test-onboarding.mjs");
const {
  PREFERENCES_STORAGE_KEY,
  defaultPreferences,
  appearancePreset,
  parsePreferences,
  interestsChanged,
} = require(join(build, "models/user-preferences.model.js"));
const { readPreferences, writePreferences } = require(
  join(build, "utils/preferences-storage.js"),
);
const { buildPlanRequest } = require(join(build, "utils/planner-request.js"));
const { mockPlan } = require(join(build, "services/mock-plan.js"));
const { words } = require(join(build, "i18n/translations.js"));

function input(overrides = {}) {
  return {
    query: "Zaspa",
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
test("simple preset increases readability and enables a single column", () => {
  assert.deepEqual(appearancePreset("simple"), {
    textSize: "large",
    highContrast: true,
    simpleLayout: true,
  });
});
test("appearance-only edits do not invalidate a plan", () => {
  const previous = { ...defaultPreferences(), interests: ["sport"] };
  assert.equal(
    interestsChanged(previous, {
      ...previous,
      appearance: appearancePreset("simple"),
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
    "date",
    "indoor_only",
    "language",
    "start_location",
    "tags",
    "time_window",
  ]);
});
test("simple appearance does not infer a mobility need", () => {
  const value = {
    ...defaultPreferences(),
    appearance: appearancePreset("simple"),
  };
  assert.deepEqual(
    buildPlanRequest(input(), value).user_context.accessibility_needs,
    input().accessibilityNeeds,
  );
});
test("unknown start coordinates remain null", () => {
  assert.deepEqual(
    buildPlanRequest(input({ query: "Oliwa" }), defaultPreferences())
      .user_context.start_location,
    {
      query: "Oliwa",
      lat: null,
      lng: null,
    },
  );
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
