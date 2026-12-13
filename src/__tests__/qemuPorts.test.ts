// The port lease registry (Phase 2 of docs/PLAN-RASPBERRY-PI.md). Pure logic: nothing here binds, listens or connects, so every
// case is about the numbers the registry hands out and the rules it keeps.
import { describe, expect, it } from 'vitest';
import { DEFAULT_PORT_RANGE, PortRegistry } from '../simulation/qemu/ports';

describe('handing out ports', () => {
  it('gives the lowest free port to the first device and the next to the second', () => {
    const registry = new PortRegistry({ range: { start: 61000, end: 61002 } });
    const a = registry.lease('project-a', 'board-1');
    const b = registry.lease('project-a', 'board-2');
    expect(a).toEqual({ ok: true, lease: { projectId: 'project-a', deviceId: 'board-1', port: 61000 }, reused: false });
    expect(b).toEqual({ ok: true, lease: { projectId: 'project-a', deviceId: 'board-2', port: 61001 }, reused: false });
  });

  it('gives the same device the same port when it asks again', () => {
    const registry = new PortRegistry();
    registry.lease('project-a', 'board-1');
    const again = registry.lease('project-a', 'board-1');
    expect(again.ok).toBe(true);
    if (again.ok) {
      expect(again.reused).toBe(true);
      expect(again.lease.port).toBe(DEFAULT_PORT_RANGE.start);
    }
  });

  it('never gives two devices the same port, across projects', () => {
    const registry = new PortRegistry({ range: { start: 61000, end: 61009 } });
    const ports = new Set<number>();
    for (const project of ['a', 'b', 'c']) {
      for (const device of ['1', '2', '3']) {
        const result = registry.lease(project, device);
        expect(result.ok).toBe(true);
        if (result.ok) ports.add(result.lease.port);
      }
    }
    expect(ports.size).toBe(9);
  });

  it('treats the same device id in two projects as two devices', () => {
    const registry = new PortRegistry();
    const a = registry.lease('project-a', 'board-1');
    const b = registry.lease('project-b', 'board-1');
    if (!a.ok || !b.ok) throw new Error('expected two leases');
    expect(a.lease.port).not.toBe(b.lease.port);
  });

  it('refuses a lease without a project or a device', () => {
    const registry = new PortRegistry();
    expect(registry.lease('', 'board-1')).toEqual({ ok: false, why: 'A lease needs both a project and a device.' });
    expect(registry.lease('project-a', '')).toEqual({ ok: false, why: 'A lease needs both a project and a device.' });
  });
});

describe('the range and its reserved ports', () => {
  it('skips a reserved port', () => {
    const registry = new PortRegistry({ range: { start: 61000, end: 61002 }, reserved: [61000, 61001] });
    const result = registry.lease('project-a', 'board-1');
    if (!result.ok) throw new Error('expected a lease');
    expect(result.lease.port).toBe(61002);
  });

  it('refuses with a sentence when the range is full, and hands out nothing twice', () => {
    const registry = new PortRegistry({ range: { start: 61000, end: 61001 } });
    registry.lease('a', '1');
    registry.lease('b', '2');
    const refused = registry.lease('c', '3');
    expect(refused).toEqual({
      ok: false,
      why: 'Every port from 61000 to 61001 is in use or reserved, so this board cannot be given one. Stop another board, or widen the range.',
    });
    expect(registry.leases()).toHaveLength(2);
  });

  it('refuses a range it cannot use', () => {
    for (const range of [{ start: 80, end: 90 }, { start: 61000, end: 60999 }, { start: 70000, end: 70001 }, { start: 61000.5, end: 61010 }]) {
      expect(() => new PortRegistry({ range })).toThrow(/not usable/);
    }
  });

  it('reports its own range', () => {
    expect(new PortRegistry().ports()).toEqual(DEFAULT_PORT_RANGE);
  });
});

