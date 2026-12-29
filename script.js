"use strict";

/* ---------- Settings ---------- */
// Same server as the page; when index.html is opened as a file, use the local uvicorn server.
const API_URL = location.protocol === "file:" ? "http://127.0.0.1:8000" : "";
const REQUEST_TIMEOUT_MS = 30000;
const MIN_LOADING_MS = 500; // keeps the loading animation from flashing on fast replies

// The first nine are the countries the model knows by name.
// The API groups every other country as "Other".
const COUNTRIES = [
  "Australia", "Canada", "France", "Germany", "India", "Mexico", "Turkey", "UK", "USA",
  "Bangladesh", "Brazil", "China", "Denmark", "Egypt", "Indonesia", "Ireland", "Italy",
  "Japan", "Malaysia", "Nepal", "Netherlands", "New Zealand", "Nigeria", "Pakistan",
  "Philippines", "Poland", "Russia", "Saudi Arabia", "Singapore", "South Africa",
  "South Korea", "Spain", "Sri Lanka", "Sweden", "Switzerland", "UAE", "Vietnam", "Other",
];
const COUNTRY_ALIASES = {
  "united states": "USA", "united states of america": "USA", "us": "USA", "u.s.": "USA",
  "u.s.a.": "USA", "america": "USA", "united kingdom": "UK", "u.k.": "UK",
  "great britain": "UK", "england": "UK", "scotland": "UK", "wales": "UK",
  "türkiye": "Turkey", "turkiye": "Turkey",
};

// One entry per field in the StudentData model.
const FIELDS = {
  age:                     { type: "int", min: 10, max: 100 },
  country:                 { type: "country", message: "Enter your country." },
  gender:                  { type: "choice", message: "Choose a gender." },
  academic_level:          { type: "choice", message: "Choose your academic level." },
  most_used_platform:      { type: "choice", message: "Choose a platform." },
  daily_unlocks:           { type: "int", min: 0 },
  purpose_of_use:          { type: "choice", message: "Choose a main reason." },
  sleep_hours_per_night:   { type: "float", min: 0, max: 24 },
  // The model takes the logarithm of study hours, so it cannot score exactly 0.
  study_hours:             { type: "float", min: 0.1, max: 24 },
  physical_activity_hours: { type: "float", min: 0, max: 24 },
  avg_daily_usage_hours:   { type: "float", min: 0, max: 24 },
  stress_level:            { type: "choice", message: "Choose a stress level." },
};
const HOUR_FIELDS = [
  "sleep_hours_per_night", "study_hours", "physical_activity_hours", "avg_daily_usage_hours",
];

/* ---------- Elements ---------- */
const $ = (selector) => document.querySelector(selector);
const form = $("#predict-form");
const submitBtn = $("#submit-btn");
const result = $("#result");
const scoreEl = $("#score");
const gaugeFill = $("#gauge-fill");
const staleNote = $("#stale");

let isLoading = false;
let animationId = 0;

/* ---------- Validation ---------- */
function normaliseCountry(text) {
  const value = text.trim();
  const key = value.toLowerCase();
  return COUNTRY_ALIASES[key]
    || COUNTRIES.find((name) => name.toLowerCase() === key)
    || value;
}

/** Returns { value } when the field is valid, or { error } when it is not. */
function readField(name) {
  const rule = FIELDS[name];
  const raw = String(new FormData(form).get(name) ?? "").trim();

  if (rule.type === "choice") return raw ? { value: raw } : { error: rule.message };
  if (rule.type === "country") {
    return raw ? { value: normaliseCountry(raw) } : { error: rule.message };
  }

  const range = rule.max === undefined
    ? `${rule.min} or more`
    : `between ${rule.min} and ${rule.max}`;
  const kind = rule.type === "int" ? "a whole number" : "a number";
  const value = Number(raw);
  const isValid = raw !== ""
    && Number.isFinite(value)
    && (rule.type !== "int" || Number.isSafeInteger(value))
    && value >= rule.min
    && (rule.max === undefined || value <= rule.max);

  if (!isValid && name === "study_hours" && raw !== "" && value === 0) {
    return { error: "The model can't score exactly 0 hours. Enter 0.1 or more." };
  }
  return isValid ? { value } : { error: `Enter ${kind}, ${range}.` };
}

