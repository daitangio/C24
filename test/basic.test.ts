import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Terminal } from '../tools/basic.ts';
import { BASIC_MEMORY } from '../src/rom/basic.ts';
import { JOY } from '../src/machine/ports.ts';
import { position } from '../src/machine/keyboard.ts';

const { PROGRAM } = BASIC_MEMORY;

// What one or more lines typed one after the other write, without READY. and without the
// empty lines before it. Trailing spaces count.
const clean = (text: string): string => text.split('\n').filter((r) => r !== '' && r !== 'READY.').join('\n');
const output = (text: string, t = new Terminal()): string => clean(t.typeText(text));
const run = (program: string, t = new Terminal()): string => output(`${program}\nRUN`, t);

// A single terminal for the cases that leave no trace.
const shared = new Terminal();
const valueOf = (expression: string): string => output(`PRINT ${expression}`, shared);

test('power-on: title, free memory and READY.', () => {
  const t = new Terminal();
  assert.match(t.written, /C24 BASIC 2\.5 {3}1024K RAM\n\n63471 BYTES FOR PROGRAM,62463 FOR VARIABLES\n\nREADY\.\n$/);
  assert.equal(output('PRINT FRE(0)', t), ' 62463 ');
});

test('numbers: written as in V2', () => {
  const cases: [string, string][] = [
    ['0', ' 0 '], ['-7.50', '-7.5 '], ['.01', ' .01 '], ['.009', ' 9E-03 '], ['1/3', ' .333333333 '],
    ['999999999', ' 999999999 '], ['999999999.6', ' 1E+09 '], ['1E10', ' 1E+10 '], ['123456.789', ' 123456.789 '],
    ['1E-38', ' 1E-38 '], ['1E-40', ' 0 '], ['1.70141183E38', ' 1.70141183E+38 '], ['π', ' 3.14159265 '],
    ['5E', ' 5 '], ['1 2 3', ' 123 '], ['-2^2', '-4 '], ['2^3^2', ' 64 '], ['--3', ' 3 '],
  ];
  for (const [e, expected] of cases) assert.equal(valueOf(e), expected, e);
});

test('numbers: the first RND and its repetition are those of the C64', () => {
  assert.equal(output('PRINT RND(1)'), ' .185564016 ');
  const [a, b] = output('PRINT RND(-5)\nPRINT RND(-5)').split('\n');
  assert.equal(a, b);
  const cases = Array.from({ length: 5 }, () => valueOf('RND(0)'));
  assert.ok(new Set(cases).size > 1, 'RND(0) changes');
});

test('numbers: the four operations and the comparisons give the same results as JavaScript', () => {
  let seed = 1;
  const testCase = () => (seed = Math.imul(seed, 48271) % 0x7fffffff, Math.abs(seed) / 0x7fffffff);
  const pairs = Array.from({ length: 150 }, (_, i) => {
    const index = () => Number(((testCase() - 0.5) * 10 ** Math.floor(testCase() * 12 - 3)).toPrecision(9));
    const a = index();
    // Also numbers close to each other, where subtraction loses the high digits.
    return [a, i % 3 ? index() : Number((a * (1 + (testCase() - 0.5) / 1000)).toPrecision(9))];
  });
  const program = [
    '1 READ A,B:PRINT A+B:PRINT A-B:PRINT A*B:PRINT A/B:PRINT (A<B)+2*(A=B)+4*(A>B)',
    `2 N=N+1:IF N<${pairs.length} THEN 1`,
    ...pairs.map(([a, b], i) => `${10 + i} DATA ${a},${b}`.toUpperCase()),
  ].join('\n');
  const results = run(program).split('\n').map(Number);
  assert.equal(results.length, pairs.length * 5);
  pairs.forEach(([a, b], i) => {
    const expected = [a + b, a - b, a * b, a / b];
    expected.forEach((v, k) => {
      const match = results[i * 5 + k];
      const scale = k < 2 ? Math.max(Math.abs(a), Math.abs(b)) : Math.abs(v);
      assert.ok(Math.abs(match - v) <= scale * 6e-9, `${a} ${'+-*/'[k]} ${b}: ${match} instead of ${v}`);
    });
    assert.equal(results[i * 5 + 4], a < b ? -1 : a === b ? -2 : -4);
  });
});

