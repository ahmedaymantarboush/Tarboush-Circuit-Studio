// What a part's records are called inside .cache/gate/<sha>/. Run 1 used to be <part>.log and <part>.stamp.json, which in a
// directory holding two attempts named the OLDER run: on 2026-12-14 .cache/gate/5577ec8a/static.log was attempt 1 while the
// verdict was in static.run2.log, and nothing in the name said so. Every run now names its run, and this is the single place
// that decides, so src/__tests__/gatePrintLog.test.ts can hold it instead of a reader having to trust a filename.
export const logName = (part, run) => `${part}.run${run}.log`;

export const stampName = (part, run) => `${part}.stamp.run${run}.json`;

/** Whether run `run`'s records already exist. Run 1 counts as taken when the pre-2026-12-14 bare names are there, because those
 *  ARE run 1: without that, a new run 1 lands beside them, the checker takes the highest run on disk, and a fresh red prints
 *  above an old green verdict. The reviewer built exactly that directory from the 5577ec8a logs and read rc=0 off a red run. */
export const runTaken = (part, run, exists) => (run === 1
  ? [`${part}.log`, `${part}.stamp.json`, logName(part, 1), stampName(part, 1)]
  : [logName(part, run), stampName(part, run)]).some(exists);

/** The first run number this part can use, with the names to write. Never a number an older run already occupies. */
export const nextRun = (part, exists) => {
  for (let n = 1; n < 100; n++) {
    if (!runTaken(part, n, exists)) return { run: n, logName: logName(part, n), stampName: stampName(part, n) };
  }
  return null;
};

/** Run `run`'s stamp path. A directory written before 2026-12-14 names run 1 <part>.stamp.json, and a check on an old sha has
 *  to keep reading those, so run 1 falls back to the bare name when the named one is absent. */
export const stampPathFor = (part, run, exists) => (run === 1 && !exists(stampName(part, 1)) && exists(`${part}.stamp.json`)
  ? `${part}.stamp.json`
  : stampName(part, run));
