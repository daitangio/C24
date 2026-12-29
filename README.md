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

Il progetto è alla versione 0.13 delle specifiche. L'emulatore è da scrivere, in quest'ordine:

- [ ] Chip video: testo, sprite e conteggio degli accessi in memoria
- [ ] CPU 65C816 e mappa della memoria
- [ ] Kernal minimo, con un font nuovo
- [ ] BASIC 2.5
- [ ] SID, nastro, joystick, cartuccia e PAL

## Struttura

- `docs/`: specifiche
- `src/`: nucleo dell'emulatore, in JavaScript senza dipendenze
- `test/`: test automatici

## Test

Serve Node.js 22 o più recente.

```sh
npm test
```