test('numbers: functions', () => {
  const functions: [string, (x: number) => number, number[]][] = [
    ['SQR', Math.sqrt, [0.01, 2, 144, 1e10]], ['EXP', Math.exp, [-10, -0.5, 1, 20]],
    ['LOG', Math.log, [0.001, 0.5, 10, 1e9]], ['SIN', Math.sin, [-3, 0.1, 1, 5]],
    ['COS', Math.cos, [-3, 0.1, 1, 5]], ['TAN', Math.tan, [-1, 0.1, 1]], ['ATN', Math.atan, [-100, 0.1, 1, 50]],
    ['ABS', Math.abs, [-3, 4]], ['INT', Math.floor, [-1.5, 1.5, 1e9]], ['SGN', Math.sign, [-3, 0, 4]],
  ];
  for (const [name, f, args] of functions) {
    for (const x of args) {
      const match = Number(valueOf(`${name}(${x})`));
      assert.ok(Math.abs(match - f(x)) <= Math.max(Math.abs(f(x)), 0.01) * 1e-8, `${name}(${x}) = ${match}`);
    }
  }
  assert.equal(valueOf('5 AND 3;5 OR 3;NOT 0;-1 AND $7F'), ' 1  7 -1  127 ');
});

test('strings', () => {
  assert.equal(valueOf('LEFT$("HELLO",2)+MID$("HELLO",3,2)+RIGHT$("HELLO",1)'), 'HELLO');
  assert.equal(valueOf('MID$("HELLO",2);LEFT$("ABC",0);RIGHT$("ABC",9);MID$("ABC",9)'), 'ELLOABC');
  assert.equal(valueOf('LEN("ABC");ASC("A");CHR$(66);STR$(5);VAL("12.5E1X")'), ' 3  65 B 5 125 ');
  assert.equal(valueOf('"A"<"B";"AB">"A";"A"="A";"B"<"AZ"'), '-1 -1 -1  0 ');
  assert.equal(output('A$="X":FOR I=1 TO 7:A$=A$+A$:NEXT:B$=A$+A$'), '?STRING TOO LONG ERROR');
});

test('strings: garbage collection loses none of them', () => {
  const program = `
10 DIM B$(300):A$="":FOR I=1 TO 150:A$=A$+CHR$(65+I-26*INT(I/26)):NEXT
20 FOR K=1 TO 4:FOR I=0 TO 300:B$(I)=A$+STR$(I*K):NEXT:NEXT
30 FOR I=0 TO 300:IF B$(I)<>A$+STR$(I*4) THEN PRINT "LOST";I
40 NEXT:C$="LAST":X=FRE(0):PRINT C$;LEN(A$)`.trim();
  const t = new Terminal();
  assert.equal(run(program, t), 'LAST 150 ');
  const free = Number(output('PRINT FRE(0)', t));
  const used = 301 * 151 + (90 + 210 + 1) + 90 * 2 + 201 * 3 + 9; // characters, plus those of STR$
  assert.ok(free > 62463 - used - 301 * 5 - 1200 && free < 62463 - 301 * 152, `free ${free}`);
});

