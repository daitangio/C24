// The recorder panel: keys, counter, tape contents and files.
//
// The tape belongs to the panel, not to the computer: it stays when the computer is powered
// on again and, if the browser allows it, also from one visit to the next.

import { EXAMPLES } from '../demo/examples.ts';
import type { C24 } from '../machine/c24.ts';
import {
  TAP_CLOCK, fromPrg, filesOf, pulsesOf, toPrg, readTap, writeTap, type TapeFile, type Pulses,
} from '../machine/tape.ts';
import type { TapeKey } from '../machine/recorder.ts';
import { createZip, readZip, type Entry } from './zip.ts';

const STORAGE_KEY = 'c24-tape';
const PAUSE = 2 * TAP_CLOCK; // between one program and the next

const KEYS: [key: TapeKey | null, name: string, label: string][] = [
  ['REC', '● Rec', 'Record, together with Play'],
  ['PLAY', '▶ Play', 'Play'],
  ['REWIND', '◀◀', 'Rewind'],
  ['FORWARD', '▶▶', 'Fast forward'],
  [null, '■ Stop', 'Stop the tape'],
];

// Saving a file when the page is inside Claude: there, normal download links do not work.
interface Downloads { save(request: { filename: string; data: Blob }): Promise<unknown> }
interface Claude { use(name: 'downloads'): Promise<Downloads | null> }

export interface Panel {
  // Switches to another computer, or to none.
  attach(computer: C24 | null): void;
  // To be called a few times per second.
  update(): void;
}

const formatTime = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const textOf = (name: Uint8Array): string => String.fromCharCode(...name)
  .replace(/[\xc1-\xda]/g, (l) => String.fromCharCode(l.charCodeAt(0) - 96)).replace(/[^\x20-\x7e]/g, '·').trim() || 'unnamed';
// Name of a file of the computer, as written in a header.
const nameOf = (file: string): Uint8Array => Uint8Array.from(
  [...file.replace(/\.[^.]*$/, '').normalize('NFD').toUpperCase()].map((l) => l.charCodeAt(0)).filter((c) => c >= 32 && c < 96).slice(0, 16),
);

const joinFiles = (files: TapeFile[]): Pulses => files.flatMap((f, i) => (i ? [PAUSE, ...pulsesOf(f)] : pulsesOf(f)));
const fromBase64 = (text: string): Uint8Array => Uint8Array.from(atob(text), (l) => l.charCodeAt(0));
const exampleTape = (): Pulses => joinFiles(Object.entries(EXAMPLES).map(([name, { prg }]) => fromPrg(fromBase64(prg), nameOf(name))));

function remember(pulses: Pulses): boolean {
  try {
    const bytes = writeTap(pulses);
    let text = '';
    for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
    localStorage.setItem(STORAGE_KEY, text);
    return true;
  } catch {
    return false;
  }
}
function remembered(): Pulses | null {
  try {
    const text = localStorage.getItem(STORAGE_KEY);
    return text ? readTap(Uint8Array.from(text, (l) => l.charCodeAt(0))) : null;
  } catch {
    return null;
  }
}

