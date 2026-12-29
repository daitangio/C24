import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Terminale } from '../strumenti/basic.ts';
import { MEMORIA_BASIC } from '../src/rom/basic.ts';
import { JOY } from '../src/macchina/porte.ts';
import { posizione } from '../src/macchina/tastiera.ts';

const { PROGRAMMA } = MEMORIA_BASIC;

// Ciò che scrivono una o più righe battute una di seguito all'altra, senza READY. e
// senza le righe vuote che lo precedono. Gli spazi in fondo contano.
const pulisci = (testo: string): string => testo.split('\n').filter((r) => r !== '' && r !== 'READY.').join('\n');
const scrive = (testo: string, t = new Terminale()): string => pulisci(t.batti(testo));
const esegue = (programma: string, t = new Terminale()): string => scrive(`${programma}\nRUN`, t);

// Un solo terminale per le prove che non lasciano tracce.
const comune = new Terminale();
const vale = (espressione: string): string => scrive(`PRINT ${espressione}`, comune);

test('accensione: titolo, memoria libera e READY.', () => {
  const t = new Terminale();
  assert.match(t.scritto, /C24 BASIC 2\.5 {3}1024K RAM\n\n63471 BYTES FOR PROGRAM,62463 FOR VARIABLES\n\nREADY\.\n$/);
  assert.equal(scrive('PRINT FRE(0)', t), ' 62463 ');
});

test('numeri: scrittura come nel V2', () => {
  const casi: [string, string][] = [
    ['0', ' 0 '], ['-7.50', '-7.5 '], ['.01', ' .01 '], ['.009', ' 9E-03 '], ['1/3', ' .333333333 '],
    ['999999999', ' 999999999 '], ['999999999.6', ' 1E+09 '], ['1E10', ' 1E+10 '], ['123456.789', ' 123456.789 '],
    ['1E-38', ' 1E-38 '], ['1E-40', ' 0 '], ['1.70141183E38', ' 1.70141183E+38 '], ['π', ' 3.14159265 '],
    ['5E', ' 5 '], ['1 2 3', ' 123 '], ['-2^2', '-4 '], ['2^3^2', ' 64 '], ['--3', ' 3 '],
  ];
  for (const [e, atteso] of casi) assert.equal(vale(e), atteso, e);
});

test('numeri: il primo RND e la sua ripetizione sono quelli del C64', () => {
  assert.equal(scrive('PRINT RND(1)'), ' .185564016 ');
  const [a, b] = scrive('PRINT RND(-5)\nPRINT RND(-5)').split('\n');
  assert.equal(a, b);
  const casi = Array.from({ length: 5 }, () => vale('RND(0)'));
  assert.ok(new Set(casi).size > 1, 'RND(0) cambia');
});

test('numeri: le quattro operazioni e i confronti danno gli stessi risultati di JavaScript', () => {
  let seme = 1;
  const caso = () => (seme = Math.imul(seme, 48271) % 0x7fffffff, Math.abs(seme) / 0x7fffffff);
  const coppie = Array.from({ length: 150 }, (_, i) => {
    const numero = () => Number(((caso() - 0.5) * 10 ** Math.floor(caso() * 12 - 3)).toPrecision(9));
    const a = numero();
    // Anche numeri vicini tra loro, dove la sottrazione perde le cifre alte.
    return [a, i % 3 ? numero() : Number((a * (1 + (caso() - 0.5) / 1000)).toPrecision(9))];
  });
  const programma = [
    '1 READ A,B:PRINT A+B:PRINT A-B:PRINT A*B:PRINT A/B:PRINT (A<B)+2*(A=B)+4*(A>B)',
    `2 N=N+1:IF N<${coppie.length} THEN 1`,
    ...coppie.map(([a, b], i) => `${10 + i} DATA ${a},${b}`.toUpperCase()),
  ].join('\n');
  const esiti = esegue(programma).split('\n').map(Number);
  assert.equal(esiti.length, coppie.length * 5);
  coppie.forEach(([a, b], i) => {
    const attesi = [a + b, a - b, a * b, a / b];
    attesi.forEach((v, k) => {
      const trovato = esiti[i * 5 + k];
      const scala = k < 2 ? Math.max(Math.abs(a), Math.abs(b)) : Math.abs(v);
      assert.ok(Math.abs(trovato - v) <= scala * 6e-9, `${a} ${'+-*/'[k]} ${b}: ${trovato} invece di ${v}`);
    });
    assert.equal(esiti[i * 5 + 4], a < b ? -1 : a === b ? -2 : -4);
  });
});