test('variables: types, arrays and memory', () => {
  assert.equal(output('A=1:A(0)=2:A%=3.9:A$="4":A%(1)=-1.5:PRINT A;A(0);A%;A$;A%(1)'), ' 1  2  3 4-2 ');
  assert.equal(run('10 DIM M(2,3,4):FOR I=0 TO 2:FOR J=0 TO 3:FOR K=0 TO 4:M(I,J,K)=I*100+J*10+K:NEXT K,J,I\n'
    + '20 PRINT M(2,3,4);M(1,0,2);M(0,3,0):X=5:PRINT M(2,1,3);X'), ' 234  102  30 \n 213  5 ');
  assert.equal(output('PRINT A(11)'), '?BAD SUBSCRIPT ERROR');
  assert.equal(output('DIM A(3):DIM A(4)'), '?REDIM\'D ARRAY ERROR');
  assert.equal(output('DIM A(12000):A(12000)=7:PRINT A(12000)'), ' 7 ');
  assert.equal(output('DIM A(20000)'), '?OUT OF MEMORY ERROR');
  assert.equal(output('DIM A(200,200)'), '?OUT OF MEMORY ERROR');
});

test('V2 program with loops, subroutines, data and functions', () => {
  const program = `
10 DEF FNA(X)=X*X+Y:Y=1
20 FOR I=10 TO 1 STEP -3:PRINT I;:NEXT:PRINT
30 FOR A=1 TO 2:FOR B=1 TO 2:PRINT A;B;:NEXT B,A:PRINT
40 READ Q,Q$,R%,S$:PRINT Q;Q$;R%;S$:RESTORE:READ Q:PRINT Q
50 GOSUB 100:ON 2 GOTO 60,70,80
60 PRINT "NO"
70 PRINT "SEVENTY":ON 2 GOSUB 100,110:ON 9 GOTO 60
80 PRINT FNA(3);FN A(FNA(1)):GO TO 90
90 IF Y=1 GOTO 120
100 PRINT "HUNDRED":RETURN
110 PRINT "HUNDREDTEN":RETURN
120 STOP
130 PRINT "AFTER":END
140 DATA 1.5, "HELLO, WORLD",-32768: DATA X Y`.trim();
  const t = new Terminal();
  assert.deepEqual(run(program, t).split('\n'), [
    ' 10  7  4  1 ', ' 1  1  1  2  2  1  2  2 ', ' 1.5 HELLO, WORLD-32768 X Y', ' 1.5 ', 'HUNDRED',
    'SEVENTY', 'HUNDREDTEN', ' 10  5 ', 'BREAK IN 120']);
  assert.equal(output('CONT', t), 'AFTER');
  assert.equal(output('GOTO 130', t), 'AFTER');
  assert.equal(output('RUN 130', t), 'AFTER');
});

test('PRINT: zones of 10 columns, TAB and SPC', () => {
  assert.equal(valueOf('"A","B";TAB(15);"C";SPC(2);"D"'), 'A         B    C  D');
  assert.equal(output('PRINT 1,2:PRINT "X";'), ' 1         2 \nX');
});

test('INPUT, GET and clock', () => {
  const asked = output(`10 INPUT "NAME";N$:INPUT A,B:PRINT N$;A+B
20 INPUT C$,D$:PRINT C$;"/";D$:Z=5:INPUT Z:PRINT Z:INPUT Z:PRINT Z
RUN
MARIO
1
2
"A,B",C D
X
3
`);
  assert.deepEqual(asked.split('\n'), [
    'NAME? ', '? ', '?? ', 'MARIO 3 ', '? ', 'A,B/C D', '? ', '?REDO FROM START',
    '? ', ' 3 ', '? ', ' 3 ', // with RETURN alone the variable does not change
  ]);
  assert.equal(output('10 INPUT Z:PRINT Z\nRUN\n4,5'), '? \n?EXTRA IGNORED\n 4 ');

  const t = new Terminal();
  t.keys = [65, 32, 34, 49];
  assert.equal(run('10 FOR I=1 TO 3:GET A$:PRINT "[";A$;"]";ASC(A$);:NEXT:GET N:PRINT N', t), '[A] 65 [ ] 32 ["] 34  1 ');
  assert.equal(output('GET A$'), '?ILLEGAL DIRECT ERROR');
  assert.equal(output('TI$="235959":PRINT TI$:A=TI:FOR I=1 TO 500:NEXT:PRINT TI>A;ST'), '235959\n-1  0 ');
  assert.equal(output('TI$="235959":FOR I=1 TO 3000:NEXT:PRINT TI$', t), '000000');
});

