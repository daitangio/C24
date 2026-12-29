# C24

Un computer immaginario del 1988, derivato da un Commodore successivo al C64. Il suo chip video, la PPU ridotta, si ispira alla S-PPU del Super Nintendo. Questo repository contiene le specifiche e, un passo alla volta, l'emulatore.

## La macchina in breve

| Voce | Valore |
| --- | --- |
| CPU | WDC 65C816 a 2,86 MHz |
| Memoria | 1 MB di RAM condivisa con il chip video, 64 KB di ROM |
| Testo | 80×25 celle da 8×8 pixel, caratteri programmabili |
| Sprite | 128, da 8×8 o 32×32, al massimo 32 per linea |
| Audio | 2 SID 8580 in stereo |
| Software | Kernal e BASIC 2.5, compatibile con il BASIC V2 del C64 |

Tutti i dettagli sono in [docs/specifiche.md](docs/specifiche.md).

## Stato

Le specifiche sono alla versione 0.20. L'emulatore cresce un passo alla volta:

- [x] Chip video: testo, sprite e conteggio degli accessi in memoria
- [x] CPU 65C816, mappa della memoria e interrupt
- [x] Kernal minimo: avvio, schermo, tastiera, orologio
- [x] BASIC 2.5
- [x] Registratore a nastro, con `LOAD`, `SAVE` e file di dati
- [x] Due SID 8580, con audio stereo
- [x] Joystick e paddle, anche con un gamepad o dal telefono
- [ ] Cartuccia e PAL completo

Il BASIC 2.5 è il V2 con `DO`/`LOOP`, `ELSE`, `BEGIN`/`BEND`, numeri esadecimali, `RENUMBER` e parole aggiunte dalle cartucce. `SYS $804400` avvia una dimostrazione in linguaggio macchina.

Il nastro usa lo stesso formato del C64: la pagina apre file `.tap` e `.prg` e scarica quelli registrati. `LOAD` corregge un byte rovinato con la seconda copia che `SAVE` scrive sempre. I dispositivi sono 0 tastiera, 1 nastro e 3 schermo; gli altri rispondono `?DEVICE NOT PRESENT ERROR`.

Il SID 1 è a `$D400`, come nel C64, e suona a sinistra; il SID 2 è a `$D420` e suona a destra. Dal BASIC si comandano con `POKE`: [esempi/canone.bas](esempi/canone.bas) fa cantare quattro voci.

Le due porte per joystick e paddle si leggono con `PEEK`: `$DD01` (bit 0-4) per la porta 1 e `$DD00` (bit 3-7) per la 2, dove un contatto chiuso azzera il suo bit; `$D419-$D41A` e `$D439-$D43A` per i paddle. [esempi/muro.bas](esempi/muro.bas) è un gioco che usa l'uno o l'altro. Nella pagina la leva si muove con il dito, il mouse, le frecce e lo spazio, o un gamepad.

## Provarlo

L'emulatore è scritto in TypeScript. Serve Node.js 22.18 o più recente, che esegue i file `.ts` direttamente.

```sh
npm install   # solo la prima volta: installa il compilatore TypeScript
npm start     # costruisce la pagina, poi apri http://localhost:8024
npm test      # controlla i tipi ed esegue i test
npm run build # costruisce solo la pagina, nella cartella dist/
npm run basic -- programma.bas # esegue un programma BASIC nel terminale, senza schermo
```

Un programma si può anche incollare nella pagina. Per esempio [esempi/palline.bas](esempi/palline.bas) muove quattro sprite. Quelli in `esempi/` sono già sul nastro della pagina: dopo averne cambiato uno, `npm run esempi` lo rifà.

Per modificare la ROM serve anche l'assemblatore del progetto [cc65](https://cc65.github.io):

```sh
npm run rom   # assembla i sorgenti in rom/ e riscrive src/rom/rom.ts
```

Per provare la CPU con tutti i 5 milioni di casi pubblici (circa 3 GB):

```sh
git clone https://github.com/SingleStepTests/65816 ../65816
npm run prova-cpu -- ../65816/v1
```

Le 264 differenze che restano sono tutte nel modo emulazione, con l'indirizzamento `(dp,X)`, la pagina diretta non allineata e il puntatore a cavallo di due pagine.

## Struttura

- `docs/specifiche.md`: le specifiche complete
- `src/cpu/`: la CPU 65C816
- `src/chip/`: il chip video, una linea per volta, la scrittura dei suoi formati, la CIA e il SID
- `src/macchina/`: il computer, cioè bus, memoria, interrupt, tastiera, porte dei joystick e registratore, e i file dei nastri
- `src/rom/`: il font, la parte pubblica di Kernal e BASIC, la ROM assemblata
- `src/demo/`: le scene di prova del chip video e i programmi del nastro di esempi
- `src/pagina/`: la pagina, con l'uscita audio e i pannelli di registratore e joystick
- `rom/`: i sorgenti in assembly
  - `kernal.s`: il Kernal, che include `file.s` (canali e file) e `nastro.s` (registratore)
  - `basic.s`: l'interprete, che include `basic-dati.s` (memoria e tabelle), `nuove.s` (le parti nuove del 2.5) e `reali.s` (numeri reali)
  - `prova.s`: la dimostrazione in linguaggio macchina
  - `esempio.s`: una cartuccia che aggiunge quattro parole al BASIC, da usare come modello
- `esempi/`: programmi BASIC
- `strumenti/`: costruzione della pagina e della ROM, nastro di esempi, server locale, BASIC nel terminale, prova completa della CPU
- `test/`: i test. Quelli di `basic`, `kernal`, `nastro`, `c24`, `esempi` e `scene` usano il computer intero, gli altri un componente per volta
- `dist/`: la pagina costruita, non inclusa nel repository

Chi modifica il codice, persona o agente, trova le regole in [AGENTS.md](AGENTS.md).

## Licenza e codice di altri

Il progetto ha licenza [MIT](LICENSE). Usa anche, sempre con licenza MIT:

- la CPU 65C816 di [nes-emu](https://github.com/lmajamaa/nes-emu), Copyright (c) 2019-2026 lmajamaa: [testo della licenza](src/cpu/LICENZA-nes-emu.txt)
- il BASIC 1.1 per 6502 di [Microsoft](https://github.com/microsoft/BASIC-M6502), da cui deriva il BASIC 2.5, Copyright (c) Microsoft Corporation: [testo della licenza](rom/LICENZA-Microsoft-BASIC.txt)
- la CIA 6526 e il SID di [ChronoCoders/C64](https://github.com/ChronoCoders/C64), tradotti da C, Copyright (c) 2026 Altug Tatlisu: [testo della licenza](src/chip/LICENZA-ChronoCoders-C64.txt)
- la lettura e la scrittura dei nastri di [c64util](https://github.com/shayanoh/c64util), adattate: [testo della licenza](src/macchina/LICENZA-c64util.txt)
- un campione delle prove di [SingleStepTests/65816](https://github.com/SingleStepTests/65816), Copyright (c) Thomas Harte et al.: [testo della licenza](test/dati/LICENZA-SingleStepTests.txt)

Il SID diventa un 8580 con le forme d'onda combinate, la risonanza e alcune misure di [jsSID](https://github.com/og2t/jsSID) di Mihaly Horvath (Hermit), con licenza libera (WTF license): [testo](src/chip/LICENZA-jsSID.txt).
