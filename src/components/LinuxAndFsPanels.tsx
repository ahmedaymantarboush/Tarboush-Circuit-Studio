import React, { useState } from 'react';
import { FilePlus, Folder, HardDrive, Play, Terminal as TerminalIcon, Trash2 } from 'lucide-react';
import type { BoardDefinition, CircuitTelemetry, TcsBoard, TcsFile, TcsProject } from '../types/circuit';
import { isEspBoard } from '../catalog/mcuCatalog';

interface CliProps {
  board: TcsBoard;
  boardDef: BoardDefinition;
  project: TcsProject;
  telemetry: CircuitTelemetry;
  vfsFiles: TcsFile[];
  onRunSimulation: () => void;
  onCompileFirmware: () => void;
}

export const InteractiveCliTerminal: React.FC<CliProps> = ({
  board,
  boardDef,
  project,
  telemetry,
  vfsFiles,
  onRunSimulation,
  onCompileFirmware,
}) => {
  const isLinux = boardDef.family === 'arm-cortex-a';
  const promptPrefix = isLinux ? `pi@${board.id}:~/workspace$` : `${board.id}>`;
  const [cmdInput, setCmdInput] = useState('');
  const [history, setHistory] = useState<string[]>([
    isLinux
      ? `Tarboush Linux ARM64 Shell (${boardDef.name} · Debian 12 Bookworm)`
      : `Tarboush SDK Shell (${boardDef.name} · ${board.languageMode.toUpperCase()})`,
    'Type "help" or click any quick command below.',
  ]);

  const runCommand = (raw: string) => {
    const cmd = raw.trim();
    if (!cmd) return;
    const out: string[] = [`${promptPrefix} ${cmd}`];

    if (cmd === 'clear') {
      setHistory([]);
      return;
    } else if (cmd === 'help') {
      out.push('Commands: uname -a | pinout | gpio readall | i2cdetect -y 1 | ls | cat <file> | idf.py build | run | clear');
    } else if (cmd === 'uname -a') {
      out.push(`Linux ${board.id} 6.6.31-v8+ #1 SMP PREEMPT ${boardDef.cpu} TarboushOS GNU/Linux`);
    } else if (cmd === 'ls' || cmd === 'ls -la') {
      const codeNames = (project.fileGroups[board.activeFileGroupId] ?? []).map((f) => f.name);
      const fsNames = vfsFiles.map((f) => `fs/${f.name}`);
      out.push([...codeNames, ...fsNames].join('   ') || '(empty)');
    } else if (cmd.startsWith('cat ')) {
      const target = cmd.slice(4).trim();
      const found =
        (project.fileGroups[board.activeFileGroupId] ?? []).find((f) => f.name === target) ??
        vfsFiles.find((f) => f.name === target || `fs/${f.name}` === target);
      out.push(found ? found.content : `cat: ${target}: No such file`);
    } else if (cmd === 'pinout' || cmd === 'gpio readall') {
      out.push(`${boardDef.shortName} (${boardDef.operatingVoltage}V IO) — Active Pin Voltages:`);
      boardDef.pins.slice(0, 12).forEach((p) => {
        const v = telemetry.nodeVoltages[`${board.id}:${p.id}`] ?? 0;
        out.push(`  ${p.id.padEnd(8)} (${p.type.padEnd(6)}) -> ${v.toFixed(2)} V`);
      });
    } else if (cmd.startsWith('i2cdetect')) {
      out.push('     0  1  2  3  4  5  6  7  8  9  a  b  c  d  e  f');
      out.push('20: -- -- -- -- 24 -- -- -- -- -- -- -- -- -- -- --  (PN532 NFC @ 0x24)');
      out.push('30: -- -- -- -- -- -- -- -- -- -- -- -- 3c -- -- --  (OLED SSD1306 @ 0x3C)');
      out.push('70: -- -- -- -- -- -- 76 -- -- -- -- -- -- -- -- --  (BME280 @ 0x76)');
    } else if (cmd.startsWith('idf.py')) {
      onCompileFirmware();
      out.push(
        isEspBoard(boardDef)
          ? `ESP-IDF v5.2 build complete for ${boardDef.shortName} @ ${board.sdkConfig?.cpuFreqMhz ?? boardDef.clockMhz}MHz.`
          : `Board uses ${board.languageMode.toUpperCase()} — compiled firmware ready.`
      );
    } else if (cmd === 'run' || cmd.startsWith('python')) {
      onRunSimulation();
      out.push('Simulation started — check Serial Monitor & Circuit Canvas.');
    } else {
      out.push(`sh: command evaluated: ${cmd} (OK)`);
    }

    setHistory((prev) => [...prev.slice(-60), ...out]);
  };

  const quickCmds = isLinux
    ? ['uname -a', 'pinout', 'i2cdetect -y 1', 'ls -la', 'python3 main.py']
    : ['idf.py build', 'pinout', 'i2cdetect -y 1', 'ls', 'run'];

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, padding: 10, gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
        <span style={{ fontSize: 11.5, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
          <TerminalIcon size={13} color="#4ade80" />
          {isLinux ? 'Raspberry Pi Linux Bash Shell' : `${boardDef.shortName} SDK Terminal`}
        </span>
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {quickCmds.map((q) => (
            <button key={q} className="btn btn-sm" onClick={() => runCommand(q)}>
              {q}
            </button>
          ))}
        </div>
      </div>

      <pre
        className="mono"
        style={{
          flex: 1,
          margin: 0,
          background: 'var(--code-bg)',
          border: '1px solid var(--border)',
          borderRadius: 8,
          padding: 10,
          overflowY: 'auto',
          fontSize: 11.5,
          color: 'var(--syn-text)',
          whiteSpace: 'pre-wrap',
        }}
      >
        {history.join('\n')}
      </pre>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          runCommand(cmdInput);
          setCmdInput('');
        }}
        style={{ display: 'flex', gap: 6 }}
      >
        <input
          className="input mono"
          value={cmdInput}
          onChange={(e) => setCmdInput(e.target.value)}
          placeholder={`${promptPrefix} enter shell command...`}
        />
        <button type="submit" className="btn btn-sm btn-primary">
          <Play size={12} /> Run
        </button>
      </form>
    </div>
  );
};