test('PEEK, POKE, WAIT and SYS with 24-bit addresses', () => {
  assert.equal(output('POKE $0400,65:POKE 263168,7:PRINT PEEK(1024);PEEK($40400);PEEK(PEEK(1024)+959)'), ' 65  7  65 ');
  assert.equal(output('WAIT 1024,1,1:PRINT "OK"'), 'OK');
  // LDA #7, STA $000501, RTL: it is entered with 16-bit registers.
  const code = [0xa9, 7, 0, 0x8f, 1, 5, 0, 0x6b];
  assert.equal(output(`${code.map((b, i) => `POKE ${0x600 + i},${b}`).join(':')}\nSYS $600:PRINT PEEK($501);"OK"`), ' 7 OK');
  assert.equal(output('POKE 0,256'), '?ILLEGAL QUANTITY ERROR');
  assert.equal(output('PRINT PEEK(-1)'), '?ILLEGAL QUANTITY ERROR');
  assert.equal(output('PRINT PEEK(16777216)'), '?ILLEGAL QUANTITY ERROR');
});

test('joysticks and paddles are read with PEEK, even while the Kernal reads the keyboard', () => {
  const t = new Terminal();
  const reading = () => output('PRINT PEEK($DD01);PEEK($DD00) AND 248;PEEK($D419);PEEK($D43A)', t);
  assert.equal(reading(), ' 255  248  255  255 ', 'empty ports');
  t.m.ports[0].pressed = JOY.LEFT | JOY.FIRE;
  t.m.ports[1].pressed = JOY.UP;
  t.m.ports[0].paddle[0] = 100;
  t.m.ports[1].paddle[1] = 7;
  assert.equal(reading(), ' 235  240  100  7 ');
  assert.equal(run('10 T=TI\n20 IF TI<T+10 THEN 20\n30 GET A$:PRINT LEN(A$)', t), ' 0 ', 'no ghost keys');
});

test('hexadecimal numbers', () => {
  assert.equal(valueOf('$FF;$d020;$FFFFFF;-$10;$0'.toUpperCase()), ' 255  53280  16777215 -16  0 ');
  assert.equal(valueOf('HEX$(255);" ";HEX$(65535);" ";HEX$(65536);" ";HEX$(0)'), '00FF FFFF 010000 0000');
  assert.equal(valueOf('VAL("$1F")+VAL("$"+HEX$(4096))'), ' 4127 ');
  assert.equal(run('10 A$="X":READ B:PRINT A$;B;$DEF+1;$BEAD:DATA $10'), 'X 16  3568  48813 ');
  assert.equal(valueOf('$'), '?SYNTAX ERROR');
  assert.equal(valueOf('$1234567'), '?OVERFLOW ERROR');
  assert.equal(valueOf('HEX$(-1)'), '?ILLEGAL QUANTITY ERROR');
});

test('DO, LOOP, WHILE, UNTIL, EXIT', () => {
  const program = `
10 I=0:DO WHILE I<3:PRINT I;:I=I+1:LOOP:PRINT "A"
20 DO:I=I+1:IF I=6 THEN EXIT
30 PRINT I;:LOOP UNTIL I=100:PRINT "B";I
40 DO UNTIL I=0:I=I-1:DO:J=J+1:LOOP WHILE J<5:LOOP:PRINT I;J
50 DO:FOR K=1 TO 5:IF K=3 THEN EXIT:ELSE NEXT:LOOP:PRINT "C";K
60 DO WHILE 0:PRINT "NEVER":DO:LOOP
70 PRINT "NEVER":LOOP UNTIL 1:PRINT "D"
80 DO:GOSUB 100:LOOP UNTIL N=2:PRINT "E"
90 END
100 N=N+1:DO:EXIT:LOOP:RETURN`.trim();
  const t = new Terminal();
  assert.deepEqual(run(program, t).split('\n'), [' 0  1  2 A', ' 4  5 B 6 ', ' 0  10 ', 'C 3 ', 'D', 'E']);
  assert.equal(output('LOOP'), '?LOOP WITHOUT DO ERROR');
  assert.equal(output('EXIT'), '?LOOP WITHOUT DO ERROR');
  assert.equal(run('10 DO WHILE 0\n20 PRINT'), '?LOOP NOT FOUND ERROR IN 10');
  assert.equal(run('10 DO:GOSUB 20\n20 LOOP'), '?LOOP WITHOUT DO ERROR IN 20');
});

