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

Le specifiche sono alla versione 0.16. L'emulatore cresce un passo alla volta:

- [x] Chip video: testo, sprite e conteggio degli accessi in memoria
- [x] CPU 65C816, mappa della memoria e interrupt
- [x] Kernal minimo: avvio, schermo, tastiera, orologio
- [ ] BASIC 2.5
- [ ] SID, nastro, joystick, cartuccia e PAL completo

Al posto del BASIC la ROM contiene un segnaposto: legge le righe e conosce solo il comando `DEMO`, che avvia un programma in linguaggio macchina.

## Provarlo

L'emulatore è scritto in TypeScript. Serve Node.js 22.18 o più recente, che esegue i file `.ts` direttamente.

```sh
npm install   # solo la prima volta: installa il compilatore TypeScript
npm start     # costruisce la pagina, poi apri http://localhost:8024
npm test      # controlla i tipi ed esegue i test
npm run build # costruisce solo la pagina, nella cartella dist/
```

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
- `src/chip/`: il chip video, una linea per volta, la scrittura dei suoi formati e la CIA
- `src/macchina/`: il computer, cioè bus, memoria, interrupt e tastiera
- `src/rom/`: il font, la parte pubblica del Kernal e la ROM assemblata
- `src/demo/`: le scene di prova del chip video
- `src/pagina/`: la pagina
- `rom/`: i sorgenti in assembly, cioè `kernal.s`, `pronto.s` (segnaposto del BASIC) e `prova.s` (comando `DEMO`)
- `strumenti/`: costruzione della pagina e della ROM, server locale, prova completa della CPU
- `test/`: i test
- `dist/`: la pagina costruita, non inclusa nel repository

Chi modifica il codice, persona o agente, trova le regole in [AGENTS.md](AGENTS.md).

## Licenza e codice di altri

Il progetto ha licenza [MIT](LICENSE). Usa anche, sempre con licenza MIT:

- la CPU 65C816 di [nes-emu](https://github.com/lmajamaa/nes-emu), Copyright (c) 2019-2026 lmajamaa: [testo della licenza](src/cpu/LICENZA-nes-emu.txt)
- la CIA 6526 di [ChronoCoders/C64](https://github.com/ChronoCoders/C64), tradotta da C, Copyright (c) 2026 Altug Tatlisu: [testo della licenza](src/chip/LICENZA-ChronoCoders-C64.txt)
- un campione delle prove di [SingleStepTests/65816](https://github.com/SingleStepTests/65816), Copyright (c) Thomas Harte et al.: [testo della licenza](test/dati/LICENZA-SingleStepTests.txt)
