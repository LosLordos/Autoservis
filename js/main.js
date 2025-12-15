import { Coordinator } from "./coordinator.js";

const $ = (id) => document.getElementById(id);

const el = {
  form: $("jobForm"),
  inCar: $("inCar"),
  inType: $("inType"),
  inPriority: $("inPriority"),
  inNeedsLift: $("inNeedsLift"),
  inNeedsDiag: $("inNeedsDiag"),
  inSeconds: $("inSeconds"),

  btnSeed: $("btnSeed"),
  btnReset: $("btnReset"),

  pillClock: $("pillClock"),
  pillWorkers: $("pillWorkers"),
  pillLifts: $("pillLifts"),
  pillDiag: $("pillDiag"),
  pillThroughput: $("pillThroughput"),

  listQueued: $("listQueued"),
  listRunning: $("listRunning"),
  listDone: $("listDone"),

  cQueued: $("cQueued"),
  cRunning: $("cRunning"),
  cDone: $("cDone"),

  log: $("log"),
};

const cfg = {
  workers: 3,
  lifts: 2,
  diag: 1,
};

const coordinator = new Coordinator({
  ...cfg,
  onState: render,
  onLog: logLine,
});

coordinator.start();

// hodiny
setInterval(() => {
  el.pillClock.textContent = new Date().toLocaleTimeString("cs-CZ");
}, 250);


el.pillWorkers.textContent = `WORKERS: ${cfg.workers}`;
el.pillLifts.textContent = `LIFTS: ${cfg.lifts}`;
el.pillDiag.textContent = `DIAG: ${cfg.diag}`;


el.form.addEventListener("submit", (e) => {
  e.preventDefault();

  const car = el.inCar.value.trim();
  if (!car) return;

  coordinator.enqueue({
    car,
    type: el.inType.value,
    priority: Number(el.inPriority.value),
    needsLift: el.inNeedsLift.value === "yes",
    needsDiag: el.inNeedsDiag.value === "yes",
    seconds: Number(el.inSeconds.value),
  });

  el.inCar.value = "";
  el.inCar.focus();
});

el.btnReset.addEventListener("click", () => {
  clearLog();
  coordinator.reset();
});

el.btnSeed.addEventListener("click", () => seedJobs(8));

function render(state) {
  el.pillThroughput.textContent = `DONE: ${state.doneCount}`;

  // zdroje
  el.pillLifts.textContent = `LIFTS: ${state.resources.liftsFree}/${state.resources.lifts}`;
  el.pillDiag.textContent = `DIAG: ${state.resources.diagFree}/${state.resources.diag}`;

  // počty
  el.cQueued.textContent = String(state.queued.length);
  el.cRunning.textContent = String(state.running.length);
  el.cDone.textContent = String(state.done.length);

  // listy
  renderList(el.listQueued, state.queued, "queued");
  renderList(el.listRunning, state.running, "running");
  renderList(el.listDone, state.done.slice(0, 12), "done");
}

function renderList(root, jobs, mode) {
  root.innerHTML = "";

  if (!jobs.length) {
    root.innerHTML = `<div class="job"><div class="meta">— prázdné —</div></div>`;
    return;
  }

  for (const j of jobs) {
    const pr = j.priority === 3 ? "HIGH" : j.priority === 2 ? "NORM" : "LOW";
    const lift = j.needsLift ? "LIFT" : "no-lift";
    const diag = j.needsDiag ? "DIAG" : "no-diag";
    const sec = `${j.seconds}s`;

    const step = j.currentStepName ? `STEP:${j.currentStepName}` : null;

    const age = j.createdAt
      ? Math.max(0, Math.round((Date.now() - j.createdAt) / 1000))
      : null;

    const extra =
      mode === "queued"
        ? `<span class="chip">age:${age}s</span>`
        : mode === "done"
        ? `<span class="chip">done</span>`
        : `<span class="chip">run</span>`;

    const div = document.createElement("div");
    div.className = "job";
    div.innerHTML = `
      <div class="top">
        <div class="name">#${j.id} • ${escapeHtml(j.car)}</div>
        <span class="chip">${pr}</span>
      </div>
      <div class="meta">
        <span class="chip">${escapeHtml(j.type)}</span>
        ${step ? `<span class="chip">${escapeHtml(step)}</span>` : ""}
        <span class="chip">${lift}</span>
        <span class="chip">${diag}</span>
        <span class="chip">${sec}</span>
        ${extra}
      </div>
    `;
    root.appendChild(div);
  }
}

function logLine({ level, msg }) {
  const ts = new Date().toLocaleTimeString("cs-CZ");
  const line = document.createElement("div");
  line.innerHTML = `<span class="t">[${ts}]</span> <span class="${level}">${escapeHtml(msg)}</span>`;
  el.log.appendChild(line);
  el.log.scrollTop = el.log.scrollHeight;
}

function clearLog() {
  el.log.innerHTML = "";
}

function seedJobs(n) {
  const cars = [
    "Novák – Škoda Octavia",
    "Svobodová – VW Golf",
    "Dvořák – Ford Focus",
    "Kučera – Hyundai i30",
    "Procházka – BMW 3",
    "Černá – Kia Ceed",
    "Veselý – Toyota Corolla",
    "Král – Audi A4",
    "Němec – Honda Civic",
    "Pokorná – Peugeot 308",
  ];
  const types = ["diagnostika", "servis", "pneuservis", "motor"];

  for (let i = 0; i < n; i++) {
    const car = cars[Math.floor(Math.random() * cars.length)];
    const type = types[Math.floor(Math.random() * types.length)];
    const priority = [1, 2, 2, 3][Math.floor(Math.random() * 4)];

    
    const needsLift = Math.random() < 0.7;
    const needsDiag = type === "diagnostika" ? true : Math.random() < 0.5;

    const seconds = 8 + Math.floor(Math.random() * 18);

    coordinator.enqueue({ car, type, priority, needsLift, needsDiag, seconds });
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;",
  }[ch]));
}