test('numeri: funzioni', () => {
  const funzioni: [string, (x: number) => number, number[]][] = [
    ['SQR', Math.sqrt, [0.01, 2, 144, 1e10]], ['EXP', Math.exp, [-10, -0.5, 1, 20]],
    ['LOG', Math.log, [0.001, 0.5, 10, 1e9]], ['SIN', Math.sin, [-3, 0.1, 1, 5]],
    ['COS', Math.cos, [-3, 0.1, 1, 5]], ['TAN', Math.tan, [-1, 0.1, 1]], ['ATN', Math.atan, [-100, 0.1, 1, 50]],
    ['ABS', Math.abs, [-3, 4]], ['INT', Math.floor, [-1.5, 1.5, 1e9]], ['SGN', Math.sign, [-3, 0, 4]],
  ];
  for (const [nome, f, argomenti] of funzioni) {
    for (const x of argomenti) {
      const trovato = Number(vale(`${nome}(${x})`));
      assert.ok(Math.abs(trovato - f(x)) <= Math.max(Math.abs(f(x)), 0.01) * 1e-8, `${nome}(${x}) = ${trovato}`);
    }
  }
  assert.equal(vale('5 AND 3;5 OR 3;NOT 0;-1 AND $7F'), ' 1  7 -1  127 ');
});

test('stringhe', () => {
  assert.equal(vale('LEFT$("HELLO",2)+MID$("HELLO",3,2)+RIGHT$("HELLO",1)'), 'HELLO');
  assert.equal(vale('MID$("HELLO",2);LEFT$("ABC",0);RIGHT$("ABC",9);MID$("ABC",9)'), 'ELLOABC');
  assert.equal(vale('LEN("ABC");ASC("A");CHR$(66);STR$(5);VAL("12.5E1X")'), ' 3  65 B 5 125 ');
  assert.equal(vale('"A"<"B";"AB">"A";"A"="A";"B"<"AZ"'), '-1 -1 -1  0 ');
  assert.equal(scrive('A$="X":FOR I=1 TO 7:A$=A$+A$:NEXT:B$=A$+A$'), '?STRING TOO LONG ERROR');
});

test('stringhe: la pulizia della memoria non ne perde nessuna', () => {
  const programma = `
10 DIM B$(300):A$="":FOR I=1 TO 150:A$=A$+CHR$(65+I-26*INT(I/26)):NEXT
20 FOR K=1 TO 4:FOR I=0 TO 300:B$(I)=A$+STR$(I*K):NEXT:NEXT
30 FOR I=0 TO 300:IF B$(I)<>A$+STR$(I*4) THEN PRINT "PERSA";I
40 NEXT:C$="FINE":X=FRE(0):PRINT C$;LEN(A$)`.trim();
  const t = new Terminale();
  assert.equal(esegue(programma, t), 'FINE 150 ');
  const libera = Number(scrive('PRINT FRE(0)', t));
  const usata = 301 * 151 + (90 + 210 + 1) + 90 * 2 + 201 * 3 + 9; // caratteri, più quelli di STR$
  assert.ok(libera > 62463 - usata - 301 * 5 - 1200 && libera < 62463 - 301 * 152, `liberi ${libera}`);
});

