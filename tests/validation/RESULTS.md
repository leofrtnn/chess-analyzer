# Neuille: understanding, measured (2026-12-14)
Same author wrote the sentences and the code: the best test remains real questions from players.
`npx tsx tests/measure.ts tests/validation/a.txt [--errors]`

| set | before (88f9592) | after |
|---|---|---|
| a (96, frozen before the work) | 57 % | 69 % |
| b (96, frozen before the work) | 55 % | 67 % |
| c (60, written after the code was frozen) | 55 % | 62 % |

A first "after" measure gave 85 % and 80 %: sentences of a and b had been copied into the examples from memory. They were
removed (114 examples, with a strict near-duplicate rule) before the figures above. 5 sentences of c are close to an example.
Do not tune on these files. Once their errors have been read, write a new set to measure the next change.