interface VfsProps {
  board: TcsBoard;
  files: TcsFile[];
  onChangeFiles: (files: TcsFile[]) => void;
}

export const VirtualFileSystemPanel: React.FC<VfsProps> = ({ board, files, onChangeFiles }) => {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [newName, setNewName] = useState('');
  const active = files[selectedIdx] ?? files[0];
  const usedBytes = files.reduce((acc, f) => acc + f.content.length, 0);

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, padding: 10, gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 11.5, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
          <HardDrive size={13} color="#FF9852" />
          LittleFS / SPIFFS Virtual Flash ({board.id})
        </span>
        <span className="chip">{usedBytes} / 1024 KB used</span>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          const n = newName.trim();
          if (!n) return;
          const next = [...files, { name: n, content: '{\n  "createdBy": "Tarboush Studio"\n}\n' }];
          onChangeFiles(next);
          setSelectedIdx(next.length - 1);
          setNewName('');
        }}
        style={{ display: 'flex', gap: 6 }}
      >
        <input
          className="input mono"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="New flash file (e.g., wifi.json, data.csv)"
        />
        <button type="submit" className="btn btn-sm btn-primary">
          <FilePlus size={12} /> Add File
        </button>
      </form>

      <div className="resp-sidebar-layout" style={{ flex: 1, gap: 8, minHeight: 0, gridTemplateColumns: undefined }}>
        <div style={{ background: 'var(--code-bg)', border: '1px solid var(--border)', borderRadius: 7, padding: 4, overflowY: 'auto' }}>
          {files.map((f, idx) => (
            <div
              key={`${f.name}-${idx}`}
              onClick={() => setSelectedIdx(idx)}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '4px 6px',
                borderRadius: 5,
                fontSize: 11,
                cursor: 'pointer',
                background: idx === selectedIdx ? 'rgba(232,119,46,0.16)' : 'transparent',
                color: idx === selectedIdx ? 'var(--accent-text)' : 'var(--text-main)',
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 4, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                <Folder size={11} /> {f.name}
              </span>
              {files.length > 1 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onChangeFiles(files.filter((_, i) => i !== idx));
                    setSelectedIdx(0);
                  }}
                  style={{ background: 'transparent', border: 'none', color: 'var(--text-faint)', padding: 1 }}
                >
                  <Trash2 size={10} />
                </button>
              )}
            </div>
          ))}
        </div>

        <textarea
          className="code-editor"
          style={{ borderRadius: 7, border: '1px solid var(--border)', fontSize: 11.5 }}
          value={active?.content ?? ''}
          onChange={(e) => {
            onChangeFiles(
              files.map((f, idx) => (idx === selectedIdx ? { ...f, content: e.target.value } : f))
            );
          }}
        />
      </div>
    </div>
  );
};