test('variabili: tipi, matrici e memoria', () => {
  assert.equal(scrive('A=1:A(0)=2:A%=3.9:A$="4":A%(1)=-1.5:PRINT A;A(0);A%;A$;A%(1)'), ' 1  2  3 4-2 ');
  assert.equal(esegue('10 DIM M(2,3,4):FOR I=0 TO 2:FOR J=0 TO 3:FOR K=0 TO 4:M(I,J,K)=I*100+J*10+K:NEXT K,J,I\n'
    + '20 PRINT M(2,3,4);M(1,0,2);M(0,3,0):X=5:PRINT M(2,1,3);X'), ' 234  102  30 \n 213  5 ');
  assert.equal(scrive('PRINT A(11)'), '?BAD SUBSCRIPT ERROR');
  assert.equal(scrive('DIM A(3):DIM A(4)'), '?REDIM\'D ARRAY ERROR');
  assert.equal(scrive('DIM A(12000):A(12000)=7:PRINT A(12000)'), ' 7 ');
  assert.equal(scrive('DIM A(20000)'), '?OUT OF MEMORY ERROR');
  assert.equal(scrive('DIM A(200,200)'), '?OUT OF MEMORY ERROR');
});

test('programma V2 con cicli, sottoprogrammi, dati e funzioni', () => {
  const programma = `
10 DEF FNA(X)=X*X+Y:Y=1
20 FOR I=10 TO 1 STEP -3:PRINT I;:NEXT:PRINT
30 FOR A=1 TO 2:FOR B=1 TO 2:PRINT A;B;:NEXT B,A:PRINT
40 READ Q,Q$,R%,S$:PRINT Q;Q$;R%;S$:RESTORE:READ Q:PRINT Q
50 GOSUB 100:ON 2 GOTO 60,70,80
60 PRINT "NO"
70 PRINT "SETTANTA":ON 2 GOSUB 100,110:ON 9 GOTO 60
80 PRINT FNA(3);FN A(FNA(1)):GO TO 90
90 IF Y=1 GOTO 120
100 PRINT "CENTO":RETURN
110 PRINT "CENTODIECI":RETURN
120 STOP
130 PRINT "DOPO":END
140 DATA 1.5, "CIAO, MONDO",-32768: DATA X Y`.trim();
  const t = new Terminale();
  assert.deepEqual(esegue(programma, t).split('\n'), [
    ' 10  7  4  1 ', ' 1  1  1  2  2  1  2  2 ', ' 1.5 CIAO, MONDO-32768 X Y', ' 1.5 ', 'CENTO',
    'SETTANTA', 'CENTODIECI', ' 10  5 ', 'BREAK IN 120']);
  assert.equal(scrive('CONT', t), 'DOPO');
  assert.equal(scrive('GOTO 130', t), 'DOPO');
  assert.equal(scrive('RUN 130', t), 'DOPO');
});

test('PRINT: zone di 10 colonne, TAB e SPC', () => {
  assert.equal(vale('"A","B";TAB(15);"C";SPC(2);"D"'), 'A         B    C  D');
  assert.equal(scrive('PRINT 1,2:PRINT "X";'), ' 1         2 \nX');
});

test('INPUT, GET e orologio', () => {
  const chiede = scrive(`10 INPUT "NOME";N$:INPUT A,B:PRINT N$;A+B
20 INPUT C$,D$:PRINT C$;"/";D$:Z=5:INPUT Z:PRINT Z:INPUT Z:PRINT Z
RUN
MARIO
1
2
"A,B",C D
X
3
`);
  assert.deepEqual(chiede.split('\n'), [
    'NOME? ', '? ', '?? ', 'MARIO 3 ', '? ', 'A,B/C D', '? ', '?REDO FROM START',
    '? ', ' 3 ', '? ', ' 3 ', // con il solo RETURN la variabile non cambia
  ]);
  assert.equal(scrive('10 INPUT Z:PRINT Z\nRUN\n4,5'), '? \n?EXTRA IGNORED\n 4 ');

  const t = new Terminale();
  t.tasti = [65, 32, 34, 49];
  assert.equal(esegue('10 FOR I=1 TO 3:GET A$:PRINT "[";A$;"]";ASC(A$);:NEXT:GET N:PRINT N', t), '[A] 65 [ ] 32 ["] 34  1 ');
  assert.equal(scrive('GET A$'), '?ILLEGAL DIRECT ERROR');
  assert.equal(scrive('TI$="235959":PRINT TI$:A=TI:FOR I=1 TO 500:NEXT:PRINT TI>A;ST'), '235959\n-1  0 ');
  assert.equal(scrive('TI$="235959":FOR I=1 TO 3000:NEXT:PRINT TI$', t), '000000');
});

