self.onmessage = async (ev) => {
  const msg = ev.data;
  if (!msg || msg.kind !== "start") return;

  const { jobId, seconds, car, type, stepName } = msg.payload;

  const totalMs = Math.max(1, seconds) * 1000;
  const start = Date.now();
  let lastTick = 0;

  while (Date.now() - start < totalMs) {
    await sleep(120);

    const elapsed = Date.now() - start;
    const pct = Math.min(100, Math.round((elapsed / totalMs) * 100));


    //posilani progresu
    if (pct - lastTick >= 20) {
      lastTick = pct;
      self.postMessage({
        kind: "progress",
        payload: { jobId, pct, car, type, stepName }
      });
    }
  }
  //poslani ze worker dokoncil praco
  self.postMessage({
    kind: "done",
    payload: { jobId, stepName }
  });
};

function sleep(ms) {
  return new Promise((res) => setTimeout(res, ms));
}
