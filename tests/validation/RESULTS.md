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

## V3: conversation context (2026-12-14)
No example sentence added. Set e (103 lines) was written after the code freeze, by the same author as the code.

| set e | before (25eebc8) | after |
|---|---|---|
| intent understood | 55 % | 62 % |
| wrong interpretation | 40 % | 34 % |
| useless clarification | 5 % | 4 % |
| follow-ups and references understood | 13/29 | 20/29 |
| expected content shown (references and double questions) | 17/34 | 28/34 |
| chess taken as off topic | 12/88 | 7/88 |
| off topic recognised | 11/15 | 11/15 |

Targets (85 % intents, under 10 % wrong) are not met. Isolated sentences did not move: the classifier is unchanged.
Set d (56 -> 66 %) is not independent: it was written by the author just before writing the rules.
Not measured separately: knowledge retrieval, tool execution, chess correctness of the generated answers
(only unit tests on a few positions). No question written by another person yet: the "Mal compris ?" button collects them.