test('PEEK, POKE, WAIT e SYS con indirizzi a 24 bit', () => {
  assert.equal(scrive('POKE $0400,65:POKE 263168,7:PRINT PEEK(1024);PEEK($40400);PEEK(PEEK(1024)+959)'), ' 65  7  65 ');
  assert.equal(scrive('WAIT 1024,1,1:PRINT "OK"'), 'OK');
  // LDA #7, STA $000501, RTL: si entra con registri a 16 bit.
  const codice = [0xa9, 7, 0, 0x8f, 1, 5, 0, 0x6b];
  assert.equal(scrive(`${codice.map((b, i) => `POKE ${0x600 + i},${b}`).join(':')}\nSYS $600:PRINT PEEK($501);"OK"`), ' 7 OK');
  assert.equal(scrive('POKE 0,256'), '?ILLEGAL QUANTITY ERROR');
  assert.equal(scrive('PRINT PEEK(-1)'), '?ILLEGAL QUANTITY ERROR');
  assert.equal(scrive('PRINT PEEK(16777216)'), '?ILLEGAL QUANTITY ERROR');
});

test('joystick e paddle si leggono con PEEK, anche mentre il Kernal legge la tastiera', () => {
  const t = new Terminale();
  const legge = () => scrive('PRINT PEEK($DD01);PEEK($DD00) AND 248;PEEK($D419);PEEK($D43A)', t);
  assert.equal(legge(), ' 255  248  255  255 ', 'porte vuote');
  t.m.porte[0].premuti = JOY.SINISTRA | JOY.FUOCO;
  t.m.porte[1].premuti = JOY.SU;
  t.m.porte[0].paddle[0] = 100;
  t.m.porte[1].paddle[1] = 7;
  assert.equal(legge(), ' 235  240  100  7 ');
  assert.equal(esegue('10 T=TI\n20 IF TI<T+10 THEN 20\n30 GET A$:PRINT LEN(A$)', t), ' 0 ', 'nessun tasto fantasma');
});

test('numeri esadecimali', () => {
  assert.equal(vale('$FF;$d020;$FFFFFF;-$10;$0'.toUpperCase()), ' 255  53280  16777215 -16  0 ');
  assert.equal(vale('HEX$(255);" ";HEX$(65535);" ";HEX$(65536);" ";HEX$(0)'), '00FF FFFF 010000 0000');
  assert.equal(vale('VAL("$1F")+VAL("$"+HEX$(4096))'), ' 4127 ');
  assert.equal(esegue('10 A$="X":READ B:PRINT A$;B;$DEF+1;$BEAD:DATA $10'), 'X 16  3568  48813 ');
  assert.equal(vale('$'), '?SYNTAX ERROR');
  assert.equal(vale('$1234567'), '?OVERFLOW ERROR');
  assert.equal(vale('HEX$(-1)'), '?ILLEGAL QUANTITY ERROR');
});

test('DO, LOOP, WHILE, UNTIL, EXIT', () => {
  const programma = `
10 I=0:DO WHILE I<3:PRINT I;:I=I+1:LOOP:PRINT "A"
20 DO:I=I+1:IF I=6 THEN EXIT
30 PRINT I;:LOOP UNTIL I=100:PRINT "B";I
40 DO UNTIL I=0:I=I-1:DO:J=J+1:LOOP WHILE J<5:LOOP:PRINT I;J
50 DO:FOR K=1 TO 5:IF K=3 THEN EXIT:ELSE NEXT:LOOP:PRINT "C";K
60 DO WHILE 0:PRINT "MAI":DO:LOOP
70 PRINT "MAI":LOOP UNTIL 1:PRINT "D"
80 DO:GOSUB 100:LOOP UNTIL N=2:PRINT "E"
90 END
100 N=N+1:DO:EXIT:LOOP:RETURN`.trim();
  const t = new Terminale();
  assert.deepEqual(esegue(programma, t).split('\n'), [' 0  1  2 A', ' 4  5 B 6 ', ' 0  10 ', 'C 3 ', 'D', 'E']);
  assert.equal(scrive('LOOP'), '?LOOP WITHOUT DO ERROR');
  assert.equal(scrive('EXIT'), '?LOOP WITHOUT DO ERROR');
  assert.equal(esegue('10 DO WHILE 0\n20 PRINT'), '?LOOP NOT FOUND ERROR IN 10');
  assert.equal(esegue('10 DO:GOSUB 20\n20 LOOP'), '?LOOP WITHOUT DO ERROR IN 20');
});