test('ELSE belongs to the nearest IF', () => {
  const program = `
10 FOR A=0 TO 1:FOR B=0 TO 1:PRINT A;B;
20 IF A THEN IF B THEN PRINT "1":ELSE PRINT "2"
30 IF A THEN 50:ELSE 60
40 PRINT "NEVER"
50 PRINT "YES";
60 IF A THEN IF B THEN PRINT "X":ELSE PRINT "Y":ELSE PRINT "Z"
70 NEXT B,A`.trim();
  assert.deepEqual(run(program).split('\n'), [' 0  0 Z', ' 0  1 Z', ' 1  0 2', 'YESY', ' 1  1 1', 'YESX']);
});

test('BEGIN and BEND, even nested', () => {
  const block = (a: number, b: number) => run(`
5 A=${a}:B=${b}
10 IF A THEN BEGIN:PRINT "A1"
20 IF B THEN BEGIN:PRINT "B1"
30 BEND:ELSE BEGIN:PRINT "B0"
40 BEND:PRINT "A2"
50 BEND:ELSE BEGIN
60 PRINT "A0":REM BEND
70 PRINT "BEND":BEND
80 IF A THEN BEGIN:IF B THEN PRINT "B":ELSE PRINT "C":BEND:PRINT "D"
90 PRINT "LAST"`.trim()).split('\n');
  assert.deepEqual(block(1, 1), ['A1', 'B1', 'B', 'D', 'LAST']);
  assert.deepEqual(block(1, 0), ['A1', 'B0', 'A2', 'C', 'D', 'LAST']);
  assert.deepEqual(block(0, 1), ['A0', 'BEND', 'LAST']);
  assert.equal(run('10 IF 0 THEN BEGIN\n20 PRINT'), '?BEND NOT FOUND ERROR IN 10');
});

test('editing the program and LIST', () => {
  const t = new Terminal();
  assert.equal(output('30 PRINT "C"\n10 PRINT "A"\n20 PRINT "B"\n20 PRINT "BB"\n30\n25 :\nLIST', t),
    '10 PRINT "A"\n20 PRINT "BB"\n25 :');
  assert.equal(output('LIST 20', t), '20 PRINT "BB"');
  assert.equal(output('LIST -20', t), '10 PRINT "A"\n20 PRINT "BB"');
  assert.equal(output('LIST 15-', t), '20 PRINT "BB"\n25 :');
  assert.equal(output('A=5\n5 REM\nPRINT A', t), ' 0 ', 'an edit clears the variables');
  assert.equal(output('64000 PRINT', t), '?SYNTAX ERROR');
  assert.equal(output('NEW\nLIST', t), '');
});

test('all keywords come back the same in LIST, with the tokens of the C64 and C128', () => {
  const t = new Terminal();
  const words: [string, ...number[]][] = [
    ['END', 0x80], ['PRINT', 0x99], ['NEW', 0xa2], ['SPC(', 0xa6], ['=', 0xb2], ['MID$', 0xca], ['GO', 0xcb],
    ['HEX$', 0xd2], ['ELSE', 0xd5], ['DO', 0xeb], ['LOOP', 0xec], ['EXIT', 0xed], ['RENUMBER', 0xf8],
    ['UNTIL', 0xfc], ['WHILE', 0xfd], ['BEGIN', 0xfe, 0x18], ['BEND', 0xfe, 0x19],
  ];
  for (const [word, ...token] of words) {
    assert.equal(output(`1 ${word}\nLIST`, t), `1 ${word}`);
    assert.deepEqual([...t.m.ram.subarray(PROGRAM + 4, PROGRAM + 5 + token.length)], [...token, 0], word);
  }
  const row = '1 FOR I=1 TO 2 STEP 3:NEXT:DATA PRINT:INPUT#1,A:GET B$:READ C:LET D=E:IF F THEN GOTO 1';
  assert.equal(output(`${row}\nLIST`, t), row);
  const text = '1 PRINT "GOTO":REM PRINT "X":DATA';
  assert.equal(output(`${text}\nLIST`, t), text);
  assert.equal(t.m.ram.indexOf(0x89, PROGRAM) > PROGRAM + 40, true, 'inside quotes they stay letters');
});

