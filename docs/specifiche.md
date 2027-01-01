# PPU ridotta: base di conoscenza

Versione 0.20, esportata dal documento di lavoro il 29 dicembre 2026.

## In breve

La PPU ridotta è un chip grafico immaginario ispirato alla S-PPU del Super Nintendo, con una sola modalità: testo 80×25 più 128 sprite. Fa parte del C24, un computer derivato da un Commodore successivo al C64, con CPU WDC 65C816, 1 MB di RAM e 64 KB di ROM, espandibile a 8 MB. È un design di massima, versione 0.20: i conti tornano sulla carta, e chip video, CPU, Kernal, BASIC, nastro e suono girano in un emulatore. Mancano ancora i joystick.

I componenti devono essere d’epoca: la prima data possibile è il 1988. Il prossimo passo è il resto della macchina: joystick e paddle.

## Specifiche attuali (v0.20)

Il chip mostra 80×25 caratteri su 640×200 pixel, con 128 sprite sovrapposti che usano gli stessi pixel del testo.

| Voce                    | Valore                                                                                                     |
| ----------------------- | ---------------------------------------------------------------------------------------------------------- |
| CPU                     | WDC 65C816 a 2,86 MHz                                                                                      |
| RAM e ROM               | 1 MB di RAM, 64 KB di ROM da 200 ns in uno spazio da 8 MB                                                  |
| Software in ROM         | Kernal e BASIC 2.5, compatibile con il V2 del C64                                                          |
| Cartuccia               | ROM da 64 KB a 4 MB, avviata dal Kernal                                                                    |
| Nastro                  | Porta identica a quella del C64                                                                            |
| Uscite video            | RGB analogico su DB9, composito monocromatico                                                              |
| Audio                   | 2 SID 8580 in stereo, 6 voci                                                                               |
| Comandi                 | Tastiera con matrice del C64, 2 porte joystick                                                             |
| Testo                   | 80×25 celle da 8×8 pixel, caratteri programmabili                                                          |
| Clock                   | Quarzo a 28,636 MHz, pixel a 14,318 MHz (910 cicli per linea), CPU a 2,86 MHz. In PAL la CPU va a 2,84 MHz |
| Quadro                  | 200 linee visibili. NTSC: 262 linee a 60 Hz. PAL: 312 linee a 50 Hz                                        |
| Sprite                  | 128, al massimo 32 per linea, di cui 30 da 32×32                                                           |
| Dimensioni degli sprite | 8×8 o 32×32, scelte sprite per sprite                                                                      |
| Colori                  | 8 palette per il testo e 8 per gli sprite, da 8 colori a 15 bit                                            |
| Trasparenza             | Colore 0 degli sprite, quindi 7 visibili                                                                   |
| Memoria                 | Finestra da 64 KB nella RAM condivisa con la CPU, in uno spazio a 24 bit                                   |
| Bus dati                | 32 bit per il chip, 8 bit per la CPU                                                                       |
| Memoria interna         | Tabella sprite 768 byte, palette 240 byte, buffer di linea 960 byte, buffer di mappa 320 byte              |
| Collisione              | Un flag unico, tra sprite e sprite                                                                         |

### Schema a blocchi

*Schema: CPU e chip usano la RAM a turno, con 182 accessi ciascuno per linea (schema a blocchi del chip video · versione 0.20)*

Chip\
CPU 65C816 · scrive grafica e registri\
RAM condivisa da 1 MB: finestra da 64 KB · mappa, caratteri, tabella sprite, immagini\
Registri · 12, da \$00 a \$0B\
Accesso alla memoria: 182 letture da 32 bit per linea · banco (8 bit) + offset (16 bit) = indirizzo a 24 bit\
Testo · 80 celle per linea, buffer da 2 righe di mappa · carattere, palette, flip, priorità\
Sprite · tabella interna: 128 sprite da 6 byte · carica fino a 32 per linea, 30 se da 32×32\
Priorità · sceglie testo o sprite per ogni pixel · in base al bit della cella\
Due buffer di linea · 640 × 6 bit ciascuno, usati a turno · qui si rileva la collisione\
Palette · 16 da 8 colori, 15 bit per colore\
Uscita video · 640×200, RGB, 60 Hz NTSC o 50 Hz PAL

CPU e chip hanno 182 accessi ciascuno per linea. Testo e sprite si uniscono solo nel blocco di priorità, prima della palette.

## Memoria e formati dei dati

### Mappa della memoria (proposta)

Bastano i 2 bit più alti dell’indirizzo per distinguere ROM interna, cartuccia e resto. La RAM occupa i primi 16 banchi.

| Indirizzi           | Contenuto                                | Dimensione |
| ------------------- | ---------------------------------------- | ---------- |
| `$00:0000-$0F:FFFF` | RAM condivisa                            | 1 MB       |
| `$10:0000-$3F:FFFF` | Libero                                   | 3 MB       |
| `$40:0000-$7F:FFFF` | Cartuccia ROM                            | 4 MB       |
| `$80:0000-$FF:FFFF` | Spazio per la ROM interna, 64 KB montati | 8 MB       |

Nel banco `$00` la CPU vede l’I/O in `$D000-$DFFF` e 8 KB di ROM in `$E000-$FFFF`, perché il 65C816 legge da lì i vettori di interrupt. Il resto del banco resta RAM, necessaria per stack e pagina diretta.

Il chip legge solo la RAM, quindi la finestra può stare in uno qualsiasi dei 16 banchi da `$00` a `$0F`. Il registro di banco resta da 8 bit, quindi la RAM si può espandere senza cambiare il chip.

### Uso della RAM (proposta)

| Banchi    | Uso                                                                         | Dimensione |
| --------- | --------------------------------------------------------------------------- | ---------- |
| `$00`     | Sistema: pagina diretta, stack, variabili del Kernal                        | 64 KB      |
| `$01`     | Finestra video predefinita                                                  | 64 KB      |
| `$02`     | Programma BASIC                                                             | 64 KB      |
| `$03`     | Variabili e stringhe del BASIC                                              | 64 KB      |
| `$04-$0E` | Dati, linguaggio macchina e altre finestre video                            | 704 KB     |
| `$0F`     | Area di lavoro del BASIC, solo durante la pulizia delle stringhe e RENUMBER | 64 KB      |

### Indirizzamento

Il chip vede una finestra da 64 KB, rilocabile a passi di 64 KB in uno spazio da 16 MB. L’indirizzo a 24 bit è formato dal banco (8 bit, registro `$03`) seguito dall’offset (16 bit). Un nuovo banco vale dal VBlank successivo, quindi si può sostituire tutta la grafica in una volta.

### Contenuto della finestra

| Area                  | Calcolo                       | Byte               |
| --------------------- | ----------------------------- | ------------------ |
| Mappa del testo       | 80 × 25 × 2                   | 4.000              |
| Caratteri             | 256 × 32                      | 8.192              |
| Tabella sprite        | 128 × 6                       | 768                |
| Immagini degli sprite | 136 da 32×32 (384 byte l’una) | 52.576 disponibili |

La posizione di mappa, caratteri e tabella sprite si sceglie con i registri di offset, a multipli di 4.

### Pixel

Ogni pixel usa 3 bit, quindi 8 pixel occupano 3 byte. Nei caratteri e negli sprite 8×8 ogni riga è allineata a 4 byte, così si legge in un solo accesso: l’immagine occupa 32 byte e il quarto byte di ogni riga resta libero. Una 32×32 ne occupa 384, in righe consecutive da 12 byte, cioè 3 accessi per riga.

### Cella di testo (16 bit)

| Campo                 | Bit |
| --------------------- | --- |
| Carattere             | 8   |
| Palette               | 3   |
| Flip orizzontale      | 1   |
| Flip verticale        | 1   |
| Priorità sugli sprite | 1   |
| Liberi                | 2   |

### Sprite (6 byte)

| Parola | Contenuto                                                                         |
| ------ | --------------------------------------------------------------------------------- |
| 0      | X (10 bit), dimensione (1), flip orizzontale (1), flip verticale (1), palette (3) |
| 1      | Y (8 bit), liberi (8)                                                             |
| 2      | Offset dell’immagine (16 bit), multiplo di 4                                      |

## Tempi per linea e accessi in memoria