function setFieldError(name, message = "") {
  const field = $(`[data-field="${name}"]`);
  field.classList.toggle("invalid", Boolean(message));
  $(`#${name}-error`).textContent = message;
  field.querySelectorAll(`[name="${name}"]`).forEach((input) => {
    if (message) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
  });
}

function focusField(name) {
  form.querySelector(`[name="${name}"]`).focus();
}

/** Returns the request body, or null when something needs fixing. */
function collectFormData() {
  const data = {};
  let firstInvalid = null;

  for (const name of Object.keys(FIELDS)) {
    const { value, error } = readField(name);
    setFieldError(name, error);
    if (error) firstInvalid ??= name;
    else data[name] = value;
  }

  if (firstInvalid) {
    focusField(firstInvalid);
    return null;
  }
  return data;
}

/* ---------- API ---------- */
class ApiError extends Error {
  constructor(title, text, fieldErrors = {}) {
    super(text);
    this.title = title;
    this.fieldErrors = fieldErrors;
  }
}

const serverFault = () => new ApiError(
  "The API could not make a prediction",
  "The server is running, but it failed while handling this request. Check the uvicorn terminal for the error.",
);

async function isApiReachable() {
  try {
    const response = await fetch(`${API_URL}/health`, { signal: AbortSignal.timeout(4000) });
    return response.ok;
  } catch {
    return false;
  }
}

/** Turns FastAPI's 422 body into one message per form field. */
function parseValidationErrors(body) {
  const errors = {};
  if (Array.isArray(body?.detail)) {
    for (const item of body.detail) {
      const name = item.loc?.at(-1);
      if (Object.hasOwn(FIELDS, name)) errors[name] = item.msg;
    }
  }
  return errors;
}