test('abbreviations with SHIFT', () => {
  const t = new Terminal();
  const cases: [string, string][] = [
    ['?', 'PRINT'], ['Po', 'POKE'], ['Go', 'GOTO'], ['GOs', 'GOSUB'], ['Lo', 'LOAD'], ['LOo', 'LOOP'], ['Ex', 'EXP'],
    ['EXi', 'EXIT'], ['El', 'ELSE'], ['Wh', 'WHILE'], ['Un', 'UNTIL'], ['Be', 'BEGIN'], ['BEn', 'BEND'], ['He', 'HEX$'],
    ['REn', 'RENUMBER'], ['Re', 'READ'], ['Do', 'DO'],
  ];
  for (const [short, word] of cases) assert.equal(output(`1 ${short}\nLIST`, t), `1 ${word}`, short);
});

test('RENUMBER', () => {
  const program = `
5 REM GOTO 5
7 IF A THEN 20:ELSE 30
20 ON B GOTO 5, 7 ,30:GOSUB20 : GO TO 30
30 IF C GOTO 7:PRINT "GOTO 5";:RUN 20
40 DATA GOTO 5:ELSE BEGIN:THEN PRINT 5:BEND:GOTO 40`.trim();
  const t = new Terminal();
  assert.equal(output(`${program}\nRENUMBER\nLIST`, t), `
10 REM GOTO 5
20 IF A THEN 30:ELSE 40
30 ON B GOTO 10, 20 ,40:GOSUB30 : GO TO 40
40 IF C GOTO 20:PRINT "GOTO 5";:RUN 30
50 DATA GOTO 5:ELSE BEGIN:THEN PRINT 5:BEND:GOTO 50`.trim());
  assert.equal(output('RENUMBER 1000,5,40\nLIST 20-', t).split('\n').map((r) => r.slice(0, 26)).join('\n'),
    '20 IF A THEN 30:ELSE 1000\n30 ON B GOTO 10, 20 ,1000:\n1000 IF C GOTO 20:PRINT "G\n1005 DATA GOTO 5:ELSE BEGI');
  const before = output('LIST', t);
  for (const [command, error] of [
    ['RENUMBER 10,10,1000', 'ILLEGAL QUANTITY'], ['RENUMBER 60000,3000', 'LINE NUMBER TOO LARGE'], ['RENUMBER 1,0', 'ILLEGAL QUANTITY'],
  ]) assert.equal(output(command, t), `?${error} ERROR`);
  assert.equal(output('LIST', t), before, 'after an error the program is intact');
  assert.equal(output('35 GOTO 77\nRENUMBER', t), '?UNDEF\'D STATEMENT ERROR IN 35');
  assert.equal(output('35\nLIST', t), before);
});

test('long program: insertions, jumps and RENUMBER', () => {
  const t = new Terminal();
  const rows = Array.from({ length: 300 }, (_, i) => `${i * 2 + 1} ${i < 299 ? `GOTO ${i * 2 + 3}` : 'PRINT "LAST"'}`);
  for (const r of [...rows.filter((_, i) => i % 2), ...rows.filter((_, i) => !(i % 2))]) t.typeText(r);
  assert.equal(output('RUN', t), 'LAST');
  assert.equal(output('RENUMBER 100,3\nRUN\nLIST 990-', t), 'LAST\n991 GOTO 994\n994 GOTO 997\n997 PRINT "LAST"');
});