CPU e chip si alternano sulla RAM a ogni mezzo ciclo, quindi nessuno dei due aspetta l’altro. Con la CPU a 2,86 MHz, ogni linea offre 182 accessi alla CPU e 182 al chip, da circa 175 ns l’uno. È la velocità dell’[Apple IIGS](https://en.wikipedia.org/wiki/Apple_IIGS) del 1986, che usa la stessa CPU.

1. **PHI2 basso:** il chip legge 32 bit dalla RAM. Intanto la CPU emette il numero di banco sul bus dati, che va isolato con un latch e un transceiver.
2. **PHI2 alto:** la CPU legge o scrive 8 bit, cioè uno dei 4 byte della parola.

Nel caso peggiore, una linea con 30 sprite da 32×32 e 2 da 8×8, il chip usa tutti i suoi 182 accessi. La CPU non si ferma mai.

| Uso                | Calcolo                      | Accessi |
| ------------------ | ---------------------------- | ------- |
| Mappa del testo    | 40 accessi divisi su 8 linee | 5       |
| Caratteri          | 80 × 1                       | 80      |
| Sprite 32×32       | 30 × 3                       | 90      |
| Sprite 8×8         | 2 × 1                        | 2       |
| Refresh della DRAM | 5 righe                      | 5       |
| Totale             | 910 cicli / 5                | 182     |

Il chip legge in anticipo la riga di testo successiva, 5 accessi per linea, e la conserva in un buffer da due righe (320 byte). Agli sprite restano 92 accessi per linea: 3 per ogni sprite da 32×32 e 1 per ogni sprite da 8×8.

La RAM deve completare un accesso ogni 174,6 ns. La DRAM da 85 ns ne richiede 165, quindi il margine è di 9,6 ns.

Nelle 62 linee di VBlank il chip ha 11.284 accessi. Ne usa 192, poco più di una linea, per copiare al suo interno la tabella sprite, 310 per il refresh, 40 per la prima riga di testo e fino a 92, nell’ultima linea, per gli sprite della prima linea visibile. Ne restano almeno 10.650.

L’HBlank offre 54 accessi, mentre gli sprite ne chiedono fino a 92. Per questo si caricano anche nei 48 turni liberi della parte visibile, in un secondo buffer: uno si riempie mentre l’altro va a schermo.

### Generazione dei clock

La frequenza più alta da generare è 28,636 MHz, cioè 10 volte la CPU e 2 volte i pixel. Basta un quarzo con alcuni divisori, senza moltiplicatori: è la stessa frequenza del [clock principale dell’Amiga NTSC](https://discmaster.textfiles.com/view/18/Amiga%20Developer%20CD%20v2.1.iso/Reference/Amiga_Mail_Vol2/Archives/Plain/jf90.lha/GenlokXII-26.ascii).

| Segnale   | Frequenza  | Multiplo della CPU | Come si ottiene |
| --------- | ---------- | ------------------ | --------------- |
| Quarzo    | 28,636 MHz | 10                 | Oscillatore     |
| Pixel     | 14,318 MHz | 5                  | Quarzo / 2      |
| CPU       | 2,864 MHz  | 1                  | Quarzo / 10     |
| SID e CIA | 1,023 MHz  | 1 / 2,8            | Quarzo / 28     |

Per i segnali della DRAM il chip usa entrambi i fronti del quarzo, con passi da 17,5 ns. In ogni turno da 10 passi RAS resta basso per 5 (87,3 ns, minimo 85) e alto per 5 (87,3 ns, minimo 70). Il margine più stretto è di 2,3 ns, quindi il clock deve avere un ciclo utile molto vicino al 50%.

## Registri

Bastano 12 registri da 8 bit, perché la CPU scrive mappa, caratteri e sprite direttamente in memoria. La base proposta è `$00:D000`, dove il C64 ha il chip video; la tabella indica la distanza dalla base.

| Registro  | Funzione                                                                                        |
| --------- | ----------------------------------------------------------------------------------------------- |
| `$00`     | Controllo: video, sprite, interrupt, nono bit della linea di interrupt                          |
| `$01`     | Stato: VBlank, troppi sprite sulla linea, collisione, PAL o NTSC, nono bit della linea corrente |
| `$02`     | Linea corrente / interrupt di linea, 8 bit bassi                                                |
| `$03`     | Banco: 8 bit alti dell’indirizzo                                                                |
| `$04-$05` | Offset della mappa del testo                                                                    |
| `$06-$07` | Offset dei caratteri                                                                            |
| `$08-$09` | Offset della tabella sprite                                                                     |
| `$0A-$0B` | Indirizzo e dati delle palette                                                                  |

### Dettagli usati dall’emulatore (proposta)

| Bit | Controllo `$00`                   | Stato `$01`                   |
| --- | --------------------------------- | ----------------------------- |
| 0   | Video acceso                      | VBlank                        |
| 1   | Sprite accesi                     | Troppi sprite sulla linea     |
| 2   | Interrupt di VBlank               | Collisione                    |
| 3   | Interrupt di linea                | PAL                           |
| 4   | Nono bit della linea di interrupt | Nono bit della linea corrente |

- **Stato:** la lettura azzera i flag di troppi sprite e collisione e le richieste di interrupt.
- **Palette:** `$0A` è l’indirizzo in byte, da 0 a 255, e avanza da solo a ogni scrittura in `$0B`. Un colore occupa 2 byte, con il rosso nei 5 bit bassi, poi verde e blu.
- **Preparazione del quadro:** le ultime 4 linee di VBlank copiano la tabella sprite (2 linee), leggono la prima riga di testo e caricano gli sprite della prima linea. Un programma può quindi aggiornare la tabella per quasi tutto il VBlank.
- **Oltre il limite:** il chip salta gli sprite che non ci stanno e continua a cercarne di più piccoli. Quelli fuori dallo schermo in orizzontale non contano.
- **Accensione:** una tabella sprite piena di zeri mostra 128 sprite nell’angolo in alto a sinistra, quindi il Kernal deve nasconderli prima di accendere il video.

Altri dettagli riguardano la CPU e la mappa della memoria:

- **Interrupt:** arrivano all’inizio della linea, che comincia con l’HBlank. La CPU ha 54 cicli per cambiare i registri prima che la linea diventi visibile.
- **ROM interna:** il chip da 64 KB si ripete in tutti i banchi `$80-$FF`, perché la decodifica guarda un solo bit.
- **RAM sotto la ROM:** in `$00:E000-$FFFF` le scritture della CPU arrivano alla RAM, come nel C64, ma le letture danno la ROM. Il chip video vede la RAM.
- **Banchi vuoti:** si legge il numero del banco, che la CPU ha appena messo sul bus dati. Senza cartuccia la firma `CART` quindi non può comparire.

## ROM, Kernal e BASIC

La ROM contiene per ora il Kernal e il BASIC 2.5. Con il font stanno in un solo banco da 64 KB, quindi si monta un solo chip. Il resto degli 8 MB è solo spazio di indirizzi, per usi futuri.

La ROM è da 200 ns, come quella della cartuccia. A 2,86 MHz un ciclo della CPU dura 349 ns: ne restano 149 per l’uscita dell’indirizzo, la decodifica e la lettura dei dati. I tempi della CPU vanno verificati sulla scheda tecnica d’epoca.

### Disposizione nel banco `$80` (proposta)

| Indirizzi        | Contenuto             | Dimensione |
| ---------------- | --------------------- | ---------- |
| `$80:0000-$3FFF` | BASIC                 | 16 KB      |
| `$80:4000-$43FF` | Font, 1 bit per pixel | 1 KB       |
| `$80:4400-$BFFF` | Libero                | 31 KB      |
| `$80:C000-$FFFF` | Kernal                | 16 KB      |

Le dimensioni sono limiti di progetto. Oggi il BASIC occupa 11,4 KB e il Kernal 5,8. Nello spazio libero c’è una dimostrazione in linguaggio macchina da circa 10 KB, che si avvia con `SYS $804400`.

### Kernal

- **Avvio:** imposta i registri video, espande il font da 1 a 3 bit per pixel e lo copia in RAM, perché il chip non legge la ROM.
- **Banco 0:** gli ultimi 8 KB sono visibili anche in `$00:E000-$FFFF`.
- **Vettori e jump table:** i [vettori nativi del 65C816](https://snes.nesdev.org/wiki/CPU_vectors) restano in `$FFE4-$FFEF`. La jump table non segue quella del C64. Proposta: 64 voci da 4 byte in `$00:FE00-$FEFF`, da chiamare con `JSL` da qualsiasi banco.

#### Routine (proposta)

Ogni voce si chiama con `JSL` e con registri da 8 o 16 bit. Conserva tutti i registri, tranne quelli in cui restituisce un valore. Le voci libere tornano con C = 1. Anche le voci dei file in caso di errore danno C = 1, con in A il numero del messaggio del BASIC, oppure 0 se si è premuto RUN/STOP.

| Indirizzo | Nome     | Funzione                                                                                                       |
| --------- | -------- | -------------------------------------------------------------------------------------------------------------- |
| `$FE00`   | `CINT`   | Rimette schermo, font, palette e sprite come all’accensione                                                    |
| `$FE04`   | `IOINIT` | Prepara CIA, SID e tastiera e avvia l’interrupt a 60 Hz                                                        |
| `$FE08`   | `RESTOR` | Rimette i vettori in RAM                                                                                       |
| `$FE0C`   | `CHROUT` | Scrive il carattere in A sullo schermo, o nel file scelto con CHKOUT                                           |
| `$FE10`   | `CHRIN`  | Fa scrivere una riga, poi la restituisce in A un carattere per volta. L’ultimo è 13. Dopo CHKIN legge dal file |
| `$FE14`   | `GETIN`  | Toglie un tasto dal buffer. Dà A = 0 se è vuoto                                                                |
| `$FE18`   | `STOP`   | Dà Z = 1 se RUN/STOP è premuto                                                                                 |
| `$FE1C`   | `STROUT` | Scrive il testo all’indirizzo A del banco X, fino a uno zero                                                   |
| `$FE20`   | `PLOT`   | Porta il cursore alla riga X e alla colonna Y. Con C = 1 le legge                                              |
| `$FE24`   | `CURSOR` | Accende il cursore. Con A = 0 lo spegne                                                                        |
| `$FE28`   | `COLOR`  | Mette il colore A nella voce X della palette. Con X = 128 cambia lo sfondo                                     |
| `$FE2C`   | `RDTIM`  | Legge l’orologio in sessantesimi di secondo: 16 bit bassi in A, il resto in X                                  |
| `$FE30`   | `SETTIM` | Regola l’orologio                                                                                              |
| `$FE34`   | `SETLFS` | Sceglie file A, dispositivo X e indirizzo secondario Y                                                         |
| `$FE38`   | `SETNAM` | Sceglie il nome: A caratteri all’indirizzo X del banco Y                                                       |
| `$FE3C`   | `SETMSG` | Con A = 0 toglie i messaggi, tranne quelli che chiedono di premere un tasto                                    |
| `$FE40`   | `READST` | Dà in A lo stato, con gli stessi bit di ST                                                                     |
| `$FE44`   | `OPEN`   | Apre il file di SETLFS e SETNAM                                                                                |
| `$FE48`   | `CLOSE`  | Chiude il file A                                                                                               |
| `$FE4C`   | `CHKIN`  | Fa leggere CHRIN e GETIN dal file X                                                                            |
| `$FE50`   | `CHKOUT` | Fa scrivere CHROUT nel file X                                                                                  |
| `$FE54`   | `CLRCHN` | Torna a tastiera e schermo                                                                                     |
| `$FE58`   | `CLALL`  | Come CLRCHN, e dimentica i file aperti                                                                         |
| `$FE5C`   | `LOAD`   | Carica all’indirizzo X del banco Y e vi restituisce la fine. Con A = 1 confronta soltanto                      |
| `$FE60`   | `SAVE`   | Registra i byte da A a X, escluso, del banco Y                                                                 |

#### Memoria e interrupt (proposta)

- **Banco** `$00`**:** il Kernal ha una sua pagina diretta in `$0200-$02FF`, i vettori e l’elenco dei file aperti in `$0300-$033F` e il buffer del nastro in `$0340-$03FF`. Lo stack scende da `$1FFF`. La pagina zero resta al BASIC e ai programmi. Il byte `$0200` ha il bit 7 a 1 mentre RUN/STOP è premuto: basta leggerlo, senza chiamare `STOP`.
- **Banco** `$01`**:** mappa in `$0000`, caratteri in `$1000`, tabella sprite in `$3000`, immagini da `$3400`. Tra la mappa e i caratteri, in `$0FA0-$0FFF`, il nastro annota i byte sbagliati.
- **Vettori in RAM:** 3 byte ciascuno, nell’ordine IRQ, NMI, BRK, `CHROUT`, `CHRIN`, `GETIN`, `STOP` per il Kernal e `ERROR`, `MAIN`, `CRUNCH`, `LIST`, `GONE`, `EVAL`, `USR` per il BASIC. Gli interrupt ci passano prima di salvare i registri, così un interrupt di linea può ancora agire nell’HBlank. Segue, in `$032A`, il puntatore alla tabella delle estensioni del BASIC.
- **60 Hz:** il timer A della CIA 1 dà 60 interrupt al secondo in NTSC e in PAL, per orologio, cursore e tastiera. I flag del chip video, come la collisione, restano ai programmi.
- **RUN/STOP con RESTORE:** rimette a posto il Kernal e torna al BASIC senza toccare il programma. `BRK` fa lo stesso.

#### Schermo e tastiera (proposta)

- **Codici:** quelli del C64 per lettere, movimenti, colori, inverso, DEL e INST. Tra virgolette i controlli si vedono, come nel C64.
- **Minuscole:** SHIFT con una lettera dà la minuscola, con i codici da 193 a 218. Nel C64 all’accensione dà un semigrafico. C= con SHIFT scambia maiuscole e minuscole.
- **Glifi:** sono 128, cioè ASCII, 27 semigrafici e 6 accentate. Quelli da 128 a 255 sono gli stessi in inverso, per il cursore e RVS ON.
- **Colori:** le palette di testo sono 8, quindi i 16 codici di colore del C64 danno 8 tinte.
- **Righe:** un testo può occupare due righe dello schermo, cioè 160 caratteri.
- **Tasti aggiunti:** C= con `.` `,` `/` `:` `;` `=` dà è à é ì ò ù. CTRL con `,` `.` `/` `-` `*` dà i segni ASCII che mancano sulla tastiera del C64.

### BASIC

Il BASIC 2.5 è il BASIC V2 del C64 più 10 parole nuove. È nella ROM dell’emulatore. Sono decisi la compatibilità con il V2, i numeri reali, i nuovi controlli con blocchi `BEGIN`/`BEND`, i numeri esadecimali, `RENUMBER`, gli indirizzi a 24 bit, i due banchi di memoria e le estensioni su cartuccia. Gli altri dettagli sono proposte da confermare.

#### Parole nuove

| Parola     | Token     | Uso                                                |
| ---------- | --------- | -------------------------------------------------- |
| `DO`       | `$EB`     | Inizia un ciclo, con `WHILE` o `UNTIL` facoltativi |
| `LOOP`     | `$EC`     | Chiude il ciclo, con `WHILE` o `UNTIL` facoltativi |
| `EXIT`     | `$ED`     | Esce subito dal ciclo                              |
| `WHILE`    | `$FD`     | Ripete finché la condizione è vera                 |
| `UNTIL`    | `$FC`     | Ripete finché la condizione è falsa                |
| `ELSE`     | `$D5`     | Alternativa di `IF`                                |
| `BEGIN`    | `$FE $18` | Apre un blocco di più righe dopo `THEN` o `ELSE`   |
| `BEND`     | `$FE $19` | Chiude il blocco                                   |
| `HEX$`     | `$D2`     | Converte un numero in testo esadecimale            |
| `RENUMBER` | `$F8`     | Rinumera il programma                              |

I token sono quelli dei [BASIC 3.5 e 7.0](https://www.commodore.ca/manuals/funet/cbm/programming/cbm-basic-tokens.txt), usati da Plus/4 e C128; BEGIN e BEND esistono solo nel 7.0. Restano anche tutti i 76 token del V2, da $80 a $CB.

```
10 DO
20 INPUT A
30 IF A<0 THEN BEGIN
40 PRINT "NEGATIVO"
50 BEND: ELSE BEGIN
60 PRINT HEX$(A), SQR(A)
70 BEND
80 LOOP UNTIL A=0
```

#### Regole

- **Numeri:** come nel V2, reali da 5 byte, interi a 16 bit con `%` e stringhe con `$`.
- **IF su una riga:** `IF … THEN … : ELSE …`. `ELSE` appartiene all’`IF` più vicino sulla stessa riga.
- **IF a blocco:** `IF … THEN BEGIN … BEND`, [come nel C128](https://www.manualslib.com/manual/826608/Commodore-128.html?page=248). `ELSE` va sulla stessa riga di `BEND`, dopo i due punti, e può aprire un altro blocco. Le altre istruzioni sulla riga di `BEND` si eseguono solo se la condizione è vera.
- **Esadecimali:** le costanti come `$D020` valgono in ogni espressione, fino a `$FFFFFF`. Anche `VAL` le accetta. Le cifre dopo `$` non diventano token, altrimenti `$DEF0` conterrebbe la parola `DEF`. Serve uno spazio tra la costante e una parola che comincia con una lettera da A a F.
- **Indirizzi:** `PEEK`, `POKE`, `WAIT` e `SYS` accettano 24 bit. Sotto 65536 indicano il banco `$00`, come nel V2, quindi `BANK` non serve più.
- **RENUMBER:** `RENUMBER inizio, passo, da riga`, con valori predefiniti 10, 10 e prima riga. Aggiorna `GOTO`, `GOSUB`, `THEN`, `ELSE`, `RUN` e `ON`. Se una riga citata non esiste, segnala l’errore e non modifica nulla.
- **Memoria:** programma nel banco `$02`, variabili e stringhe nel banco `$03`, 64 KB ciascuno. I puntatori restano a 16 bit, quindi il codice è compatto e veloce.
- **Spazio per il linguaggio macchina:** il BASIC non tocca la pagina zero da `$80`, `$00:0400-$11FF`, `$03:0000-$00FF` e i banchi da `$04` a `$0E`.
- **SYS:** il programma parte con registri a 16 bit, pagina diretta e banco dati 0. Torna al BASIC con `RTL`.
- **Periferiche:** i dispositivi sono 0 tastiera, 1 nastro e 3 schermo; gli altri danno `?DEVICE NOT PRESENT ERROR`. I comandi per i file, da `LOAD` a `GET#`, funzionano come nel V2.
- **LOAD:** i programmi BASIC vanno nel banco `$02`, anche quelli registrati con un C64. Dentro un programma, `LOAD` avvia quello nuovo e conserva le variabili.
- **Linguaggio macchina da nastro:** `LOAD "NOME",1,1` lo mette nel banco `$00` all’indirizzo scritto sul nastro, ma solo in `$0400-$11FF` o `$2000-$CFFF`. Altrove dà `?OUT OF MEMORY ERROR`.
- **Errori nuovi:** 31 `LOOP WITHOUT DO`, 32 `LOOP NOT FOUND`, 33 `BEND NOT FOUND`, 34 `LINE NUMBER TOO LARGE`.
- **Velocità:** nell’emulatore il Creative Computing Benchmark dura 41 secondi, contro 1 minuto e 53 [del C64](https://awesome.ecosyste.ms/projects/github.com%2Frprouse%2F8bit-benchmarks), e dà lo stesso errore numerico, circa 0,00104. Una cache fuori dal testo ricorda le destinazioni dei salti e la pulizia delle stringhe ha tempo lineare.

#### Compatibilità con i programmi del C64

- **Formato:** righe e token sono gli stessi, quindi i programmi V2 si caricano da nastro senza conversione.
- **Girano:** i programmi che usano solo il BASIC, anche con `POKE` al SID, che sta allo stesso indirizzo `$D400`.
- **Non girano:** quelli che usano `POKE` su VIC-II, memoria dello schermo o pagina zero, e quelli che chiamano linguaggio macchina con `SYS`.
- **Nomi:** le 10 parole nuove non si possono più usare come variabili nelle righe digitate, per esempio `DO=5`.

#### Spazio nei 16 KB

| Parte                                         | Byte       |
| --------------------------------------------- | ---------- |
| Interprete e funzioni del V2                  | 6.916      |
| Numeri reali                                  | 2.582      |
| `DO`, `LOOP`, `EXIT`, `ELSE`, `BEGIN`, `BEND` | 435        |
| `RENUMBER`                                    | 644        |
| File e nastro                                 | 450        |
| Estensioni su cartuccia                       | 287        |
| Pulizia delle stringhe                        | 173        |
| Esadecimali                                   | 143        |
| **Totale**                                    | **11.630** |
| Libero                                        | 4.754      |

Sono misure sulla ROM dell’emulatore. Mancano comandi per sprite e suono: si usano `POKE` o una cartuccia.

## Cartuccia di espansione

La cartuccia contiene da 64 KB a 4 MB di ROM e occupa i banchi `$40-$7F`. All’accensione il Kernal cerca una firma e, se la trova, le cede il controllo.

### Contenuto

| Indirizzo        | Contenuto                        |
| ---------------- | -------------------------------- |
| `$40:0000-$0003` | Firma `CART` (`$43 $41 $52 $54`) |
| `$40:0004`       | Prima istruzione del programma   |

Le dimensioni sono potenze di 2: 64, 128, 256 e 512 KB, 1, 2 e 4 MB. Le cartucce più piccole di 4 MB si ripetono da sole nello spazio libero, quindi la firma resta sempre in `$40:0000`.

### Avvio

1. Il Kernal inizializza CPU, RAM, chip video e vettori del BASIC.
2. Legge i 4 byte in `$40:0000`.
3. Se trova la firma, esegue `JSL $40:0004`.
4. Se la firma manca, o se la cartuccia termina con `RTL`, avvia il BASIC.

```
    REP #$30        ; registri a 16 bit
    LDA $400000
    CMP #$4143      ; "CA"
    BNE BASIC
    LDA $400002
    CMP #$5452      ; "RT"
    BNE BASIC
    JSL $400004     ; controllo alla cartuccia
BASIC:
```

La cartuccia parte in modo nativo, con registri a 16 bit, interrupt disabilitati e schermo spento. Può usare le routine del Kernal.

### Estensioni del BASIC (proposta)

Una cartuccia può aggiungere fino a 128 parole al BASIC, come faceva il Super Expander, ma con meno codice: basta una tabella.

1. La cartuccia parte con la solita firma e chiama la routine `EXTEND` del BASIC, indicando l’indirizzo della propria tabella.
2. Termina con `RTL` e il BASIC si avvia con le parole nuove.
3. Il BASIC le riconosce, le mostra con `LIST` e chiama le routine della cartuccia.

- **Tabella:** numero dei comandi e numero delle funzioni, 1 byte ciascuno; indirizzo di ogni routine, 3 byte; nomi nel formato del V2, con il bit 7 a 1 nell’ultima lettera, chiusi da uno zero.
- **Token:** ogni parola occupa 2 byte, `$FE` seguito da un numero tra `$80` e `$FF`. I numeri più bassi restano al BASIC, che usa `$18` e `$19` per `BEGIN` e `BEND`. Il Super Expander usava [`$CC-$DD`](https://www.commodore.ca/manuals/funet/cbm/programming/cbm-basic-tokens.txt), che qui si scontrerebbero con `HEX$` ed `ELSE`.
- **THEN:** nel C64 una parola nuova subito dopo `THEN` [dava errore](https://en.wikipedia.org/wiki/Super_Expander_64), perché lì il BASIC non passava dai vettori. Qui `THEN` ed `ELSE` usano la stessa strada degli altri comandi.
- **Vettori:** restano in RAM anche quelli del V2, per le estensioni più complesse. Il Kernal li imposta prima di cercare la cartuccia.
- **Registri:** le routine partono con registri a 8 bit, pagina diretta 0 e banco dati `$03`, e devono restituirli così. In A c’è il carattere che segue la parola. Tornano con `RTL` dopo aver letto i loro argomenti.
- **Senza cartuccia:** il programma resta in memoria, ma `LIST` salta le parole nuove ed eseguirle dà `?SYNTAX ERROR`.

Il BASIC offre alle cartucce queste routine, da chiamare con `JSL`. [Un esempio completo](https://github.com/daitangio/C24/blob/main/rom/esempio.s) aggiunge due comandi e due funzioni.

| Indirizzo  | Nome     | Funzione                                                                            |
| ---------- | -------- | ----------------------------------------------------------------------------------- |
| `$80:0000` | `COLD`   | Avvio a freddo, per il Kernal                                                       |
| `$80:0004` | `WARM`   | Ritorno a READY, per il Kernal                                                      |
| `$80:0008` | `EXTEND` | Riceve la tabella delle parole: indirizzo in A, banco in X                          |
| `$80:000C` | `CHRGET` | Passa al carattere successivo e lo dà in A                                          |
| `$80:0010` | `CHRGOT` | Dà di nuovo in A il carattere attuale                                               |
| `$80:0014` | `FRMEVL` | Calcola un’espressione. A = 0 se è un numero, 255 se è una stringa                  |
| `$80:0018` | `FRMNUM` | Calcola un’espressione numerica                                                     |
| `$80:001C` | `GETBYT` | Calcola un’espressione da 0 a 255 e la dà in X                                      |
| `$80:0020` | `GETADR` | Dà il risultato come intero a 24 bit: A basso, Y medio, X alto                      |
| `$80:0024` | `SYNCHR` | Pretende il carattere in A, per esempio una parentesi, e lo supera                  |
| `$80:0028` | `PTRGET` | Legge il nome di una variabile e ne dà l’indirizzo nel banco `$03`: A basso, Y alto |
| `$80:002C` | `GETSTR` | Dà la stringa calcolata: lunghezza in A, indirizzo in X e Y                         |
| `$80:0030` | `PUTNUM` | Restituisce un intero: A basso, Y medio, X alto                                     |
| `$80:0034` | `PUTSTR` | Restituisce il testo del banco `$03` in A e Y, chiuso da uno zero                   |
| `$80:0038` | `ERROR`  | Ferma il programma con l’errore numero X                                            |

### Hardware

- **Segnali:** 22 linee di indirizzo, 8 di dati, selezione, lettura e alimentazione, circa 38 contatti in tutto.
- **ROM:** da 200 ns o più veloce. Fino a 512 KB basta un chip; oltre, serve un piccolo decodificatore. Per 4 MB servono 8 chip da 4 Mbit, già presenti nel [catalogo Toshiba del 1987](http://bitsavers.trailing-edge.com/components/toshiba/_dataBook/1987_Toshiba_MOS_Memory.pdf).
- **Grafica:** il chip video legge solo la RAM, quindi anche la grafica va copiata.
- **Inserimento:** solo a computer spento.

## Periferiche e standard video

Il computer ha una porta nastro identica a quella del C64, un’uscita RGB analogica, una composita monocromatica, due SID in stereo, la tastiera e due porte joystick. Esiste in versione NTSC e PAL; dove non è indicato, i valori sono NTSC.

*Schema: La RAM dipende dal chip video, tutto il resto dal bus della CPU (schema del computer · versione 0.20)*

CPU 65C816 · 2,86 MHz\
ROM interna · 64 KB: Kernal e BASIC\
Cartuccia · da 64 KB a 4 MB\
Bus della CPU: indirizzi a 24 bit, dati a 8 bit\
Chip video · testo 80×25 e 128 sprite · controlla la RAM condivisa\
2 CIA 6526 · nastro e comandi · a 1,023 MHz\
2 SID 8580 · 3 voci ciascuno · a 1,023 MHz\
RAM · 1 MB, bus da 32 bit\
Uscita video · RGB e composito\
Nastro e comandi · tastiera, 2 joystick\
Audio stereo · un SID per canale

La CPU raggiunge la RAM solo nei turni concessi dal chip video; ROM, cartuccia e periferiche stanno sul suo bus.

### Mappa di I/O nel banco `$00`

| Indirizzi     | Dispositivo            | Clock     |
| ------------- | ---------------------- | --------- |
| `$D000-$D00B` | Chip video             | CPU       |
| `$D400-$D41F` | SID 1, canale sinistro | 1,023 MHz |
| `$D420-$D43F` | SID 2, canale destro   | 1,023 MHz |
| `$DC00-$DC0F` | CIA 1                  | 1,023 MHz |
| `$DD00-$DD0F` | CIA 2                  | 1,023 MHz |

SID e CIA usano lo stesso clock del C64 NTSC, ricavato dal quarzo diviso 28. La CPU si sincronizza a ogni accesso: servono da 3 a 6 cicli.

### Porta nastro

Connettore, tensioni, segnali e formato dei dati sono quelli del C64, quindi si collega lo stesso registratore ([piedinatura](https://www.c64-wiki.com/wiki/Cassette_Port)).

| Contatto | Segnale           | Collegamento                                 |
| -------- | ----------------- | -------------------------------------------- |
| A-1      | Massa             | Alimentazione                                |
| B-2      | +5 V              | Alimentazione                                |
| C-3      | Motore, circa 6 V | CIA 2, PA2, tramite transistor: 0 lo accende |
| D-4      | Lettura           | CIA 1, FLAG                                  |
| E-5      | Scrittura         | CIA 2, PA0                                   |
| F-6      | Tasto premuto     | CIA 2, PA1: 0 se premuto                     |

Nel C64 motore, scrittura e tasto passano dalla porta interna del 6510. Il 65C816 non ce l’ha, quindi li gestisce la CIA 2.

- **Impulsi:** 352, 512 e 672 µs, come [nel C64](https://www.pagetable.com/?p=964). I timer hanno lo stesso clock, quindi valgono gli stessi conteggi.
- **Schermo:** può restare acceso durante la lettura, perché il chip video non ferma mai la CPU.
- **Compatibilità:** i nastri del C64 si leggono. I programmi in BASIC V2 girano se non dipendono dall’hardware del C64; quelli in linguaggio macchina no.
- **Durata:** un byte dura 9 ms e si registra due volte. Per 1 KB `SAVE` impiega 35 secondi e `LOAD` 26, perché salta la seconda copia dei dati se la prima è perfetta.
- **Errori:** i byte rovinati nella prima copia si prendono dalla seconda. Se mancano in entrambe, `LOAD` dà `?LOAD ERROR`. Con più di 48 byte rovinati la seconda deve essere intera.
- **Motore:** con un tasto premuto il Kernal lo tiene acceso, così si può riavvolgere. Dopo `LOAD` o `SAVE` resta spento finché non si rialza il tasto.

### Uscita video

L’uscita principale è RGB analogica a 15,734 kHz e 60,05 Hz, non interlacciata, adatta ai monitor Commodore 1084S.

| Contatto DB9 | Segnale                 |
| ------------ | ----------------------- |
| 1, 2         | Massa                   |
| 3            | Rosso                   |
| 4            | Verde                   |
| 5            | Blu                     |
| 6            | Non collegato           |
| 7            | Sincronismo composito   |
| 8            | Sincronismo orizzontale |
| 9            | Sincronismo verticale   |

- **Livelli:** 0,7 V su 75 ohm per ogni colore, come richiede il [1084S](https://bigbookofamigahardware.com/bboah/product.aspx?id=849).
- **Convertitore:** 5 bit per colore, quindi 32.768 colori.
- **Composito:** presa RCA monocromatica, 1 V su 75 ohm. Il colore è escluso perché 640 pixel per linea superano la banda del segnale NTSC e il testo sarebbe illeggibile.
- **Bordo:** usa il colore 0 della prima palette di testo. Con il video spento l’uscita è nera.

| Parte della linea           | Pixel | Durata   |
| --------------------------- | ----- | -------- |
| Immagine                    | 640   | 44,70 µs |
| Bordo destro                | 57    | 3,98 µs  |
| Pausa prima del sincronismo | 21    | 1,47 µs  |
| Sincronismo orizzontale     | 67    | 4,68 µs  |
| Pausa dopo il sincronismo   | 68    | 4,75 µs  |
| Bordo sinistro              | 57    | 3,98 µs  |
| Totale                      | 910   | 63,56 µs |

| Parte del quadro            | Linee |
| --------------------------- | ----- |
| Immagine                    | 200   |
| Bordo inferiore             | 20    |
| Pausa prima del sincronismo | 3     |
| Sincronismo verticale       | 3     |
| Pausa dopo il sincronismo   | 14    |
| Bordo superiore             | 22    |
| Totale                      | 262   |

Ai fini degli accessi in memoria, i bordi fanno parte di HBlank (270 pixel) e VBlank (62 linee).

### Audio

- **Chip:** due SID 8580, la versione [montata dal 1986-1987](https://c64-wiki.com/wiki/SID). Insieme danno 6 voci.
- **Uscita:** due prese RCA, un SID per canale. La presa destra ha un interruttore: se è vuota, dalla sinistra esce la somma dei due SID.
- **Intonazione:** la stessa del C64 NTSC, quindi valgono le stesse tabelle di frequenza.
- **Registri:** ogni SID ha i 29 del C64. Si leggono solo i due paddle, `OSC3` ed `ENV3`.
- **Programmi del C64:** di solito usano solo il SID 1, quindi con due cavi suonano solo a sinistra. Nella pagina dell’emulatore il pulsante Mono unisce i due canali.
- **Alimentazione:** +5 V e +9 V. I 9 V servono anche a ricavare i 6 V del motore del registratore.

Anche il Commodore 65 montava [due SID 8580](https://en.wikipedia.org/wiki/Commodore_65).

### Tastiera

La tastiera usa la matrice 8×8 del C64, quindi si può montare la stessa tastiera. Occupa tutta la CIA 1: porta A per le colonne, porta B per le righe. Il tasto RESTORE genera un NMI, come nel C64.

### Joystick

Le due porte hanno il connettore a 9 contatti e la [piedinatura del C64](https://www.c64-wiki.com/wiki/Controlport), quindi accettano gli stessi joystick, paddle e mouse.

| Contatto | Segnale  | Porta 1       | Porta 2       |
| -------- | -------- | ------------- | ------------- |
| 1        | Su       | CIA 2, PB0    | CIA 2, PA3    |
| 2        | Giù      | CIA 2, PB1    | CIA 2, PA4    |
| 3        | Sinistra | CIA 2, PB2    | CIA 2, PA5    |
| 4        | Destra   | CIA 2, PB3    | CIA 2, PA6    |
| 5        | POT Y    | SID 1         | SID 2         |
| 6        | Fuoco    | CIA 2, PB4    | CIA 2, PA7    |
| 7        | +5 V     | Alimentazione | Alimentazione |
| 8        | Massa    | Alimentazione | Alimentazione |
| 9        | POT X    | SID 1         | SID 2         |

Nel C64 i joystick condividono le linee con la tastiera e possono generare tasti fantasma. Qui hanno linee proprie. Con due SID non serve nemmeno il commutatore 4066 che il C64 usa per i paddle.

### Uso delle CIA

| Linee     | CIA 1                           | CIA 2                              |
| --------- | ------------------------------- | ---------------------------------- |
| Porta A   | Colonne della tastiera          | PA0-PA2 nastro, PA3-PA7 joystick 2 |
| Porta B   | Righe della tastiera            | PB0-PB4 joystick 1, PB5-PB7 libere |
| FLAG      | Lettura del nastro              | Libera                             |
| Timer A   | Interrupt a 60 Hz del Kernal    | Libero                             |
| Timer B   | Misura degli impulsi del nastro | Libero                             |
| Interrupt | IRQ                             | NMI                                |

### Versioni NTSC e PAL

Le due versioni usano gli stessi chip. Cambiano il quarzo e un contatto del chip video, che sceglie il numero di linee e il divisore per SID e CIA.

| Voce                  | NTSC                    | PAL                     |
| --------------------- | ----------------------- | ----------------------- |
| Quarzo                | 28,636 MHz              | 28,375 MHz              |
| Pixel                 | 14,318 MHz              | 14,188 MHz              |
| CPU                   | 2,864 MHz               | 2,838 MHz               |
| SID e CIA             | 1,023 MHz (quarzo / 28) | 0,978 MHz (quarzo / 29) |
| Pixel per linea       | 910                     | 910                     |
| Linee per quadro      | 262                     | 312                     |
| Frequenza orizzontale | 15,734 kHz              | 15,591 kHz              |
| Frequenza verticale   | 60,05 Hz                | 49,97 Hz                |
| Turno di RAM          | 174,6 ns                | 176,2 ns                |

In PAL i 182 turni per linea restano gli stessi, quindi testo e sprite hanno gli stessi limiti. La DRAM ha più margine: 11,2 ns anziché 9,6. Bastano ancora 5 accessi di refresh per linea.

| Parte del quadro PAL        | Linee |
| --------------------------- | ----- |
| Immagine                    | 200   |
| Bordo inferiore             | 43    |
| Pausa prima del sincronismo | 3     |
| Sincronismo verticale       | 3     |
| Pausa dopo il sincronismo   | 18    |
| Bordo superiore             | 45    |
| Totale                      | 312   |

- **Bordi:** in PAL sono più alti, come nel C64, perché l’immagine resta di 200 linee.
- **Suono:** SID e CIA vanno solo lo 0,7% più lenti che nel C64 PAL (0,985 MHz), quindi valgono le sue tabelle di note.
- **Velocità dei giochi:** un gioco sincronizzato sul quadro va più lento del 17% in PAL. Il programma può leggere lo standard video nel registro `$01`.
- **Televisori:** con un cavo da DB9 a SCART si usa l’ingresso RGB.

## Decisioni prese e motivi

### Requisiti fissati dall’autore

- 128 sprite, al massimo 32 per linea, di cui 30 da 32×32
- Sprite solo 8×8 o 32×32
- Palette da 8 colori anziché 16
- Una sola modalità: testo 80×25 più sprite
- Caratteri programmabili, colorati da una palette di 8 colori
- Pixel degli sprite normali, uguali a quelli del testo
- Fino a 64 KB indirizzabili, rilocabili in uno spazio a 24 bit
- Memoria condivisa con la CPU, una WDC 65C816
- Architettura derivata da un Commodore successivo al C64, con 1 MB di RAM e 8 MB di spazio di indirizzi per la ROM, con un solo chip da 64 KB montato
- ROM interna da 200 ns, come quella della cartuccia
- Componenti fedeli all’epoca
- Bus video a 32 bit (soluzione B)
- Chip di RAM Motorola
- ROM con Kernal e BASIC veloce, molto compatto e strutturato (DO/LOOP)
- BASIC 2.5 minimale: compatibile con il V2, numeri reali, nuovi controlli, numeri esadecimali, RENUMBER ed estensioni su cartuccia
- BASIC: blocchi `BEGIN`/`BEND` come nel C128, indirizzi a 24 bit in `PEEK`, `POKE`, `WAIT` e `SYS`, programma nel banco `$02` e variabili nel banco `$03`
- BASIC: banco `$0F` come area di lavoro, `SYS` con registri a 16 bit e ritorno con `RTL`, `ELSE` legato all’`IF` più vicino della riga
- Realizzazione: si parte da un emulatore
- Sprite: tra due sovrapposti vince il numero più basso; si cercano una linea prima del caricamento e si nascondono con Y tra 200 e 223
- Colore 0 del testo: è lo sfondo della cella e non copre mai gli sprite, nemmeno con il bit di priorità
- Formato dei dati: campi nell’ordine delle tabelle a partire dal bit 0, byte basso per primo. Ogni gruppo di 8 pixel usa 3 byte, uno per ciascun bit del colore, con il pixel di sinistra nel bit 7
- Nome del progetto: C24, con il codice su [github.com/daitangio/C24](https://github.com/daitangio/C24)
- Vettori del 65C816 invariati e jump table del Kernal diversa da quella del C64
- Kernal: SHIFT con una lettera dà la minuscola e il testo ha 8 tinte; gli altri 8 colori del C64 diventano la tinta più vicina
- Chip del 1988 e CPU rallentata a 2,86 MHz (variante 2), con accesso alternato alla RAM, come nel C64, e mappa del testo in un buffer da due righe
- Cartuccia ROM da 64 KB a 4 MB: il Kernal ne verifica la presenza e le cede il controllo, con un design semplice
- Porta nastro compatibile con il C64, con identiche specifiche
- Nastro: motore acceso con la linea a 0, linguaggio macchina caricato solo in `$0400-$11FF` e `$2000-$CFFF`, seconda copia saltata se la prima è perfetta
- Audio: presa destra con interruttore, così con il solo cavo sinistro si sentono tutti e due i SID
- Due chip SID
- Tastiera, due joystick e versione PAL

### Scelte proposte da Claude, da confermare

| Scelta                                           | Motivo                                                                                                                        |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| Dimensione scelta sprite per sprite              | Basta 1 bit e si possono mescolare le due misure                                                                              |
| 8 palette per i caratteri a 3 bit per pixel      | Stesso formato degli sprite. Con 1 bit per pixel e due colori per cella, 256 caratteri occuperebbero 2 KB anziché 8           |
| Il chip fa da controller della DRAM              | Genera i segnali RAS e CAS e gestisce il refresh, come il chip video del C64                                                  |
| 6 byte per sprite                                | La X richiede 10 bit e l’offset dell’immagine 16                                                                              |
| Due buffer di linea da 640 × 6 bit               | L’HBlank offre 54 accessi, contro i 92 che gli sprite possono chiedere                                                        |
| Copia automatica della tabella sprite nel VBlank | Evita un controller DMA separato                                                                                              |
| Flag di collisione                               | Manca al Super Nintendo e costa poca logica: scatta quando un pixel cade su una posizione del buffer già occupata             |
| RAM nei banchi bassi, ROM in quelli alti         | Basta un bit di indirizzo per riconoscere la ROM interna; con la cartuccia restano 3 MB liberi                                |
| Registri a $00:D000                              | Stessa posizione del chip video nel C64                                                                                       |
| Firma CART in $40:0000 e programma subito dopo   | Al Kernal bastano due confronti e un salto. I 4 byte diversi evitano falsi riconoscimenti quando il connettore è vuoto        |
| Due CIA 6526                                     | Il 65C816 non ha la porta di I/O del 6510, che nel C64 comanda il registratore. Le linee libere servono a tastiera e joystick |
| RGB analogico come uscita principale             | Rende leggibili le 80 colonne e non richiede un codificatore a colori                                                         |
| SID in versione 8580                             | Disponibile nel 1988 e alimentato a 9 V anziché 12                                                                            |
| Joystick sulla CIA 2, separati dalla tastiera    | Evita i tasti fantasma del C64, senza chip in più                                                                             |
| Divisore 29 per SID e CIA in PAL                 | Con 28 le note sarebbero quasi mezzo semitono più alte che nel C64 PAL                                                        |

### Soluzioni scartate

- **Pixel degli sprite larghi il doppio:** compensavano la forma dei pixel, ma i requisiti chiedono pixel normali. Su uno schermo 4:3 gli sprite appaiono quindi circa 2,3 volte più alti che larghi in NTSC e 1,9 in PAL, e la grafica va disegnata tenendone conto.
- **VRAM dedicata da 24 KB su bus a 24 bit:** incompatibile con la finestra da 64 KB rilocabile.
- **8 MB di ROM tutti montati:** il software occupa meno di 64 KB e i 16 chip porterebbero il prezzo al pubblico a circa 622 dollari (stima).

## Perché un bus video a 32 bit

La soluzione adottata è la B: leggendo 32 bit per volta, il chip carica testo e sprite senza mai fermare la CPU. Le DRAM del 1988 richiedono almeno 165 ns per ogni accesso casuale, quindi ogni accesso deve rendere più dati possibile.

### Chip di RAM

La RAM usa 8 chip Motorola MCM514256-85 da 256K×4, che formano 1 MB in un solo banco da 32 bit. Secondo il [catalogo Motorola del 1988](https://mirrorservice.org/sites/www.bitsavers.org/components/motorola/_dataBooks/1988_Motorola_Memory_Data.pdf) un accesso dura almeno 165 ns e il refresh richiede 512 cicli ogni 8 ms, cioè 5 per linea.

| Chip   | Quanti | RAM totale | Idoneità                                                                                                                                                                      |
| ------ | ------ | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 256K×4 | 8      | 1 MB       | Adottati: da 85 ns nel catalogo Motorola del 1988                                                                                                                             |
| 64K×16 | 4      | 512 KB     | Troppo recenti: compaiono nel [catalogo Micron del 1991](https://kuiper.mirrorservice.org/sites/www.bitsavers.org/components/micron/_dataBooks/1991_Micron_MOS_Data_Book.pdf) |
| 64K×4  | 16     | 512 KB     | Troppo lenti: da 100 ns in su nel catalogo Motorola del 1988                                                                                                                  |

### Alternative valutate

| Soluzione                       | Sprite 32×32 per linea | CPU nel caso peggiore | Prezzo                                                              |
| ------------------------------- | ---------------------- | --------------------- | ------------------------------------------------------------------- |
| A. Furto di cicli               | 32                     | 73%                   | CPU ferma mentre si caricano molti sprite, 106 immagini anziché 136 |
| B. Bus video a 32 bit           | 32                     | 100%                  | 32 linee dati, caratteri da 32 byte                                 |
| C. Testo a due colori per cella | 22                     | 100%                  | Meno colori nel testo, niente flip dei caratteri                    |
| D. SRAM dedicata al testo       | 32                     | 100%                  | 2 chip da 8 KB in più, testo fuori dalla finestra da 64 KB          |

A, C e D sono scartate. I valori si riferiscono alla versione 0.4, con CPU a 3,58 MHz e DRAM da 70 ns.

## Prima data possibile di produzione

Il sistema è producibile dal 1988. Decide la DRAM Motorola da 85 ns, il componente più recente.

| Componente                    | Disponibile dal | Fonte                                                                                                                                    |
| ----------------------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| CPU 65C816                    | 1985            | [Wikipedia](https://en.wikipedia.org/wiki/WDC_65C816)                                                                                    |
| DRAM Motorola 256K×4 da 85 ns | 1988            | [Catalogo Motorola 1988](https://mirrorservice.org/sites/www.bitsavers.org/components/motorola/_dataBooks/1988_Motorola_Memory_Data.pdf) |

Il chip video non sposta la data. La sua memoria interna richiede circa 110.000 transistor, meno dei 275.000 dell’80386 del 1985. La fattibilità nelle fabbriche Commodore non è stata verificata.

### Varianti valutate per i chip del 1988

La variante adottata è la 2. Con la DRAM Motorola MCM514256-85 non basta togliere sprite: va cambiato anche il modo di dividere la RAM. Un accesso dura 165 ns ([catalogo 1988](https://mirrorservice.org/sites/www.bitsavers.org/components/motorola/_dataBooks/1988_Motorola_Memory_Data.pdf)), mentre a 3,58 MHz ogni turno dura 140 ns. L’accesso alternato quindi non funziona nemmeno senza sprite.

| Variante                                 | CPU                                   | Sprite 32×32 per linea | Cosa cambia                                                                           |
| ---------------------------------------- | ------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------- |
| 1. Turni più lunghi                      | 2,86 MHz fissi                        | 19                     | Solo il clock, nessun accesso di riserva                                              |
| 2. Turni più lunghi e mappa in un buffer | 2,86 MHz fissi                        | 30                     | 320 byte in più nel chip                                                              |
| 3. Tutto caricato nell’HBlank            | 3,58 MHz, al 71% nelle linee peggiori | 32                     | CPU ferma nell’HBlank, font riordinato per righe, niente flip verticale dei caratteri |

In tutte e tre le varianti gli sprite 8×8 restano 32 per linea.

**Varianti 1 e 2.** La CPU va a 28,636 MHz / 10 e ogni linea ha 910 cicli pixel, cioè 182 turni da 174,6 ns. Testo e refresh ne usano 125, quindi ne restano 57, cioè 19 sprite da 3 accessi. Se il chip tiene in un buffer due righe di mappa, testo e refresh scendono a 90 e gli sprite salgono a 30, con 2 turni in più per altrettanti sprite da 8×8.

**Variante 3.** Il chip legge a raffica in page mode, una parola per ciclo pixel dopo i primi 3 cicli. Mappa 7, caratteri 82, sprite 160 e refresh 15 fanno 264 cicli sui 272 dell’HBlank. Senza sprite la CPU lavora all’89%. Questa variante regge anche DRAM da 100 ns.

## Costi e prezzo di pareggio nel 1988 (stima)

Con 1 milione di pezzi, produrre una macchina costa circa 264 dollari. Il pareggio è a 304 dollari per il rivenditore, cioè circa 380 al pubblico, tasse escluse.

È una stima di Claude, in dollari del 1988. Sono documentati il prezzo della DRAM e i costi reali di C64, C128 e Amiga 500; le altre voci sono ipotesi. La macchina ha un solo chip di ROM, quello che contiene Kernal, BASIC e font.

### Costo di produzione per pezzo

| Voce                                               | Basso     | Base    | Alto      | Origine della stima                                                                                                                                         |
| -------------------------------------------------- | --------- | ------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 8 DRAM da 1 Mbit                                   | 120       | 144     | 200       | [Da 15 a 18 dollari l’una dal produttore](https://www.atarimagazines.com/startv3n3/newsnotesquotes.php), nel 1988. Base a 18 perché servono chip veloci     |
| Chip video                                         | 15        | 25      | 40        | Ipotesi: i chip dell’Amiga 500 costavano [da 5 a 8 dollari](https://www.everand.com/book/429204019/Commodore-The-Final-Years), ma questo è molto più grande |
| CPU 65C816                                         | 4         | 5       | 8         | Ipotesi: Commodore pagava 5 dollari il 68000                                                                                                                |
| ROM da 64 KB                                       | 2         | 2,5     | 3,5       | Ipotesi                                                                                                                                                     |
| 2 SID e 2 CIA                                      | 4         | 5       | 8         | Ipotesi: tutti i chip del C64 costavano [8,61 dollari nel 1986](https://archive.org/details/costcomparisons19860205)                                        |
| Logica di supporto                                 | 3         | 4       | 6         | Ipotesi                                                                                                                                                     |
| Connettori, convertitore video, componenti passivi | 9         | 12      | 16        | Ipotesi                                                                                                                                                     |
| Circuito stampato                                  | 12        | 14      | 18        | C128 nel 1986: 12,85                                                                                                                                        |
| Tastiera                                           | 6,5       | 7,5     | 9         | C64 nel 1986: 7,50                                                                                                                                          |
| Alimentatore                                       | 10        | 14      | 20        | C64: 7,35. C128: circa 20                                                                                                                                   |
| Case, scatola e manuale                            | 10        | 12      | 16        | Ipotesi                                                                                                                                                     |
| Lavoro e costi di fabbrica                         | 6         | 7       | 10        | C128 nel 1986: 5,42                                                                                                                                         |
| Trasporto, dazi, scarti e garanzia                 | 8         | 12      | 18        | Ipotesi                                                                                                                                                     |
| **Totale**                                         | **209,5** | **264** | **372,5** |                                                                                                                                                             |

La RAM vale il 55% del costo. Senza RAM restano 120 dollari, in linea con i circa 115 del C128 nel 1986. L’Amiga 500 costava 230 dollari nel 1987, con metà della RAM ma con il lettore di dischi.

### Dal costo al prezzo

| Voce                                          | Basso | Base | Alto  |
| --------------------------------------------- | ----- | ---- | ----- |
| Produzione                                    | 209,5 | 264  | 372,5 |
| Costi fissi divisi per 1 milione              | 25    | 40   | 70    |
| Prezzo di pareggio per il rivenditore         | 235   | 304  | 443   |
| Prezzo al pubblico, con il 20% al rivenditore | 293   | 380  | 553   |

I costi fissi di base sono 40 milioni: lancio e pubblicità 20, struttura 8, chip video 5, stampi e collaudo 3, progetto e certificazioni 2, software 2. Sono ipotesi. Il 20% è il margine dei grandi magazzini previsto per l’Amiga 500: acquisto a 460 dollari, vendita a 575.

### Cosa sposta il prezzo

| Caso                                                                                                                                      | Produzione | Pareggio per il rivenditore | Prezzo al pubblico |
| ----------------------------------------------------------------------------------------------------------------------------------------- | ---------- | --------------------------- | ------------------ |
| Base                                                                                                                                      | 264        | 304                         | 380                |
| 8 MB di ROM montati, 16 chip da 12 dollari (ipotesi)                                                                                      | 458        | 498                         | 622                |
| DRAM a 15 dollari                                                                                                                         | 240        | 280                         | 350                |
| DRAM a 25 dollari                                                                                                                         | 320        | 360                         | 450                |
| DRAM a 9,29 dollari, [previsione per fine 1989](http://archive.computerhistory.org/resources/access/text/2013/04/102723393-05-01-acc.pdf) | 194        | 234                         | 293                |
| 500.000 pezzi anziché 1 milione                                                                                                           | 264        | 344                         | 430                |

- **DRAM:** ogni dollaro in più per chip aggiunge 8 dollari al costo e 10 al prezzo al pubblico. Il bus a 32 bit richiede 8 chip, quindi con questi chip non si può scendere sotto 1 MB.
- **Fornitura:** servono 8 milioni di DRAM, circa il 23% di un mese di produzione mondiale a fine 1988 secondo Merrill Lynch. Motorola [annunciò il rientro nel mercato solo a marzo 1988](https://www.csmonitor.com/1988/0328/fchip.html), quindi probabilmente servirebbero altri fornitori.
- **Volume:** 1 milione di pezzi è quanto Commodore vendette in totale [tra C64 e C128 nell’anno fiscale 1988](https://commodore.international/2021/07/05/how-many-c64-and-c128-were-actually-sold/).

## Emulatore

L’emulatore è una pagina web scritta in TypeScript, che si apre su telefono e computer senza installare nulla. Si parte dal chip video, la parte originale del progetto.

| Passo                                | Risultato                                                                                                   | Verifica                                                                            |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| 1. Chip video (fatto)                | Testo 80×25 e 128 sprite in movimento, letti da una finestra da 64 KB                                       | Accessi per linea (massimo 182), limite di 30 sprite 32×32, collisioni              |
| 2. CPU e mappa della memoria (fatto) | 65C816, RAM, ROM, registri e interrupt                                                                      | [Test pubblici](https://github.com/SingleStepTests/65816) istruzione per istruzione |
| 3. Kernal minimo (fatto)             | Avvio, schermo, tastiera e font nuovo                                                                       | Programmi di prova in linguaggio macchina                                           |
| 4. BASIC 2.5 (fatto)                 | V2 dal [codice Microsoft](https://github.com/microsoft/BASIC-M6502) con licenza MIT, poi le 10 parole nuove | Programmi di prova e confronto dei calcoli                                          |
| 5. Resto della macchina (in corso)   | Nastro e SID (fatti), joystick, cartuccia e PAL                                                             | Prove per singola periferica                                                        |

- **Tempo:** avanza una linea per volta, con 182 cicli di CPU e poi il disegno della linea. Basta perché CPU e chip non si ostacolano mai.
- **Struttura:** il nucleo è separato dalla pagina, così i test automatici lo provano da solo.
- **ROM:** Kernal e font si scrivono da zero, perché le ROM originali Commodore non sono libere.
- **Limite:** l’emulatore non verifica i tempi elettrici, come il margine di 2,3 ns della DRAM.

Il passo 1 conferma i conti sul numero di accessi: 30 sprite da 32×32 e 2 da 8×8 sulla stessa linea usano 182 accessi e non se ne perde nessuno. Il codice è su [GitHub](https://github.com/daitangio/C24).

Il passo 2 usa una CPU già scritta: il nucleo 65C816 di [nes-emu](https://github.com/lmajamaa/nes-emu), con licenza MIT. Su 5.080.400 prove pubbliche ne supera 5.080.136. Le altre 264 sono tutte lo stesso caso raro del modo emulazione, che il C24 usa solo all’accensione.

Un programma di prova in ROM sposta 128 sprite e cambia un colore a ogni linea. Con il Kernal del passo 3 occupa l’83% del tempo della CPU in NTSC e il 70% in PAL, e scrive ogni colore entro 44 cicli dall’inizio della linea.

Il passo 3 aggiunge un Kernal scritto da zero, perché quelli esistenti non si possono riusare: quello del [Commander X16](https://github.com/X16Community/x16-rom) contiene codice Commodore con licenza commerciale, quello del [MEGA65](https://github.com/MEGA65/open-roms) è LGPL. Occupa circa 3 KB dei 16 previsti, si avvia in circa 50 ms e a riposo usa il 2-3% della CPU. Tastiera e orologio passano da una CIA emulata, tradotta dal progetto [ChronoCoders/C64](https://github.com/ChronoCoders/C64) con licenza MIT.

Il passo 4 porta sul 65C816 il [BASIC per 6502 di Microsoft](https://github.com/microsoft/BASIC-M6502), con licenza MIT, e aggiunge le parole nuove. Su 4.000 coppie di numeri a caso le quattro operazioni sbagliano al massimo di mezza unità dell’ultimo bit. Il primo `RND(1)` dopo l’accensione dà .185564016, come nel C64. Oltre 5.000 espressioni generate a caso danno lo stesso risultato di JavaScript.

Il passo 5 comincia dal nastro. La pagina ha un registratore con i suoi tasti, apre nastri `.tap` e programmi `.prg` del C64 e scarica quelli registrati. `LOAD` riesce anche con il nastro fino a un quarto più lento o più veloce, con velocità che oscilla dell’8%, con impulsi spostati di 45 µs e con pezzi mancanti in una delle due copie. Un nastro scritto dall’emulatore si legge anche con [c64util](https://github.com/shayanoh/c64util), da cui deriva la lettura dei file, con licenza MIT.

Il suono usa il SID di [ChronoCoders/C64](https://github.com/ChronoCoders/C64), con licenza MIT, tradotto e portato dal 6581 all’8580. Le forme d’onda combinate e la risonanza vengono da [jsSID](https://github.com/og2t/jsSID), con licenza libera. In 24.000 confronti a caso con il codice di partenza, su triangolo, dente di sega e rumore, oscillatori e inviluppi coincidono sempre. Fa eccezione la discesa dell’inviluppo, corretta apposta. Il filtro va da 30 Hz a 12 kHz in modo lineare, come nella scheda tecnica. Mancano la distorsione, l’ingresso audio esterno e il suono che si ottiene scrivendo nel registro del volume.

## Questioni aperte

Nessuna di queste domande blocca il passo 5 dell’emulatore, cioè il resto della macchina.

- [ ] Da quale Commodore deriva l’architettura? Proposta: il C256, successore del C128 mai prodotto, per il quale [Dave Haynie sperava di usare il 65816](https://dfarq.homeip.net/65c816-cpu-the-chip-in-the-apple-iigs-snes-and-more/).
- [ ] Serve un’unità a dischi? Sulla CIA 2 restano 3 linee libere, ma il bus seriale del C64 [ne usa 5](https://www.commodore.ca/manuals/funet/cbm/schematics/computers/c64/manual-html/Page_13.html): ATN in uscita, CLK e DATA sia in uscita sia in ingresso.
- [ ] Il chip deve fare anche da DMA nel VBlank? Gli restano almeno 10.650 accessi liberi per quadro, circa 21 KB copiati da RAM a RAM. La CPU da sola impiega quasi 10 quadri per copiare 64 KB.
- [ ] I 2 bit liberi della cella servono ad arrivare a 1.024 caratteri?
- [ ] Vanno bene i dettagli delle estensioni su cartuccia: tabella delle parole, prefisso `$FE` e le 15 routine offerte dal BASIC?
- [ ] Vanno bene i nomi e l’ordine delle routine del Kernal?

## Riferimento: la S-PPU del Super Nintendo

La S-PPU è una coppia di chip, PPU1 (5C77) e PPU2 (5C78), e fa da modello di partenza. I dati tecnici della tabella vengono dalle conoscenze di Claude e non sono stati verificati su documentazione.

| Voce                         | S-PPU                         | PPU ridotta                        |
| ---------------------------- | ----------------------------- | ---------------------------------- |
| Modalità di sfondo           | 8, fino a 4 livelli           | 1, solo testo                      |
| Risoluzione tipica           | 256×224                       | 640×200                            |
| Sprite                       | 128, 32 per linea             | 128, 32 per linea                  |
| Limite di tile 8×8 per linea | 34                            | 122                                |
| Dimensioni degli sprite      | Due per volta, da 8×8 a 64×64 | 8×8 e 32×32                        |
| Colori per sprite            | 15 più il trasparente         | 7 più il trasparente               |
| Palette                      | 256 voci a 15 bit             | 128 voci a 15 bit                  |
| Memoria video                | 64 KB dedicati                | 64 KB rilocabili, in RAM condivisa |
| Tabella sprite               | 544 byte                      | 768 byte                           |
| Collisioni                   | Nessun flag                   | Flag nel registro `$01`            |

Il periodo di progettazione, tra il 1986 e il 1988, è una stima. [NamuWiki](https://en.namu.wiki/w/%EC%8A%88%ED%8D%BC%20%ED%8C%A8%EB%AF%B8%EC%BB%B4) colloca nel 1986 l’inizio della progettazione della console. Le funzioni grafiche furono mostrate alla stampa giapponese [il 21 novembre 1988](https://www.chrismcovell.com/secret/SFC_1988Q4.html).

## Cronologia delle versioni

| Versione | Data             | Contenuto                                                                                                                                                                                 |
| -------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0.20     | 29 dicembre 2026 | Confermata la presa audio destra con interruttore: con il solo cavo sinistro esce la somma dei due SID                                                                                    |
| 0.19     | 29 dicembre 2026 | Due SID 8580 nell’emulatore, con audio stereo. Confermate le tre scelte sul nastro: motore, indirizzi del linguaggio macchina, seconda copia                                              |
| 0.18     | 29 dicembre 2026 | Nastro nell’emulatore: 12 routine del Kernal, LOAD, SAVE e file di dati, correzione degli errori, motore. Confermati banco $0F per il BASIC, SYS con RTL ed ELSE legato all’IF più vicino |
| 0.17     | 29 dicembre 2026 | BASIC 2.5 nell’emulatore: misure di spazio e velocità, uso della memoria, routine per le cartucce. Confermate minuscole con SHIFT e 8 tinte per il testo                                  |
| 0.16     | 29 dicembre 2026 | Kernal minimo nell’emulatore: routine, vettori, uso della memoria, codici dei caratteri e tastiera. Font da 1 KB in ROM                                                                   |
| 0.15     | 29 dicembre 2026 | Emulatore con CPU e mappa della memoria, primo programma in ROM. Proposti i dettagli su interrupt, ROM ripetuta e banchi vuoti                                                            |
| 0.14     | 29 dicembre 2026 | Nome C24 e repository su GitHub. Emulatore del chip video; confermate le scelte su sprite, colore 0 e formato dei dati, proposti i bit dei registri                                       |
| 0.13     | 28 dicembre 2026 | BASIC 2.5 al posto del BASIC a interi: V2 del C64 con numeri reali, 10 parole nuove, estensioni su cartuccia. Emulatore come prima realizzazione                                          |
| 0.12     | 28 dicembre 2026 | ROM interna: un solo chip da 64 KB e 200 ns montato, gli 8 MB restano come spazio di indirizzi                                                                                            |
| 0.11     | 28 dicembre 2026 | Tolto il modo turbo: CPU sempre a 2,86 MHz, niente copia di Kernal e BASIC in RAM, banco $0F libero per i programmi. Correzioni di coerenza e stima dei costi                             |
| 0.10     | 28 dicembre 2026 | Tastiera, 2 joystick, versione PAL, numero di linea a 9 bit                                                                                                                               |
| 0.9      | 28 dicembre 2026 | Porta nastro del C64, uscite RGB e composita, 2 SID 8580, 2 CIA 6526, mappa di I/O                                                                                                        |
| 0.8      | 28 dicembre 2026 | Cartuccia ROM da 64 KB a 4 MB nei banchi $40-$7F, riconosciuta e avviata dal Kernal                                                                                                       |
| 0.7      | 28 dicembre 2026 | Chip del 1988: DRAM da 85 ns, CPU a 2,86 MHz, 30 sprite 32×32 per linea, buffer di mappa, turbo a 5,73 MHz su richiesta con lo schermo spento, CPU da 7 MHz                               |
| 0.6      | 28 dicembre 2026 | Interi a 16 bit, jump table nuova, quarzo da 28,636 MHz, prima data possibile 1989                                                                                                        |
| 0.5      | 28 dicembre 2026 | 1 MB di RAM con 8 chip Motorola MCM514256A-70, ROM con Kernal e BASIC a interi strutturato                                                                                                |
| 0.4      | 28 dicembre 2026 | Componenti d’epoca: bus video a 32 bit, CPU a 3,58 MHz, 512 KB di RAM, linee da 912 cicli, caratteri da 32 byte                                                                           |
| 0.3      | 28 dicembre 2026 | CPU 65C816 a 7,16 MHz, RAM condivisa ad accesso alternato, 4 MB di RAM e 8 MB di ROM, mappa della memoria                                                                                 |
| 0.2      | 28 dicembre 2026 | Sprite a pixel normali, finestra da 64 KB in uno spazio a 24 bit, bus a 16 bit, sprite da 6 byte, due buffer di linea                                                                     |
| 0.1      | 28 dicembre 2026 | Primo design: sprite a pixel doppi, VRAM dedicata da 24 KB su bus a 24 bit, sprite da 4 byte, un buffer di linea                                                                          |