test('ELSE appartiene all\'IF più vicino', () => {
  const programma = `
10 FOR A=0 TO 1:FOR B=0 TO 1:PRINT A;B;
20 IF A THEN IF B THEN PRINT "1":ELSE PRINT "2"
30 IF A THEN 50:ELSE 60
40 PRINT "MAI"
50 PRINT "SI";
60 IF A THEN IF B THEN PRINT "X":ELSE PRINT "Y":ELSE PRINT "Z"
70 NEXT B,A`.trim();
  assert.deepEqual(esegue(programma).split('\n'), [' 0  0 Z', ' 0  1 Z', ' 1  0 2', 'SIY', ' 1  1 1', 'SIX']);
});

test('BEGIN e BEND, anche uno dentro l\'altro', () => {
  const blocco = (a: number, b: number) => esegue(`
5 A=${a}:B=${b}
10 IF A THEN BEGIN:PRINT "A1"
20 IF B THEN BEGIN:PRINT "B1"
30 BEND:ELSE BEGIN:PRINT "B0"
40 BEND:PRINT "A2"
50 BEND:ELSE BEGIN
60 PRINT "A0":REM BEND
70 PRINT "BEND":BEND
80 IF A THEN BEGIN:IF B THEN PRINT "B":ELSE PRINT "C":BEND:PRINT "D"
90 PRINT "FINE"`.trim()).split('\n');
  assert.deepEqual(blocco(1, 1), ['A1', 'B1', 'B', 'D', 'FINE']);
  assert.deepEqual(blocco(1, 0), ['A1', 'B0', 'A2', 'C', 'D', 'FINE']);
  assert.deepEqual(blocco(0, 1), ['A0', 'BEND', 'FINE']);
  assert.equal(esegue('10 IF 0 THEN BEGIN\n20 PRINT'), '?BEND NOT FOUND ERROR IN 10');
});

test('modifica del programma e LIST', () => {
  const t = new Terminale();
  assert.equal(scrive('30 PRINT "C"\n10 PRINT "A"\n20 PRINT "B"\n20 PRINT "BB"\n30\n25 :\nLIST', t),
    '10 PRINT "A"\n20 PRINT "BB"\n25 :');
  assert.equal(scrive('LIST 20', t), '20 PRINT "BB"');
  assert.equal(scrive('LIST -20', t), '10 PRINT "A"\n20 PRINT "BB"');
  assert.equal(scrive('LIST 15-', t), '20 PRINT "BB"\n25 :');
  assert.equal(scrive('A=5\n5 REM\nPRINT A', t), ' 0 ', 'una modifica azzera le variabili');
  assert.equal(scrive('64000 PRINT', t), '?SYNTAX ERROR');
  assert.equal(scrive('NEW\nLIST', t), '');
});

test('tutte le parole tornano uguali in LIST, con i token del C64 e del C128', () => {
  const t = new Terminale();
  const parole: [string, ...number[]][] = [
    ['END', 0x80], ['PRINT', 0x99], ['NEW', 0xa2], ['SPC(', 0xa6], ['=', 0xb2], ['MID$', 0xca], ['GO', 0xcb],
    ['HEX$', 0xd2], ['ELSE', 0xd5], ['DO', 0xeb], ['LOOP', 0xec], ['EXIT', 0xed], ['RENUMBER', 0xf8],
    ['UNTIL', 0xfc], ['WHILE', 0xfd], ['BEGIN', 0xfe, 0x18], ['BEND', 0xfe, 0x19],
  ];
  for (const [parola, ...token] of parole) {
    assert.equal(scrive(`1 ${parola}\nLIST`, t), `1 ${parola}`);
    assert.deepEqual([...t.m.ram.subarray(PROGRAMMA + 4, PROGRAMMA + 5 + token.length)], [...token, 0], parola);
  }
  const riga = '1 FOR I=1 TO 2 STEP 3:NEXT:DATA PRINT:INPUT#1,A:GET B$:READ C:LET D=E:IF F THEN GOTO 1';
  assert.equal(scrive(`${riga}\nLIST`, t), riga);
  const testo = '1 PRINT "GOTO":REM PRINT "X":DATA';
  assert.equal(scrive(`${testo}\nLIST`, t), testo);
  assert.equal(t.m.ram.indexOf(0x89, PROGRAMMA) > PROGRAMMA + 40, true, 'tra virgolette restano lettere');
});

