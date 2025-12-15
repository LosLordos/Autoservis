export class Coordinator {
  constructor(cfg) {
    this.cfg = cfg;

    this.nextId = 1;
    this.queued = [];
    this.running = new Map(); 
    this.done = [];

    //sdilene zdroje
    this.resources = {
      lifts: cfg.lifts,
      diag: cfg.diag,
      liftsFree: cfg.lifts,
      diagFree: cfg.diag,
    };

    this.workers = [];
    this.workerBusy = new Map(); 

    this.doneCount = 0;
    this.schedulerTimer = null;
  }

  // vlákno pro workers 
  start() {
    for (let i = 0; i < this.cfg.workers; i++) {
      const w = new Worker("./js/worker.js", { type: "module" });
      w.onmessage = (ev) => this.#onWorkerMessage(i, ev.data);
      w.onerror = (e) => this.cfg.onLog({ level: "bad", msg: `Worker ${i} error: ${e.message}` });
      this.workers.push(w);
      this.workerBusy.set(i, null);
    }

    this.schedulerTimer = setInterval(() => this.#schedule(), 120);
    this.#emitState();
    this.cfg.onLog({ level: "ok", msg: `Koordinátor spuštěn (${this.cfg.workers} mechanici).` });
  }

  stop() {
    if (this.schedulerTimer) clearInterval(this.schedulerTimer);
    this.schedulerTimer = null;
    for (const w of this.workers) w.terminate();
    this.workers = [];
    this.workerBusy.clear();
  }

  reset() {
    this.queued = [];
    this.running.clear();
    this.done = [];
    this.doneCount = 0;

    this.resources.liftsFree = this.resources.lifts;
    this.resources.diagFree = this.resources.diag;

    for (const [wid] of this.workerBusy) this.workerBusy.set(wid, null);

    this.cfg.onLog({ level: "warn", msg: `Reset stavu (fronty + zdroje).` });
    this.#emitState();
  }

  enqueue(jobIn) {
    const now = Date.now();

    const baseJob = {
      id: this.nextId++,
      car: jobIn.car,
      type: jobIn.type,
      priority: Number(jobIn.priority),
      needsLift: jobIn.needsLift,
      needsDiag: jobIn.needsDiag,
      seconds: Number(jobIn.seconds),
      createdAt: now,          
      stageQueuedAt: now,      
    };

    // rozložení do kroků
    const steps = this.#buildSteps(baseJob);
    const job = { ...baseJob, steps, stepIndex: 0 };

    this.queued.push(job);
    this.cfg.onLog({ level: "ok", msg: `Přidáno #${job.id}: ${job.car} → ${steps.map(s => s.name).join(" → ")}` });
    this.#emitState();
  }

  

  #schedule() {
    const freeWorker = this.#findFreeWorker();
    if (freeWorker === null) return;

    const idx = this.#pickNextJobIndex();
    if (idx === -1) return;

    const job = this.queued[idx];
    const step = this.#currentStep(job);
    if (!step) return;

    
    if (!this.#canAllocateStep(step)) return;

    this.#allocateStep(step);
    this.queued.splice(idx, 1);

    this.workerBusy.set(freeWorker, job.id);
    this.running.set(job.id, { job, workerId: freeWorker, step });

    this.cfg.onLog({
      level: "warn",
      msg: `Start #${job.id} [${step.name}] → mechanik ${freeWorker} | zdroje: L=${this.resources.liftsFree}/${this.resources.lifts}, D=${this.resources.diagFree}/${this.resources.diag}`
    });


    //posilani zpravy workerovi

    this.workers[freeWorker].postMessage({
      kind: "start",
      payload: {
        jobId: job.id,
        car: job.car,
        type: job.type,
        stepName: step.name,
        seconds: step.seconds
      }
    });

    this.#emitState();
  }

  #findFreeWorker() {
    for (const [wid, jid] of this.workerBusy.entries()) {
      if (jid === null) return wid;
    }
    return null;
  }


  #pickNextJobIndex() {
    if (this.queued.length === 0) return -1;
    const now = Date.now();

    let bestIdx = -1;
    let bestScore = -Infinity;

    for (let i = 0; i < this.queued.length; i++) {
      const j = this.queued[i];
      const stageAge = (now - j.stageQueuedAt) / 1000;
      const totalAge = (now - j.createdAt) / 1000;

      
      const score = (j.priority * 1000) + (stageAge * 2) + (totalAge * 0.3);

      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

 

  #currentStep(job) {
    return job.steps[job.stepIndex] ?? null;
  }

  #advanceJob(job) {
    job.stepIndex += 1;
    job.stageQueuedAt = Date.now();
    return job.stepIndex < job.steps.length;
  }

  #buildSteps(job) {
    
    const total = Math.max(2, Math.floor(job.seconds));

  
    const includeDiag = !!job.needsDiag;

    // váhy
    const weights = {
      intake: 0.08,
      diag:   includeDiag ? 0.22 : 0,
      repair: 0.52,
      qc:     0.13,
      hand:   0.05,
    };

    const raw = {
      intake: Math.max(1, Math.round(total * weights.intake)),
      diag:   includeDiag ? Math.max(1, Math.round(total * weights.diag)) : 0,
      repair: Math.max(1, Math.round(total * weights.repair)),
      qc:     Math.max(1, Math.round(total * weights.qc)),
      hand:   Math.max(1, Math.round(total * weights.hand)),
    };

  
    let sum = raw.intake + raw.diag + raw.repair + raw.qc + raw.hand;
    while (sum < total) { raw.repair += 1; sum += 1; }
    while (sum > total && raw.repair > 1) { raw.repair -= 1; sum -= 1; }

    const steps = [];

    steps.push({
      name: "Příjem",
      seconds: raw.intake,
      needsLift: false,
      needsDiag: false,
    });

    if (includeDiag) {
      steps.push({
        name: "Diagnostika",
        seconds: raw.diag,
        
        needsLift: !!job.needsLift,
        needsDiag: true,
      });
    }

  
    steps.push({
      name: "Oprava",
      seconds: raw.repair,
      needsLift: !!job.needsLift,
      needsDiag: false,
    });

   
    steps.push({
      name: "Kontrola",
      seconds: raw.qc,
      needsLift: false,
      needsDiag: !!job.needsDiag && Math.random() < 0.7,
    });

    steps.push({
      name: "Předání",
      seconds: raw.hand,
      needsLift: false,
      needsDiag: false,
    });

    return steps;
  }

  
 
  #canAllocateStep(step) {
    if (step.needsLift && this.resources.liftsFree <= 0) return false;
    if (step.needsDiag && this.resources.diagFree <= 0) return false;
    return true;
  }
 //odecita zdroje a brani konfliktum 
  #allocateStep(step) {
    if (step.needsLift) this.resources.liftsFree -= 1;
    if (step.needsDiag) this.resources.diagFree -= 1;
  }
  //vraci zpatky zdroje 
  #releaseStep(step) {
    if (step.needsLift) this.resources.liftsFree += 1;
    if (step.needsDiag) this.resources.diagFree += 1;
  }

  

  #onWorkerMessage(workerId, data) {
    if (!data || !data.kind) return;

    if (data.kind === "progress") return;

    if (data.kind === "done") {
      const { jobId, stepName } = data.payload;

      const rec = this.running.get(jobId);
      if (!rec) return;

      const { job, step } = rec;

      this.#releaseStep(step);
      this.running.delete(jobId);
      this.workerBusy.set(workerId, null);

      this.cfg.onLog({
        level: "ok",
        msg: `Hotovo #${job.id} [${stepName}] | L=${this.resources.liftsFree}/${this.resources.lifts}, D=${this.resources.diagFree}/${this.resources.diag}`
      });

      
      const hasNext = this.#advanceJob(job);
      if (hasNext) {
        const next = this.#currentStep(job);
        this.queued.push(job);
        this.cfg.onLog({
          level: "warn",
          msg: `#${job.id} → další krok: [${next.name}] (vráceno do fronty)`
        });
      } else {
        this.done.unshift({ ...job, finishedAt: Date.now() });
        this.doneCount += 1;
        this.cfg.onLog({ level: "ok", msg: `Zakázka #${job.id} kompletně dokončena ✅` });
      }

      this.#emitState();
    }
  }

  #emitState() {
    
    const queued = this.queued.map(j => ({
      ...j,
      currentStepName: this.#currentStep(j)?.name ?? "—",
    }));
    const running = Array.from(this.running.values()).map(x => ({
      ...x.job,
      currentStepName: x.step?.name ?? "—",
    }));
    const done = this.done.map(j => ({
      ...j,
      currentStepName: "Hotovo",
    }));

    this.cfg.onState({
      queued,
      running,
      done,
      resources: { ...this.resources },
      workers: this.cfg.workers,
      doneCount: this.doneCount,
    });
  }
}