async function requestPrediction(data) {
  let response;
  let body;

  try {
    response = await fetch(`${API_URL}/predict`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    body = await response.json().catch(() => null);
  } catch (error) {
    if (error.name === "TimeoutError") {
      throw new ApiError("The API took too long", "No reply arrived within 30 seconds. Try again.");
    }
    // A FastAPI crash (500) is sent without CORS headers, so the browser reports it
    // as a network failure. Checking "/" tells a crash apart from a stopped server.
    if (await isApiReachable()) throw serverFault();
    throw new ApiError(
      "Can't reach the API",
      `Nothing answered at ${API_URL}. Start it with "uvicorn main:app --reload", then try again.`,
    );
  }

  if (response.status === 422) {
    throw new ApiError(
      "Some answers were not accepted",
      "Check the highlighted fields, then try again.",
      parseValidationErrors(body),
    );
  }
  if (response.status >= 500) throw serverFault();
  if (!response.ok) {
    throw new ApiError("The request failed", `The API replied with status ${response.status}.`);
  }

  const score = body?.predicted_mental_health_score;
  if (!Number.isFinite(score)) {
    throw new ApiError("Unexpected reply", "The API replied without a score.");
  }
  return score;
}

/* ---------- Result card ---------- */
function setGauge(score) {
  const percent = Math.min(Math.max(score * 10, 0), 100);
  gaugeFill.style.strokeDasharray = `${percent} 200`;
}

function clearScore() {
  cancelAnimationFrame(animationId);
  gaugeFill.style.strokeDasharray = "";
  scoreEl.textContent = "–";
  staleNote.hidden = true;
}

function describe(score) {
  if (score >= 7) return "towards the higher end of the scale";
  if (score >= 5) return "around the middle of the scale";
  return "towards the lower end of the scale";
}

function showScore(score) {
  const decimals = 2;
  $("#reading").textContent =
    `Your predicted score is ${score.toFixed(decimals)} out of 10, ${describe(score)}. Higher is better.`;
  result.dataset.state = "success";

  const duration = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 900;
  const start = performance.now();
  const step = (now) => {
    const progress = duration ? Math.min(Math.max((now - start) / duration, 0), 1) : 1;
    const current = score * (1 - (1 - progress) ** 3);
    scoreEl.textContent = current.toFixed(decimals);
    setGauge(current);
    if (progress < 1) animationId = requestAnimationFrame(step);
  };
  animationId = requestAnimationFrame(step);
}

function showError(error) {
  const known = error instanceof ApiError;
  $("#error-title").textContent = known ? error.title : "Something went wrong";
  $("#error-text").textContent = known ? error.message : "Try again in a moment.";
  result.dataset.state = "error";
  if (!known) console.error(error);
}

function setLoading(loading) {
  isLoading = loading;
  submitBtn.disabled = loading;
  submitBtn.textContent = loading ? "Predicting…" : "Predict my score";
  form.querySelectorAll("fieldset, [type=reset]").forEach((el) => { el.disabled = loading; });
}

/** On stacked layouts the card sits below the form, so bring it into view. */
function revealResult() {
  if (!matchMedia("(max-width: 920px)").matches) return;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  result.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
}

/* ---------- 24-hour bar ---------- */
function updateDayBar() {
  const hours = HOUR_FIELDS.map((name) => {
    const value = Number(form.elements[name].value);
    return Number.isFinite(value) ? Math.min(Math.max(value, 0), 24) : 0;
  });
  const total = Math.round(hours.reduce((sum, value) => sum + value, 0) * 10) / 10;
  const scale = Math.max(total, 24);

  HOUR_FIELDS.forEach((name, i) => {
    $(`[data-segment="${name}"]`).style.width = `${(hours[i] / scale) * 100}%`;
    const slider = $(`[data-range-for="${name}"]`);
    const fill = (slider.value - slider.min) / (slider.max - slider.min);
    slider.style.setProperty("--fill", `${fill * 100}%`);
  });

  const left = Math.round((24 - total) * 10) / 10;
  $("#day-note").textContent = total > 24
    ? `That adds up to ${total} hours. It's fine if some overlap, like scrolling while you study.`
    : `${left} of 24 hours left for everything else.`;
}

/* ---------- Events ---------- */
async function handleSubmit(event) {
  event?.preventDefault();
  if (isLoading) return;

  const data = collectFormData();
  if (!data) return;

  clearScore();
  setLoading(true);
  result.dataset.state = "loading";
  revealResult();

  let fieldToFocus = null;
  try {
    const [outcome] = await Promise.allSettled([
      requestPrediction(data),
      new Promise((resolve) => setTimeout(resolve, MIN_LOADING_MS)),
    ]);
    if (outcome.status === "rejected") throw outcome.reason;
    showScore(outcome.value);
  } catch (error) {
    showError(error);
    const fieldErrors = Object.entries(error.fieldErrors ?? {});
    fieldErrors.forEach(([name, message]) => setFieldError(name, message));
    fieldToFocus = fieldErrors[0]?.[0] ?? null;
  } finally {
    setLoading(false);
  }

  if (fieldToFocus) focusField(fieldToFocus);
  else {
    result.focus({ preventScroll: true });
    revealResult(); // the card is taller now, so scroll again
  }
}

form.addEventListener("submit", handleSubmit);
$("#retry-btn").addEventListener("click", handleSubmit);

form.addEventListener("input", ({ target }) => {
  // Keep each slider and its number box in step.
  const linkedName = target.dataset.rangeFor;
  if (linkedName) {
    form.elements[linkedName].value = target.value;
  } else if (HOUR_FIELDS.includes(target.name)) {
    $(`[data-range-for="${target.name}"]`).value = target.value || 0;
  }

  const name = linkedName || target.name;
  if (HOUR_FIELDS.includes(name)) updateDayBar();
  setFieldError(name);
  if (result.dataset.state === "success") staleNote.hidden = false;
});

// Check a field when the user leaves it, but don't nag about ones left empty.
form.addEventListener("change", ({ target }) => {
  if (target.name && target.value !== "") setFieldError(target.name, readField(target.name).error);
});

form.addEventListener("reset", () => {
  // Runs after the browser has restored the default values.
  setTimeout(() => {
    Object.keys(FIELDS).forEach((name) => setFieldError(name));
    clearScore();
    result.dataset.state = "idle";
    updateDayBar();
  });
});

/* ---------- Start ---------- */
$("#country-list").append(...COUNTRIES.map((name) => new Option(name, name)));
// Browsers may restore old values on refresh, so line the sliders up with them.
HOUR_FIELDS.forEach((name) => {
  $(`[data-range-for="${name}"]`).value = form.elements[name].value;
});
updateDayBar();