test('abbreviazioni con SHIFT', () => {
  const t = new Terminale();
  const casi: [string, string][] = [
    ['?', 'PRINT'], ['Po', 'POKE'], ['Go', 'GOTO'], ['GOs', 'GOSUB'], ['Lo', 'LOAD'], ['LOo', 'LOOP'], ['Ex', 'EXP'],
    ['EXi', 'EXIT'], ['El', 'ELSE'], ['Wh', 'WHILE'], ['Un', 'UNTIL'], ['Be', 'BEGIN'], ['BEn', 'BEND'], ['He', 'HEX$'],
    ['REn', 'RENUMBER'], ['Re', 'READ'], ['Do', 'DO'],
  ];
  for (const [breve, parola] of casi) assert.equal(scrive(`1 ${breve}\nLIST`, t), `1 ${parola}`, breve);
});

test('RENUMBER', () => {
  const programma = `
5 REM GOTO 5
7 IF A THEN 20:ELSE 30
20 ON B GOTO 5, 7 ,30:GOSUB20 : GO TO 30
30 IF C GOTO 7:PRINT "GOTO 5";:RUN 20
40 DATA GOTO 5:ELSE BEGIN:THEN PRINT 5:BEND:GOTO 40`.trim();
  const t = new Terminale();
  assert.equal(scrive(`${programma}\nRENUMBER\nLIST`, t), `
10 REM GOTO 5
20 IF A THEN 30:ELSE 40
30 ON B GOTO 10, 20 ,40:GOSUB30 : GO TO 40
40 IF C GOTO 20:PRINT "GOTO 5";:RUN 30
50 DATA GOTO 5:ELSE BEGIN:THEN PRINT 5:BEND:GOTO 50`.trim());
  assert.equal(scrive('RENUMBER 1000,5,40\nLIST 20-', t).split('\n').map((r) => r.slice(0, 26)).join('\n'),
    '20 IF A THEN 30:ELSE 1000\n30 ON B GOTO 10, 20 ,1000:\n1000 IF C GOTO 20:PRINT "G\n1005 DATA GOTO 5:ELSE BEGI');
  const prima = scrive('LIST', t);
  for (const [comando, errore] of [
    ['RENUMBER 10,10,1000', 'ILLEGAL QUANTITY'], ['RENUMBER 60000,3000', 'LINE NUMBER TOO LARGE'], ['RENUMBER 1,0', 'ILLEGAL QUANTITY'],
  ]) assert.equal(scrive(comando, t), `?${errore} ERROR`);
  assert.equal(scrive('LIST', t), prima, 'dopo un errore il programma è intatto');
  assert.equal(scrive('35 GOTO 77\nRENUMBER', t), '?UNDEF\'D STATEMENT ERROR IN 35');
  assert.equal(scrive('35\nLIST', t), prima);
});

test('programma lungo: inserimenti, salti e RENUMBER', () => {
  const t = new Terminale();
  const righe = Array.from({ length: 300 }, (_, i) => `${i * 2 + 1} ${i < 299 ? `GOTO ${i * 2 + 3}` : 'PRINT "FINE"'}`);
  for (const r of [...righe.filter((_, i) => i % 2), ...righe.filter((_, i) => !(i % 2))]) t.batti(r);
  assert.equal(scrive('RUN', t), 'FINE');
  assert.equal(scrive('RENUMBER 100,3\nRUN\nLIST 990-', t), 'FINE\n991 GOTO 994\n994 GOTO 997\n997 PRINT "FINE"');
});

