# Linee guida per chi lavora sul C24

Valgono per le persone e per gli agenti AI. Il progetto è descritto in [README.md](README.md), la macchina in [docs/specifiche.md](docs/specifiche.md).

## Linguaggio

- Tutto il codice è in TypeScript: emulatore, pagina, strumenti e test. Non aggiungere file `.js`.
- I controlli sono quelli severi di `tsconfig.json`. Non allentarli e non aggirarli con `any`, `@ts-ignore` o `@ts-expect-error`.
- Node esegue i file `.ts` togliendo i tipi, senza compilarli. Usa quindi solo sintassi che si può togliere: niente `enum`, `namespace` o proprietà dichiarate nei parametri del costruttore. Al posto di un `enum` usa un oggetto `as const` o un'unione di stringhe.
- Negli import relativi scrivi l'estensione `.ts`. Per i soli tipi usa `import type` o `type` tra le graffe.
- Dichiara i tipi dei parametri e dei risultati nelle funzioni esportate. Altrove lascia che li ricavi il compilatore.
- Fa eccezione la ROM, i cui sorgenti in `rom/` sono in assembly 65816 per ca65.

## Dipendenze e codice di altri

- Prima di scrivere un componente complesso, per esempio la CPU o il SID, cerca un'implementazione esistente. Preferisci quelle in TypeScript, con licenza compatibile con la MIT e verificabili con prove pubbliche.
- L'emulatore non ha dipendenze a runtime. `typescript` e `@types/node` servono solo allo sviluppo.
- Il codice preso da altri si copia nel repository identico all'originale. Un'intestazione indica progetto, file e commit di origine, e il testo della licenza sta accanto al file. Aggiungi la voce anche nel README.
- Non modificare i file copiati, come `src/cpu/cpu65816.ts`. Gli adattamenti vanno nel codice che li usa.
- Nel BASIC le etichette in maiuscolo sono quelle del sorgente Microsoft e il comportamento è quello del V2: cambialo solo se lo chiedono le specifiche. Il codice nuovo va in `rom/nuove.s`.
- Se il codice è in un altro linguaggio si può tradurre, come `src/chip/cia.ts`. Intestazione e licenza valgono allo stesso modo, e si traducono anche le sue prove.
- Non copiare e non consultare le ROM originali Commodore o codice che ne deriva.

## Specifiche

- Il comportamento della macchina è deciso in `docs/specifiche.md`. Se codice e specifiche non coincidono, valgono le specifiche.
- Quel file è esportato dal documento di lavoro: non correggerlo a mano. Se una specifica è sbagliata o manca, segnalalo invece di scegliere da solo.
- I numeri della macchina, come accessi per linea, limiti e indirizzi, stanno in un solo punto del codice, di solito `src/chip/parametri.ts`.
- Le voci del Kernal stanno in `src/rom/kernal.ts`, quelle del BASIC in `src/rom/basic.ts` e i codici dei tasti in `src/macchina/tastiera.ts`: da lì li prendono sia l'assembly sia i test. Una voce nuova va in fondo, perché gli indirizzi delle altre non cambino.
- La macchina è del 1988: usa solo componenti e prestazioni disponibili allora.

## Test: prima il rosso, poi il verde

Il codice nuovo si scrive in TDD, con cicli brevi e un comportamento per volta:

1. **Rosso.** Scrivi il test prima del codice ed eseguilo. Deve fallire sul risultato, per il motivo che ti aspetti. Un errore di import, di tipi o di sintassi non conta: se la funzione non c'è, aggiungila vuota.
2. **Verde.** Scrivi il codice più semplice che fa passare il test, poi esegui anche gli altri.
3. **Pulizia.** Migliora nomi e struttura senza cambiare il comportamento, con i test sempre verdi.

Valgono anche queste regole:

- Un difetto si corregge allo stesso modo: prima un test che lo riproduce e fallisce, poi la correzione.
- Preferisci un test di unità, che prova un solo componente senza avviare il computer. Usa un test di integrazione quando il comportamento nasce da più parti insieme.
- Kernal e BASIC si provano eseguendo la ROM sulla CPU emulata. Anche qui il test viene prima: `npm run rom` sta tra il rosso e il verde.
- I valori attesi vengono dalle specifiche, dalla documentazione dei componenti o dalle prove del progetto di origine. Non copiarli da quello che il codice produce.
- Se traduci codice di altri, traduci prima le sue prove.
- Se aggiungi un test a codice che esiste già, rompi quel codice per un momento: il test deve diventare rosso.
- Non cambiare un test solo per farlo passare, e non saltarlo né disattivarlo. Si cambia se cambiano le specifiche o se il test è sbagliato: spiega il motivo nel commit.
- Test e codice vanno nello stesso commit, con tutti i test verdi.
- Fanno eccezione i testi e l'aspetto della pagina, i programmi in `esempi/` e la documentazione. La logica della pagina si prova come il resto: tienila separata dal DOM.

Durante il ciclo basta un file, per esempio `node --test test/cia.test.ts`, o un solo test con `--test-name-pattern`.

## Stile

- Nomi, commenti, messaggi e testi della pagina sono in italiano. Restano in inglese i termini tecnici comuni, come sprite, palette e bus.
- I commenti spiegano il perché, non ripetono il codice.
- Rientri di due spazi, apici singoli, punto e virgola.
- In assembly dichiara sempre `.a8`, `.a16`, `.i8` e `.i16` dopo aver cambiato la larghezza dei registri.

## File generati

Non modificarli a mano:

- `src/rom/rom.ts` e `test/dati/esempio.bin`: si rigenerano con `npm run rom`, che richiede [cc65](https://cc65.github.io)
- `src/demo/esempi.ts`: si rigenera con `npm run esempi`
- `dist/`: si rigenera con `npm run build` e non entra nel repository

## Prima di un commit

1. `npm test` controlla i tipi ed esegue i test: deve passare tutto.
2. Ogni comportamento nuovo e ogni difetto corretto ha un test in `test/`, che hai visto fallire prima di scrivere il codice.
3. Se hai cambiato un programma in `esempi/`, esegui `npm run esempi`.
4. Se hai cambiato la ROM, il font, le voci di Kernal e BASIC o i codici dei tasti, esegui `npm run rom` e includi `src/rom/rom.ts`.
5. Se hai cambiato la CPU o il modo in cui accede al bus, esegui la prova completa descritta nel README. Le differenze attese sono 264.
6. Se hai cambiato la pagina, provala nel browser con `npm start`, anche alla larghezza di un telefono.
7. Aggiorna il README quando cambiano comandi, struttura o stato dei passi.
