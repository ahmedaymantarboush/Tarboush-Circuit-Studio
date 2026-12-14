// What a part's records are called inside .cache/gate/<sha>/. Run 1 used to be <part>.log and <part>.stamp.json, which in a
// directory holding two attempts named the OLDER run: on 2026-12-14 .cache/gate/5577ec8a/static.log was attempt 1 while the
// verdict was in static.run2.log, and nothing in the name said so. Every run now names its run, and this is the single place
// that decides, so src/__tests__/gatePrintLog.test.ts can hold it instead of a reader having to trust a filename.
export const logName = (part, run) => `${part}.run${run}.log`;

export const stampName = (part, run) => `${part}.stamp.run${run}.json`;
