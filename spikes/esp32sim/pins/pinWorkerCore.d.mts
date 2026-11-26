export function createPinWorkerHandler(o: { createEmu: (opts: { board: string; flashMb: number }) => Promise<any> }): (msg: any, post: (m: any) => void) => Promise<void>;