// "typeText" types a listing on the C24 keyboard.
export function createPanel(root: HTMLElement, typeText: (listing: string) => void): Panel {
  const id = <T extends HTMLElement = HTMLElement>(name: string): T => {
    const element = root.querySelector<T>(`#${name}`);
    if (!element) throw new Error(`Missing element "${name}"`);
    return element;
  };
  let computer: C24 | null = null;
  let tape = remembered() ?? exampleTape();
  let previous: Pulses | null = null;
  let notice = '';
  let wasTurning = false;

  const buttons = KEYS.map(([key, name, label]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = name;
    b.ariaLabel = label;
    if (key) b.setAttribute('aria-pressed', 'false');
    // The phone keyboard stays open.
    b.onpointerdown = b.onmousedown = (e) => e.preventDefault();
    b.onclick = () => {
      if (!computer) return;
      notice = '';
      if (key && computer.recorder.key !== key) computer.recorder.press(key);
      else stop();
      update();
    };
    return b;
  });
  id('tape-keys').append(...buttons);

  function stop(): void {
    computer?.recorder.stop();
    saveRecording();
  }

  // Takes what the recorder has recorded.
  function saveRecording(): void {
    if (!computer) return;
    const now = computer.recorder.extract();
    if (now === tape) return;
    tape = now;
    if (!remember(tape)) notice = 'This browser cannot remember the tape. Download it before closing the page.';
    showContents();
  }

  function loadTape(next: Pulses): void {
    saveRecording();
    previous = tape;
    tape = next;
    computer?.recorder.insert(tape);
    remember(tape);
    showContents();
    update();
  }

  function showContents(): void {
    id('put-back').hidden = previous === null;
    const files = filesOf(tape);
    let pulse = 0;
    let start = 0;
    id('contents').replaceChildren(...files.map(({ name, from, kind }) => {
      for (; pulse < from; pulse++) start += tape[pulse] / TAP_CLOCK;
      const b = document.createElement('button');
      const seconds = Math.max(0, start - 1);
      b.type = 'button';
      b.textContent = `${formatTime(start)} ${textOf(name)}${kind === 4 ? ' (data)' : ''}`;
      b.ariaLabel = `Move the tape to ${textOf(name)}`;
      b.onclick = () => {
        stop();
        computer?.recorder.goTo(seconds);
        update();
      };
      return b;
    }));
    id('contents-title').textContent = files.length ? 'On the tape, tap a name to go there:' : 'The tape is blank.';
  }

  function status(): string {
    if (!computer) return '';
    const { recorder: r } = computer;
    if (r.lostWrite) return 'The C24 is writing but Rec is not pressed. Stop with RUN/STOP, press Rec and repeat SAVE.';
    if (notice) return notice;
    if (!r.key) return 'Stopped. Type LOAD or SAVE, then press Play or Rec when the C24 asks for it.';
    if (!r.turning) return 'Motor off: the C24 turns it on with LOAD and SAVE.';
    return { PLAY: 'Playing.', REC: 'Recording.', REWIND: 'Rewinding.', FORWARD: 'Winding forward.' }[r.key];
  }

  function update(): void {
    if (!computer) return;
    const { recorder: r } = computer;
    if (wasTurning && !r.turning && r.hasRecording) saveRecording();
    wasTurning = r.turning;
    KEYS.forEach(([key], i) => {
      if (key) buttons[i].setAttribute('aria-pressed', String(r.key === key || (key === 'PLAY' && r.key === 'REC')));
    });
    id('counter').textContent = formatTime(r.seconds);
    const text = status();
    if (id('tape-status').textContent !== text) id('tape-status').textContent = text;
  }

  async function openFile(file: File): Promise<void> {
    const load = async (name: string, data: Uint8Array<ArrayBuffer>): Promise<void> => {
      const type = /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase();
      if (type === 'tap') {
        loadTape(readTap(data));
      } else if (type === 'prg') {
        loadTape(pulsesOf(fromPrg(data, nameOf(name))));
      } else if (type === 'bas' || type === 'txt') {
        typeText(new TextDecoder().decode(data));
      } else if (type === 'zip') {
        const entries = await readZip(data);
        const tap = entries.find((v) => /\.tap$/i.test(v.name));
        const prg = entries.filter((v) => /\.prg$/i.test(v.name));
        if (tap) loadTape(readTap(tap.data));
        else if (prg.length) loadTape(joinFiles(prg.map((v) => fromPrg(v.data, nameOf(v.name.replace(/^.*\//, ''))))));
        else throw new Error('There are no TAP or PRG files in the ZIP file');
      } else {
        throw new Error('Expected .tap, .prg or .zip files, or .bas and .txt listings');
      }
    };
    notice = '';
    try {
      await load(file.name, new Uint8Array(await file.arrayBuffer()));
    } catch (e) {
      notice = e instanceof Error ? `${e.message}.` : 'The file cannot be read.';
    }
    update();
  }

  async function download(): Promise<void> {
    stop();
    const used = new Set<string>();
    const entries: Entry[] = [{ name: 'tape.tap', data: writeTap(tape) }];
    for (const f of filesOf(tape)) {
      if (f.kind === 4) continue;
      const base = textOf(f.name).replace(/[^\w -]/g, '_');
      let name = `${base}.prg`;
      for (let n = 2; used.has(name); n++) name = `${base} ${n}.prg`;
      used.add(name);
      entries.push({ name, data: toPrg(f) });
    }
    const zip = createZip(entries);
    const { claude } = window as Window & { claude?: Claude };
    notice = '';
    try {
      const downloads = claude ? await claude.use('downloads') : null;
      if (downloads) {
        await downloads.save({ filename: 'c24-tape.zip', data: zip });
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(zip);
        a.download = 'c24-tape.zip';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
      }
    } catch {
      notice = 'The tape was not downloaded.';
    }
    update();
  }

  const picker = id<HTMLInputElement>('tape-file');
  id('open').onclick = () => picker.click();
  picker.onchange = () => {
    const [file] = picker.files ?? [];
    picker.value = '';
    if (file) void openFile(file);
  };
  id('blank').onclick = () => loadTape([]);
  id('examples').onclick = () => loadTape(exampleTape());
  id('put-back').onclick = () => { if (previous) loadTape(previous); };
  id('download').onclick = () => { void download(); };
  showContents();

  return {
    attach(next) {
      saveRecording();
      computer = next;
      root.hidden = !next;
      wasTurning = false;
      next?.recorder.insert(tape);
      update();
    },
    update,
  };
}