describe('releasing and reopening', () => {
  it('hands a released port out again, lowest first', () => {
    const registry = new PortRegistry({ range: { start: 61000, end: 61003 } });
    registry.lease('a', '1');
    registry.lease('b', '2');
    registry.lease('c', '3');
    expect(registry.release('a', '1')).toBe(true);
    const next = registry.lease('d', '4');
    if (!next.ok) throw new Error('expected a lease');
    expect(next.lease.port).toBe(61000);
    expect(registry.release('a', '1')).toBe(false);
  });

  it('keeps every number when the registry is saved and reopened', () => {
    const first = new PortRegistry();
    first.lease('project-a', 'board-1');
    first.lease('project-a', 'board-2');
    first.lease('project-b', 'board-1');
    const saved = JSON.stringify(first.toJSON());

    const reopened = PortRegistry.fromJSON(saved);
    expect(reopened.restoreWarnings()).toEqual([]);
    expect(reopened.leases()).toEqual(first.leases());
    const again = reopened.lease('project-a', 'board-2');
    if (!again.ok) throw new Error('expected a lease');
    expect(again.lease.port).toBe(first.leaseFor('project-a', 'board-2')?.port);
    expect(again.reused).toBe(true);
  });

  it('drops a saved lease whose port is held twice, and says so', () => {
    const reopened = PortRegistry.fromJSON(
      JSON.stringify([
        { projectId: 'a', deviceId: '1', port: 61000 },
        { projectId: 'b', deviceId: '2', port: 61000 },
      ]),
    );
    expect(reopened.leases()).toEqual([{ projectId: 'a', deviceId: '1', port: 61000 }]);
    expect(reopened.restoreWarnings()[0]).toContain('already held by a/1');
  });

  it('keeps one port per device when the saved data lists a device twice', () => {
    // A saved file can hold a/1 on two ports, and a device that held both would take a port nobody else could have.
    const reopened = PortRegistry.fromJSON(
      JSON.stringify([
        { projectId: 'a', deviceId: '1', port: 61000 },
        { projectId: 'a', deviceId: '1', port: 61001 },
      ]),
    );
    expect(reopened.leases()).toEqual([{ projectId: 'a', deviceId: '1', port: 61000 }]);
    expect(reopened.restoreWarnings()).toHaveLength(1);
    expect(reopened.restoreWarnings()[0]).toContain('a/1');
    expect(reopened.restoreWarnings()[0]).toContain('already has a lease');
    // The dropped port is free for the next device that asks.
    const next = reopened.lease('b', '2');
    expect(next.ok).toBe(true);
    if (!next.ok) throw new Error('expected a port');
    expect(next.lease.port).toBe(61001);
  });

  it('drops a saved lease outside the range or on a reserved port', () => {
    const reopened = PortRegistry.fromJSON(
      JSON.stringify([
        { projectId: 'a', deviceId: '1', port: 22 },
        { projectId: 'b', deviceId: '2', port: 61001 },
        { projectId: 'c', deviceId: '3', port: 61002 },
      ]),
      { range: { start: 61000, end: 61099 }, reserved: [61001] },
    );
    expect(reopened.leases()).toEqual([{ projectId: 'c', deviceId: '3', port: 61002 }]);
    expect(reopened.restoreWarnings()).toHaveLength(2);
    expect(reopened.restoreWarnings()[0]).toContain('outside 61000-61099');
    expect(reopened.restoreWarnings()[1]).toContain('is reserved');
  });

  it('comes back empty, with a warning, when the saved data cannot be read', () => {
    const cases: [string, string][] = [
      ['not json at all', 'could not be read'],
      ['{"a":1}', 'were not a list'],
      ['null', 'were not a list'],
    ];
    for (const [text, expected] of cases) {
      const registry = PortRegistry.fromJSON(text);
      expect(registry.leases()).toEqual([]);
      expect(registry.restoreWarnings()[0]).toContain(expected);
      // And it still works: the next board gets the first port.
      const lease = registry.lease('a', '1');
      if (!lease.ok) throw new Error('expected a lease');
      expect(lease.lease.port).toBe(DEFAULT_PORT_RANGE.start);
    }
  });

  it('keeps a saved lease for a device that asks again before any other device asks', () => {
    const registry = PortRegistry.fromJSON(JSON.stringify([{ projectId: 'a', deviceId: '1', port: 61005 }]));
    const next = registry.lease('b', '2');
    if (!next.ok) throw new Error('expected a lease');
    // Lowest free port, not the lowest number after the saved one: 61000 is free, so it is handed out.
    expect(next.lease.port).toBe(DEFAULT_PORT_RANGE.start);
  });
});