test('errors: message, line and state after the error', () => {
  const cases: [string, string][] = [
    ['PRINT 1/0', 'DIVISION BY ZERO'], ['PRINT 1E38*10', 'OVERFLOW'], ['A$=5', 'TYPE MISMATCH'], ['PRINT -"A"', 'TYPE MISMATCH'],
    ['NEXT', 'NEXT WITHOUT FOR'], ['RETURN', 'RETURN WITHOUT GOSUB'], ['READ X', 'OUT OF DATA'], ['GOTO 77', 'UNDEF\'D STATEMENT'],
    ['PRINT FNA(1)', 'UNDEF\'D FUNCTION'], ['CONT', 'CAN\'T CONTINUE'], ['PRINT USR(1)', 'ILLEGAL QUANTITY'],
    ['A$=("A"+("B"+("C"+("D"+"E"))))', 'FORMULA TOO COMPLEX'], ['PRNT', 'SYNTAX'], ['PRINT)', 'SYNTAX'], ['TI=5', 'SYNTAX'],
    ['INPUT A', 'ILLEGAL DIRECT'], ['PRINT CHR$(256)', 'ILLEGAL QUANTITY'], ['PRINT ASC("")', 'ILLEGAL QUANTITY'],
  ];
  for (const [row, error] of cases) assert.equal(output(row), `?${error} ERROR`, row);
  assert.equal(run('10 PRINT "A":PRNT'), 'A\n?SYNTAX ERROR IN 10');
  assert.equal(run('10 GOSUB 10'), '?OUT OF MEMORY ERROR IN 10');
  assert.equal(run(`10 PRINT ${'('.repeat(100)}1${')'.repeat(100)}`), ' 1 ');
  const t = new Terminal();
  assert.equal(run('10 A=5:DEF FNA(X)=FNA(X)+1\n20 PRINT FNA(1)', t), '?OUT OF MEMORY ERROR IN 20');
  assert.equal(output('PRINT A', t), ' 5 ', 'the variables stay');
});

test('RUN/STOP stops the program and CONT resumes it', () => {
  const t = new Terminal();
  t.typeText('10 I=I+1:IF I<3000 THEN 10\n20 PRINT "LAST"');
  t.m.keyboard.press('stop', [position('STOP')]);
  assert.equal(output('RUN', t), 'BREAK IN 10');
  t.m.keyboard.release('stop');
  for (let i = 0; i < 10; i++) { t.m.keyboard.frame(); }
  assert.equal(output('PRINT I<3000', t), '-1 ');
  assert.equal(output('CONT', t), 'LAST');
});

test('example cartridge: new commands and functions', () => {
  const cartridge = new Uint8Array(0x10000).fill(0xff);
  cartridge.set(readFileSync(new URL('data/example.bin', import.meta.url)));
  const t = new Terminal({ cartridge });
  assert.equal(output('PRINT MAX(3,5);MAX(70000,2);MAX(MAX(1,9),MAX(4,8))+1;REV$("ABC"+"DEF")', t), ' 5  70000  10 FEDCBA');
  const program = '10 PAPER 31:IF MAX(1,2)=1 THEN PRINT "NO":ELSE PAPER $7FFF\n20 A$=REV$(STR$(MAX(12,13))):PRINT A$;LEN(REV$(""))';
  assert.equal(output(`${program}\nLIST`, t), program);
  assert.equal(output('RUN', t), '31  0 ');
  assert.equal(t.m.ppu.palette[8], 0x7fff);
  assert.equal(output('PAPER 40000', t), '?ILLEGAL QUANTITY ERROR');
  assert.equal(output('MAX(1,2)', t), '?SYNTAX ERROR');
  assert.equal(output('PRINT HOME', t), '?SYNTAX ERROR');
  assert.equal(output(program), '', 'without the cartridge the new keywords are plain text');
});
