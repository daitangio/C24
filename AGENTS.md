# Guidelines for whoever works on the C24

They apply to people and to AI agents. The project is described in [README.md](README.md), the machine in [docs/specifications.md](docs/specifications.md).

## Language

- All the code is in TypeScript: emulator, page, tools and tests. Do not add `.js` files.
- The checks are the strict ones of `tsconfig.json`. Do not loosen them and do not work around them with `any`, `@ts-ignore` or `@ts-expect-error`.
- Node runs the `.ts` files by stripping the types, without compiling them. So use only syntax that can be stripped: no `enum`, `namespace` or properties declared in constructor parameters. Instead of an `enum` use an `as const` object or a union of strings.
- In relative imports write the `.ts` extension. For types only, use `import type` or `type` inside the braces.
- Declare the types of parameters and results in exported functions. Elsewhere let the compiler infer them.
- The ROM is the exception: its sources in `rom/` are in 65816 assembly for ca65.

## Dependencies and third-party code

- Before writing a complex component, for example the CPU or the SID, look for an existing implementation. Prefer those in TypeScript, with a license compatible with the MIT one and verifiable with public tests.
- The emulator has no runtime dependencies. `typescript` and `@types/node` are only for development.
- Code taken from others is copied into the repository identical to the original. A header gives project, file and commit of origin, and the text of the license is next to the file. Add the entry to the README too.
- Do not modify copied files, such as `src/cpu/cpu65816.ts`. Adaptations go in the code that uses them.
- In BASIC the uppercase labels are those of the Microsoft source and the behavior is that of V2: change it only if the specification asks for it. New code goes in `rom/additions.s`.
- If the code is in another language it can be translated, like `src/chip/cia.ts`. Header and license apply in the same way, and its tests are translated too.
- Do not copy and do not consult the original Commodore ROMs or code derived from them.

## Specification

- The behavior of the machine is decided in `docs/specifications.md`. If code and specification do not match, the specification wins.
- That file is translated from the export of the working document: do not change the specification there by hand. If something is wrong or missing, report it instead of choosing on your own.
- The numbers of the machine, such as accesses per line, limits and addresses, are in a single place in the code, usually `src/chip/parameters.ts`.
- The Kernal entries are in `src/rom/kernal.ts`, those of BASIC in `src/rom/basic.ts` and the key codes in `src/machine/keyboard.ts`: both the assembly and the tests take them from there. A new entry goes at the end, so that the addresses of the others do not change.
- The machine is from 1988: use only components and performance available then.

## Tests: first red, then green

New code is written with TDD, in short cycles and one behavior at a time:

1. **Red.** Write the test before the code and run it. It must fail on the result, for the reason you expect. An import, type or syntax error does not count: if the function is not there, add an empty one.
2. **Green.** Write the simplest code that makes the test pass, then run the others too.
3. **Cleanup.** Improve names and structure without changing the behavior, with the tests always green.

These rules also apply:

- A defect is fixed in the same way: first a test that reproduces it and fails, then the fix.
- Prefer a unit test, which tests a single component without starting the computer. Use an integration test when the behavior comes from several parts together.
- Kernal and BASIC are tested by running the ROM on the emulated CPU. Here too the test comes first: `npm run rom` sits between red and green.
- Expected values come from the specification, from the documentation of the components or from the tests of the original project. Do not copy them from what the code produces.
- If you translate someone else's code, translate its tests first.
- If you add a test to code that already exists, break that code for a moment: the test must turn red.
- Do not change a test just to make it pass, and do not skip or disable it. It is changed if the specification changes or if the test is wrong: explain the reason in the commit.
- Test and code go in the same commit, with all the tests green.
- The exceptions are the texts and the look of the page, the programs in `examples/` and the documentation. The logic of the page is tested like the rest: keep it separate from the DOM.

During the cycle one file is enough, for example `node --test test/cia.test.ts`, or a single test with `--test-name-pattern`.

## Style

- Names, comments, messages and page texts are in English.
- Comments explain why, they do not repeat the code.
- Two-space indentation, single quotes, semicolons.
- In assembly always declare `.a8`, `.a16`, `.i8` and `.i16` after changing the width of the registers.

## Generated files

Do not edit them by hand:

- `src/rom/rom.ts` and `test/data/example.bin`: regenerated with `npm run rom`, which requires [cc65](https://cc65.github.io)
- `src/demo/examples.ts`: regenerated with `npm run examples`
- `dist/`: regenerated with `npm run build` and not part of the repository

## Before a commit

1. `npm test` checks the types and runs the tests: everything must pass.
2. Every new behavior and every fixed defect has a test in `test/`, which you have seen fail before writing the code.
3. If you changed a program in `examples/`, run `npm run examples`.
4. If you changed the ROM, the font, the Kernal and BASIC entries or the key codes, run `npm run rom` and include `src/rom/rom.ts`.
5. If you changed the CPU or the way it accesses the bus, run the complete check described in the README. The expected differences are 264.
6. If you changed the page, try it in the browser with `npm start`, at the width of a phone too.
7. Update the README when commands, structure or the status of the steps change.