test('errori: messaggio, riga e stato dopo l\'errore', () => {
  const casi: [string, string][] = [
    ['PRINT 1/0', 'DIVISION BY ZERO'], ['PRINT 1E38*10', 'OVERFLOW'], ['A$=5', 'TYPE MISMATCH'], ['PRINT -"A"', 'TYPE MISMATCH'],
    ['NEXT', 'NEXT WITHOUT FOR'], ['RETURN', 'RETURN WITHOUT GOSUB'], ['READ X', 'OUT OF DATA'], ['GOTO 77', 'UNDEF\'D STATEMENT'],
    ['PRINT FNA(1)', 'UNDEF\'D FUNCTION'], ['CONT', 'CAN\'T CONTINUE'], ['PRINT USR(1)', 'ILLEGAL QUANTITY'],
    ['A$=("A"+("B"+("C"+("D"+"E"))))', 'FORMULA TOO COMPLEX'], ['PRNT', 'SYNTAX'], ['PRINT)', 'SYNTAX'], ['TI=5', 'SYNTAX'],
    ['INPUT A', 'ILLEGAL DIRECT'], ['PRINT CHR$(256)', 'ILLEGAL QUANTITY'], ['PRINT ASC("")', 'ILLEGAL QUANTITY'],
  ];
  for (const [riga, errore] of casi) assert.equal(scrive(riga), `?${errore} ERROR`, riga);
  assert.equal(esegue('10 PRINT "A":PRNT'), 'A\n?SYNTAX ERROR IN 10');
  assert.equal(esegue('10 GOSUB 10'), '?OUT OF MEMORY ERROR IN 10');
  assert.equal(esegue(`10 PRINT ${'('.repeat(100)}1${')'.repeat(100)}`), ' 1 ');
  const t = new Terminale();
  assert.equal(esegue('10 A=5:DEF FNA(X)=FNA(X)+1\n20 PRINT FNA(1)', t), '?OUT OF MEMORY ERROR IN 20');
  assert.equal(scrive('PRINT A', t), ' 5 ', 'le variabili restano');
});

test('RUN/STOP ferma il programma e CONT lo riprende', () => {
  const t = new Terminale();
  t.batti('10 I=I+1:IF I<3000 THEN 10\n20 PRINT "FINE"');
  t.m.tastiera.premi('stop', [posizione('STOP')]);
  assert.equal(scrive('RUN', t), 'BREAK IN 10');
  t.m.tastiera.lascia('stop');
  for (let i = 0; i < 10; i++) { t.m.tastiera.quadro(); }
  assert.equal(scrive('PRINT I<3000', t), '-1 ');
  assert.equal(scrive('CONT', t), 'FINE');
});

test('cartuccia d\'esempio: comandi e funzioni nuove', () => {
  const cartuccia = new Uint8Array(0x10000).fill(0xff);
  cartuccia.set(readFileSync(new URL('dati/esempio.bin', import.meta.url)));
  const t = new Terminale({ cartuccia });
  assert.equal(scrive('PRINT MAX(3,5);MAX(70000,2);MAX(MAX(1,9),MAX(4,8))+1;REV$("ABC"+"DEF")', t), ' 5  70000  10 FEDCBA');
  const programma = '10 PAPER 31:IF MAX(1,2)=1 THEN PRINT "NO":ELSE PAPER $7FFF\n20 A$=REV$(STR$(MAX(12,13))):PRINT A$;LEN(REV$(""))';
  assert.equal(scrive(`${programma}\nLIST`, t), programma);
  assert.equal(scrive('RUN', t), '31  0 ');
  assert.equal(t.m.ppu.palette[8], 0x7fff);
  assert.equal(scrive('PAPER 40000', t), '?ILLEGAL QUANTITY ERROR');
  assert.equal(scrive('MAX(1,2)', t), '?SYNTAX ERROR');
  assert.equal(scrive('PRINT HOME', t), '?SYNTAX ERROR');
  assert.equal(scrive(programma), '', 'senza cartuccia le parole nuove sono testo qualsiasi');
});
